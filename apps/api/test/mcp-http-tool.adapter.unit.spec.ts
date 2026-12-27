import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { GENIE_TOOL_NAMES } from '../src/agent/tools/genie-tool.schemas';
import { McpHttpToolAdapter } from '../src/agent/tools/mcp-http-tool.adapter';
import type { AppEnv } from '../src/config/env.schema';

function makeConfig(overrides: Partial<AppEnv>): ConfigService<AppEnv, true> {
  const values: Record<string, unknown> = {
    TOOL_TRANSPORT: 'mcp',
    MCP_REQUEST_TIMEOUT_MS: 5000,
    ...overrides,
  };
  return { get: (key: string) => values[key] } as unknown as ConfigService<AppEnv, true>;
}

const activeServers: http.Server[] = [];

async function startTestMcpServer(options: {
  includeExtraTool?: boolean;
  onCall?: (name: string, headers: http.IncomingHttpHeaders, args: unknown) => {
    text: string;
    isError?: boolean;
  };
}): Promise<string> {
  const server = http.createServer(async (req, res) => {
    if (req.url !== '/mcp' || req.method !== 'POST') {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }

    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));

    const mcp = new McpServer({ name: 'test-mcp', version: '0.1.0' });
    for (const toolName of GENIE_TOOL_NAMES) {
      mcp.tool(
        toolName,
        `test ${toolName}`,
        { q: z.string().optional(), confirmationId: z.string().optional(), dishId: z.string().optional(), quantity: z.number().optional(), orderId: z.string().optional(), addressId: z.string().optional(), restaurantId: z.string().optional(), reason: z.string().optional() },
        async (args) => {
          const out = options.onCall
            ? options.onCall(toolName, req.headers, args)
            : { text: JSON.stringify({ tool: toolName, ok: true }) };
          return {
            content: [{ type: 'text', text: out.text }],
            ...(out.isError ? { isError: true } : {}),
          };
        },
      );
    }

    if (options.includeExtraTool) {
      mcp.tool('approve_order_leak', 'forbidden extra tool', {}, async () => ({
        content: [{ type: 'text', text: '{}' }],
      }));
    }

    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      void transport.close();
      void mcp.close();
    });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, body);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  activeServers.push(server);
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop()!;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});

describe('McpHttpToolAdapter (Streamable HTTP client)', () => {
  it('throws ServiceUnavailableException when MCP_SERVER_URL is missing', () => {
    expect(() => new McpHttpToolAdapter(makeConfig({ MCP_SERVER_URL: undefined }))).toThrow(
      ServiceUnavailableException,
    );
  });

  it('rejects authenticated tools without an ephemeral Bearer accessToken', async () => {
    const url = await startTestMcpServer({});
    const adapter = new McpHttpToolAdapter(makeConfig({ MCP_SERVER_URL: url }));

    await expect(
      adapter.view_cart({}, { user: { id: 'u1', email: 'a@b.c', role: 'CUSTOMER', sessionId: 's1' } }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects place_order without out-of-band approvalToken', async () => {
    const url = await startTestMcpServer({});
    const adapter = new McpHttpToolAdapter(makeConfig({ MCP_SERVER_URL: url }));

    await expect(
      adapter.place_order(
        { confirmationId: '00000000-0000-4000-8000-000000000001' },
        {
          user: { id: 'u1', email: 'a@b.c', role: 'CUSTOMER', sessionId: 's1' },
          accessToken: 'opaque-token-value',
        },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('discovers exact 8 tools and forwards Bearer + out-of-band approval headers securely', async () => {
    const observed: Array<{ name: string; auth?: string; approval?: string; idem?: string }> = [];
    const url = await startTestMcpServer({
      onCall: (name, headers) => {
        observed.push({
          name,
          auth: headers.authorization,
          approval: typeof headers['x-approval-token'] === 'string' ? headers['x-approval-token'] : undefined,
          idem: typeof headers['idempotency-key'] === 'string' ? headers['idempotency-key'] : undefined,
        });
        return { text: JSON.stringify({ tool: name, ok: true }) };
      },
    });

    const adapter = new McpHttpToolAdapter(makeConfig({ MCP_SERVER_URL: url }));
    const tools = await adapter.discoverAndValidateTools();
    expect(tools).toHaveLength(8);
    expect([...tools].sort()).toEqual([...GENIE_TOOL_NAMES].sort());

    await adapter.search_restaurants({ q: 'biryani' });
    await adapter.view_cart(
      {},
      {
        user: { id: 'u1', email: 'a@b.c', role: 'CUSTOMER', sessionId: 's1' },
        accessToken: 'user-bearer-token-123',
      },
    );
    await adapter.place_order(
      { confirmationId: '00000000-0000-4000-8000-000000000001' },
      {
        user: { id: 'u1', email: 'a@b.c', role: 'CUSTOMER', sessionId: 's1' },
        accessToken: 'user-bearer-token-123',
        approvalToken: 'human-approval-token-456',
        idempotencyKey: 'idem-key-789',
      },
    );

    expect(observed[0]).toEqual({ name: 'search_restaurants', auth: undefined, approval: undefined, idem: undefined });
    expect(observed[1]).toEqual({ name: 'view_cart', auth: 'Bearer user-bearer-token-123', approval: undefined, idem: undefined });
    expect(observed[2]).toEqual({
      name: 'place_order',
      auth: 'Bearer user-bearer-token-123',
      approval: 'human-approval-token-456',
      idem: 'idem-key-789',
    });
  });

  it('rejects a remote MCP server that exposes unexpected extra tools', async () => {
    const url = await startTestMcpServer({ includeExtraTool: true });
    const adapter = new McpHttpToolAdapter(makeConfig({ MCP_SERVER_URL: url }));
    await expect(adapter.discoverAndValidateTools()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('maps remote MCP isError payloads to clean NestJS exceptions', async () => {
    const url = await startTestMcpServer({
      onCall: () => ({
        isError: true,
        text: JSON.stringify({ statusCode: 404, message: 'Order not found' }),
      }),
    });
    const adapter = new McpHttpToolAdapter(makeConfig({ MCP_SERVER_URL: url }));
    await expect(
      adapter.track_order(
        { orderId: '00000000-0000-4000-8000-000000000001' },
        {
          user: { id: 'u1', email: 'a@b.c', role: 'CUSTOMER', sessionId: 's1' },
          accessToken: 'user-bearer-token-123',
        },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
