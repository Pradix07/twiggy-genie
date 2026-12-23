import {
  addToCartInputSchema,
  cancelOrderInputSchema,
  getMenuInputSchema,
  parseToolInput,
  placeOrderInputSchema,
  previewOrderInputSchema,
  searchRestaurantsInputSchema,
  trackOrderInputSchema,
  viewCartInputSchema,
  type AddToCartInput,
  type CancelOrderInput,
  type GetMenuInput,
  type PlaceOrderInput,
  type PreviewOrderInput,
  type SearchRestaurantsInput,
  type TrackOrderInput,
  type ViewCartInput,
} from '../tools/schemas.js';

const STRICT_BEARER_PATTERN = /^Bearer ([^\s]+)$/;
const MIN_APPROVAL_TOKEN_LENGTH = 16;
const MAX_APPROVAL_TOKEN_LENGTH = 128;

export interface ApiAuthContext {
  /** Raw `Authorization` header value (`Bearer <token>`). Forwarded verbatim, never logged. */
  readonly authorizationHeader?: string;
  /** Out-of-band trusted approval token from `x-approval-token` header. Never from MCP args. */
  readonly approvalToken?: string;
  /** Optional Idempotency-Key forwarded to `POST /orders`. */
  readonly idempotencyKey?: string;
}

export interface ApiClientOptions {
  baseUrl: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Sanitized error thrown by TwiggyGenieApiClient.
 * Never includes authorization tokens, approval tokens, request bodies, or raw stack traces.
 */
export class ApiClientError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export function extractValidBearerHeader(rawHeader?: string): string | undefined {
  if (!rawHeader || typeof rawHeader !== 'string') {
    return undefined;
  }
  const trimmed = rawHeader.trim();
  const match = STRICT_BEARER_PATTERN.exec(trimmed);
  return match ? trimmed : undefined;
}

export function requireBearerHeader(auth?: ApiAuthContext): string {
  const valid = extractValidBearerHeader(auth?.authorizationHeader);
  if (!valid) {
    throw new ApiClientError(
      401,
      'UNAUTHORIZED',
      'A valid Authorization: Bearer <token> header is required',
    );
  }
  return valid;
}

/**
 * Recursively strips `previewToken`, `approvalToken`, and hash/secret keys
 * so no credentials can ever leak into MCP tool responses.
 */
export function stripTokensDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripTokensDeep(item)) as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (/^(previewToken|approvalToken|tokenHash|approvalTokenHash|passwordHash)$/i.test(key)) {
        continue;
      }
      out[key] = stripTokensDeep(entry);
    }
    return out as T;
  }
  return value;
}

function appendQueryParams(
  params: URLSearchParams,
  record: Record<string, unknown>,
): void {
  for (const [key, value] of Object.entries(record)) {
    if (value === undefined || value === null) {
      continue;
    }
    if (Array.isArray(value)) {
      if (value.length > 0) {
        params.set(key, value.join(','));
      }
      continue;
    }
    params.set(key, String(value));
  }
}

function sanitizeRemoteErrorPayload(status: number, rawBody: unknown): ApiClientError {
  let code = `HTTP_${status}`;
  let message =
    status === 401
      ? 'Authentication failed'
      : status === 403
        ? 'Access denied'
        : status === 404
          ? 'Requested resource not found'
          : status === 409
            ? 'Request conflicted with current resource state'
            : status >= 500
              ? 'Upstream API error'
              : 'Request rejected by API';

  if (rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)) {
    const obj = rawBody as Record<string, unknown>;
    if (typeof obj.code === 'string' && /^[A-Z0-9_]{1,64}$/.test(obj.code)) {
      code = obj.code;
    }
    if (status < 500 && typeof obj.message === 'string' && obj.message.trim().length > 0) {
      message = obj.message
        .replace(/\bBearer\s+[^\s"']+/gi, 'Bearer [REDACTED]')
        .replace(/\b(prev|aprv)_[A-Za-z0-9_-]+/gi, '[REDACTED]')
        .slice(0, 300);
    } else if (status < 500 && Array.isArray(obj.message)) {
      message = obj.message
        .filter((m): m is string => typeof m === 'string')
        .join('; ')
        .slice(0, 300);
    }
  }

  return new ApiClientError(status, code, message);
}

/**
 * Thin typed HTTP client delegating strictly to apps/api.
 * Preserves apps/api as the single source of truth for auth, pricing,
 * availability, allergens, cart locking, and order approval enforcement.
 */
export class TwiggyGenieApiClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async requestJson<T>(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    path: string,
    options: {
      authHeader?: string;
      extraHeaders?: Record<string, string>;
      body?: unknown;
    } = {},
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...options.extraHeaders,
    };
    if (options.authHeader) {
      headers.Authorization = options.authHeader;
    }
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });

      const contentType = response.headers.get('content-type') ?? '';
      const isJson = contentType.includes('application/json');
      const payload: unknown = isJson ? await response.json().catch(() => null) : null;

      if (!response.ok) {
        throw sanitizeRemoteErrorPayload(response.status, payload);
      }

      return payload as T;
    } catch (err: unknown) {
      if (err instanceof ApiClientError) {
        throw err;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ApiClientError(504, 'UPSTREAM_TIMEOUT', 'Upstream API request timed out');
      }
      throw new ApiClientError(502, 'UPSTREAM_UNAVAILABLE', 'Upstream API request failed');
    } finally {
      clearTimeout(timer);
    }
  }

  async searchRestaurants(
    rawInput: SearchRestaurantsInput,
    auth?: ApiAuthContext,
  ): Promise<Record<string, unknown>> {
    const input = parseToolInput(searchRestaurantsInputSchema, rawInput, 'search_restaurants');
    const authHeader = input.addressId
      ? requireBearerHeader(auth)
      : extractValidBearerHeader(auth?.authorizationHeader);

    const params = new URLSearchParams();
    appendQueryParams(params, input);
    const qs = params.toString();
    return this.requestJson<Record<string, unknown>>(
      'GET',
      `/restaurants${qs ? `?${qs}` : ''}`,
      { authHeader },
    );
  }

  async getMenu(
    rawInput: GetMenuInput,
    auth?: ApiAuthContext,
  ): Promise<Record<string, unknown>> {
    const input = parseToolInput(getMenuInputSchema, rawInput, 'get_menu');
    const authHeader = input.addressId
      ? requireBearerHeader(auth)
      : extractValidBearerHeader(auth?.authorizationHeader);

    const { restaurantId, ...queryFields } = input;
    const params = new URLSearchParams();
    appendQueryParams(params, queryFields);
    const qs = params.toString();
    return this.requestJson<Record<string, unknown>>(
      'GET',
      `/restaurants/${encodeURIComponent(restaurantId)}/menu${qs ? `?${qs}` : ''}`,
      { authHeader },
    );
  }

  async addToCart(
    rawInput: AddToCartInput,
    auth: ApiAuthContext,
  ): Promise<Record<string, unknown>> {
    const authHeader = requireBearerHeader(auth);
    const input = parseToolInput(addToCartInputSchema, rawInput, 'add_to_cart');
    return this.requestJson<Record<string, unknown>>('POST', '/cart/items', {
      authHeader,
      body: input,
    });
  }

  async viewCart(
    rawInput: ViewCartInput,
    auth: ApiAuthContext,
  ): Promise<Record<string, unknown>> {
    const authHeader = requireBearerHeader(auth);
    parseToolInput(viewCartInputSchema, rawInput, 'view_cart');
    return this.requestJson<Record<string, unknown>>('GET', '/cart', { authHeader });
  }

  async previewOrder(
    rawInput: PreviewOrderInput,
    auth: ApiAuthContext,
  ): Promise<Record<string, unknown>> {
    const authHeader = requireBearerHeader(auth);
    const input = parseToolInput(previewOrderInputSchema, rawInput, 'preview_order');

    let addressId = input.addressId;
    if (!addressId) {
      const addresses = await this.requestJson<Array<{ id: string; isDefault?: boolean }>>(
        'GET',
        '/addresses',
        { authHeader },
      );
      const defaultAddress = Array.isArray(addresses)
        ? addresses.find((a) => a.isDefault === true)
        : undefined;
      if (!defaultAddress) {
        throw new ApiClientError(
          400,
          'NO_DEFAULT_ADDRESS',
          'No default delivery address found. Please select or add a delivery address.',
        );
      }
      addressId = defaultAddress.id;
    }

    const preview = await this.requestJson<Record<string, unknown>>('POST', '/orders/preview', {
      authHeader,
      body: { addressId },
    });

    // Always strip previewToken before returning to MCP callers / LLM context.
    return stripTokensDeep(preview);
  }

  async placeOrder(
    rawInput: PlaceOrderInput,
    auth: ApiAuthContext,
  ): Promise<Record<string, unknown>> {
    const authHeader = requireBearerHeader(auth);
    const input = parseToolInput(placeOrderInputSchema, rawInput, 'place_order');

    const approvalToken =
      typeof auth.approvalToken === 'string' ? auth.approvalToken.trim() : '';
    if (
      approvalToken.length < MIN_APPROVAL_TOKEN_LENGTH ||
      approvalToken.length > MAX_APPROVAL_TOKEN_LENGTH
    ) {
      throw new ApiClientError(
        401,
        'MISSING_APPROVAL_TOKEN',
        'A server-issued x-approval-token header is required to place an order',
      );
    }

    const idempotencyKey =
      input.idempotencyKey ?? auth.idempotencyKey ?? `mcp-${input.confirmationId}`;

    return this.requestJson<Record<string, unknown>>('POST', '/orders', {
      authHeader,
      extraHeaders: { 'Idempotency-Key': idempotencyKey },
      body: {
        confirmationId: input.confirmationId,
        approvalToken,
      },
    });
  }

  async trackOrder(
    rawInput: TrackOrderInput,
    auth: ApiAuthContext,
  ): Promise<Record<string, unknown>> {
    const authHeader = requireBearerHeader(auth);
    const input = parseToolInput(trackOrderInputSchema, rawInput, 'track_order');
    return this.requestJson<Record<string, unknown>>(
      'GET',
      `/orders/${encodeURIComponent(input.orderId)}`,
      { authHeader },
    );
  }

  async cancelOrder(
    rawInput: CancelOrderInput,
    auth: ApiAuthContext,
  ): Promise<Record<string, unknown>> {
    const authHeader = requireBearerHeader(auth);
    const input = parseToolInput(cancelOrderInputSchema, rawInput, 'cancel_order');
    return this.requestJson<Record<string, unknown>>(
      'POST',
      `/orders/${encodeURIComponent(input.orderId)}/cancel`,
      {
        authHeader,
        body: input.reason !== undefined ? { reason: input.reason } : {},
      },
    );
  }
}
