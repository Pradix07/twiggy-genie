import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CartResponse } from '../../cart/cart.service';
import type { AppEnv } from '../../config/env.schema';
import type { OrderResponse } from '../../orders/orders.service';
import type {
  GenieToolPort,
  GetMenuToolResult,
  PlaceOrderToolResult,
  PreviewOrderToolResult,
  SearchRestaurantsToolResult,
} from './genie-tool.port';
import {
  addToCartInputSchema,
  cancelOrderInputSchema,
  GENIE_TOOL_NAMES,
  getMenuInputSchema,
  placeOrderInputSchema,
  previewOrderInputSchema,
  searchRestaurantsInputSchema,
  trackOrderInputSchema,
  viewCartInputSchema,
  type AddToCartToolInput,
  type CancelOrderToolInput,
  type GenieToolName,
  type GetMenuToolInput,
  type PlaceOrderToolInput,
  type PreviewOrderToolInput,
  type SearchRestaurantsToolInput,
  type TrackOrderToolInput,
  type ViewCartToolInput,
} from './genie-tool.schemas';
import { requireTrustedUser, type TrustedToolContext } from './tool-context.type';

const EXPECTED_TOOL_SET = new Set<string>(GENIE_TOOL_NAMES);

export interface McpClientOptions {
  serverUrl: string;
  timeoutMs: number;
}

function normalizeMcpEndpointUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  const full = trimmed.endsWith('/mcp') ? trimmed : `${trimmed}/mcp`;
  return new URL(full);
}

function parseToolPayload<T>(result: unknown): T {
  const r = result as {
    isError?: boolean;
    content?: Array<{ type?: string; text?: string }>;
  };
  const text = r?.content?.[0]?.text ?? '';

  if (r?.isError) {
    let parsedErr: { message?: string; statusCode?: number; code?: string } | null = null;
    try {
      parsedErr = JSON.parse(text) as { message?: string; statusCode?: number; code?: string };
    } catch {
      parsedErr = null;
    }
    const status = parsedErr?.statusCode ?? 400;
    const msg = parsedErr?.message ?? (text || 'Remote MCP tool call failed');
    if (status === 401) throw new UnauthorizedException(msg);
    if (status === 403) throw new ForbiddenException(msg);
    if (status === 404) throw new NotFoundException(msg);
    if (status === 409) throw new ConflictException(msg);
    if (status >= 500) throw new ServiceUnavailableException(msg);
    throw new BadRequestException(msg);
  }

  if (!text) {
    throw new ServiceUnavailableException('Remote MCP tool returned an empty response');
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ServiceUnavailableException('Remote MCP tool returned invalid JSON');
  }
}

/**
 * Remote MCP client adapter implementing GenieToolPort over Streamable HTTP (`/mcp`)
 * using the official `@modelcontextprotocol/sdk`.
 *
 * Security invariants:
 * - Validates remote server exposes EXACTLY the 8 locked GENIE_TOOL_NAMES.
 * - Forwards authenticated user's ephemeral Bearer token from TrustedToolContext ONLY.
 * - Forwards `x-approval-token` and `Idempotency-Key` out-of-band ONLY on `place_order`.
 * - Never exposes tokens in logs, tool arguments, or error messages.
 * - Retries transient failures ONCE on read-only idempotent tools only.
 */
@Injectable()
export class McpHttpToolAdapter implements GenieToolPort {
  private readonly mcpUrl: URL;
  private readonly timeoutMs: number;
  private validatedToolList = false;

  constructor(
    @Inject(ConfigService) private readonly configService: ConfigService<AppEnv, true>,
  ) {
    const rawUrl = this.configService.get('MCP_SERVER_URL', { infer: true });
    if (!rawUrl) {
      throw new ServiceUnavailableException(
        'MCP_SERVER_URL must be configured when TOOL_TRANSPORT=mcp',
      );
    }
    this.mcpUrl = normalizeMcpEndpointUrl(rawUrl);
    this.timeoutMs = this.configService.get('MCP_REQUEST_TIMEOUT_MS', { infer: true });
  }

  /**
   * Connects to the remote `/mcp` endpoint, runs `tools/list`, and asserts
   * exact match against the 8 locked GENIE_TOOL_NAMES.
   */
  async discoverAndValidateTools(headers: Record<string, string> = {}): Promise<GenieToolName[]> {
    const client = new Client({ name: 'twiggy-genie-api-client', version: '0.1.0' });
    const transport = new StreamableHTTPClientTransport(this.mcpUrl, {
      requestInit: {
        headers,
        signal: AbortSignal.timeout(this.timeoutMs),
      },
    });

    try {
      await client.connect(transport);
      const listed = await client.listTools();
      const discoveredNames = listed.tools.map((t) => t.name);

      const missing = GENIE_TOOL_NAMES.filter((name) => !discoveredNames.includes(name));
      const extra = discoveredNames.filter((name) => !EXPECTED_TOOL_SET.has(name));

      if (missing.length > 0 || extra.length > 0) {
        throw new ServiceUnavailableException(
          `Remote MCP tool contract mismatch (missing: [${missing.join(', ')}], unexpected: [${extra.join(', ')}])`,
        );
      }

      this.validatedToolList = true;
      return discoveredNames as GenieToolName[];
    } catch (err) {
      if (err instanceof HttpException) throw err;
      throw new ServiceUnavailableException('Unable to connect to remote MCP server');
    } finally {
      await transport.close().catch(() => undefined);
      await client.close().catch(() => undefined);
    }
  }

  private buildHeaders(
    context: TrustedToolContext | undefined,
    requireAuth: boolean,
    isPlaceOrder: boolean,
  ): Record<string, string> {
    const headers: Record<string, string> = {};
    if (requireAuth) {
      requireTrustedUser(context);
      const token = context?.accessToken?.trim();
      if (!token) {
        throw new UnauthorizedException(
          'Authenticated Bearer access token is required for remote MCP tool call',
        );
      }
      headers.authorization = `Bearer ${token}`;
    } else if (context?.accessToken?.trim()) {
      headers.authorization = `Bearer ${context.accessToken.trim()}`;
    }

    if (isPlaceOrder) {
      if (!context?.approvalToken?.trim()) {
        throw new ForbiddenException(
          'Server-verified approvalToken is required out-of-band for place_order',
        );
      }
      headers['x-approval-token'] = context.approvalToken.trim();
      if (context.idempotencyKey?.trim()) {
        headers['idempotency-key'] = context.idempotencyKey.trim();
      }
    }

    return headers;
  }

  private async invokeTool<T>(
    name: GenieToolName,
    args: Record<string, unknown>,
    context: TrustedToolContext | undefined,
    options: { requireAuth: boolean; retryable: boolean; isPlaceOrder?: boolean },
  ): Promise<T> {
    const headers = this.buildHeaders(context, options.requireAuth, Boolean(options.isPlaceOrder));

    if (!this.validatedToolList) {
      await this.discoverAndValidateTools(headers);
    }

    const attempts = options.retryable ? 2 : 1;
    let lastError: unknown;

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const client = new Client({ name: 'twiggy-genie-api-client', version: '0.1.0' });
      const transport = new StreamableHTTPClientTransport(this.mcpUrl, {
        requestInit: {
          headers,
          signal: AbortSignal.timeout(this.timeoutMs),
        },
      });

      try {
        await client.connect(transport);
        const result = await client.callTool({ name, arguments: args });
        return parseToolPayload<T>(result);
      } catch (err) {
        lastError = err;
        // Never retry application-level 4xx/validation/auth errors.
        if (err instanceof HttpException && err.getStatus() < 500) {
          throw err;
        }
        if (attempt < attempts) {
          continue;
        }
      } finally {
        await transport.close().catch(() => undefined);
        await client.close().catch(() => undefined);
      }
    }

    if (lastError instanceof HttpException) throw lastError;
    throw new ServiceUnavailableException(
      `Remote MCP tool "${name}" failed due to a connectivity or timeout error`,
    );
  }

  async search_restaurants(
    input: SearchRestaurantsToolInput,
    context?: TrustedToolContext,
  ): Promise<SearchRestaurantsToolResult> {
    const parsed = searchRestaurantsInputSchema.parse(input);
    return this.invokeTool<SearchRestaurantsToolResult>('search_restaurants', parsed, context, {
      requireAuth: false,
      retryable: true,
    });
  }

  async get_menu(
    input: GetMenuToolInput,
    context?: TrustedToolContext,
  ): Promise<GetMenuToolResult> {
    const parsed = getMenuInputSchema.parse(input);
    return this.invokeTool<GetMenuToolResult>('get_menu', parsed, context, {
      requireAuth: false,
      retryable: true,
    });
  }

  async add_to_cart(
    input: AddToCartToolInput,
    context: TrustedToolContext,
  ): Promise<CartResponse> {
    const parsed = addToCartInputSchema.parse(input);
    return this.invokeTool<CartResponse>('add_to_cart', parsed, context, {
      requireAuth: true,
      retryable: false,
    });
  }

  async view_cart(
    input: ViewCartToolInput,
    context: TrustedToolContext,
  ): Promise<CartResponse> {
    const parsed = viewCartInputSchema.parse(input);
    return this.invokeTool<CartResponse>('view_cart', parsed, context, {
      requireAuth: true,
      retryable: true,
    });
  }

  async preview_order(
    input: PreviewOrderToolInput,
    context: TrustedToolContext,
  ): Promise<PreviewOrderToolResult> {
    const parsed = previewOrderInputSchema.parse(input);
    // Remote MCP intentionally strips previewToken; human approval must use HTTP checkout UI.
    return this.invokeTool<PreviewOrderToolResult>('preview_order', parsed, context, {
      requireAuth: true,
      retryable: false,
    });
  }

  async place_order(
    input: PlaceOrderToolInput,
    context: TrustedToolContext,
  ): Promise<PlaceOrderToolResult> {
    const parsed = placeOrderInputSchema.parse(input);
    return this.invokeTool<PlaceOrderToolResult>('place_order', parsed, context, {
      requireAuth: true,
      retryable: false,
      isPlaceOrder: true,
    });
  }

  async track_order(
    input: TrackOrderToolInput,
    context: TrustedToolContext,
  ): Promise<OrderResponse> {
    const parsed = trackOrderInputSchema.parse(input);
    return this.invokeTool<OrderResponse>('track_order', parsed, context, {
      requireAuth: true,
      retryable: true,
    });
  }

  async cancel_order(
    input: CancelOrderToolInput,
    context: TrustedToolContext,
  ): Promise<OrderResponse> {
    const parsed = cancelOrderInputSchema.parse(input);
    return this.invokeTool<OrderResponse>('cancel_order', parsed, context, {
      requireAuth: true,
      retryable: false,
    });
  }
}
