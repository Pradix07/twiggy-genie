import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { validateMcpEnv } from '../src/config/env.js';
import { createMcpApp } from '../src/server.js';

describe('MCP Server Foundation (Day 7 Milestone 1)', () => {
  it('validates default MCP environment configuration without OPENAI_API_KEY or DATABASE_URL', () => {
    const env = validateMcpEnv({});
    expect(env.MCP_PORT).toBe(4100);
    expect(env.MCP_SERVER_NAME).toBe('twiggy-genie-mcp');
    expect(env.MCP_SERVER_TRANSPORT).toBe('streamable-http');
    expect(env.API_BASE_URL).toBe('http://localhost:4000');
    expect(env.CORS_ORIGIN).toBe('http://localhost:3000');
    expect(env.MCP_REQUEST_TIMEOUT_MS).toBe(15_000);
  });

  it('rejects unsupported transport or invalid API_BASE_URL', () => {
    expect(() => validateMcpEnv({ MCP_SERVER_TRANSPORT: 'stdio' })).toThrow(
      /Invalid MCP server environment configuration/,
    );
    expect(() => validateMcpEnv({ API_BASE_URL: 'ftp://bad.local' })).toThrow(
      /Invalid MCP server environment configuration/,
    );
    expect(() => validateMcpEnv({ MCP_PORT: '99999' })).toThrow(
      /Invalid MCP server environment configuration/,
    );
  });

  it('serves GET /health, security headers, 405 on GET/DELETE /mcp, and initializes Streamable HTTP MCP client', async () => {
    const env = { ...validateMcpEnv({ CORS_ORIGIN: 'http://localhost:3000' }), MCP_PORT: 0 };
    const { start, stop } = createMcpApp(env);
    const server = await start();

    try {
      const address = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${address.port}`;

      // 1. Health endpoint + security headers + allowed CORS origin.
      const healthRes = await fetch(`${baseUrl}/health`, {
        headers: { Origin: 'http://localhost:3000' },
      });
      expect(healthRes.status).toBe(200);
      expect(healthRes.headers.get('x-powered-by')).toBeNull();
      expect(healthRes.headers.get('x-content-type-options')).toBe('nosniff');
      expect(healthRes.headers.get('x-frame-options')).toBe('DENY');
      expect(healthRes.headers.get('access-control-allow-origin')).toBe('http://localhost:3000');
      const healthBody = (await healthRes.json()) as { status: string; transport: string };
      expect(healthBody.status).toBe('ok');
      expect(healthBody.transport).toBe('streamable-http');

      // 2. Disallowed origin does not receive ACAO header.
      const blockedCors = await fetch(`${baseUrl}/health`, {
        headers: { Origin: 'https://evil.example' },
      });
      expect(blockedCors.headers.get('access-control-allow-origin')).toBeNull();

      // 3. Stateless mode rejects GET /mcp and DELETE /mcp with 405.
      const getMcp = await fetch(`${baseUrl}/mcp`);
      expect(getMcp.status).toBe(405);
      const delMcp = await fetch(`${baseUrl}/mcp`, { method: 'DELETE' });
      expect(delMcp.status).toBe(405);

      // 4. Official MCP SDK StreamableHTTPClientTransport handshake succeeds.
      const client = new Client({ name: 'test-client', version: '0.1.0' });
      const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`));
      await client.connect(transport);
      expect(client.getServerVersion()).toEqual({
        name: 'twiggy-genie-mcp',
        version: '0.1.0',
      });
      await client.close();
    } finally {
      await stop(server);
    }
  });
});
