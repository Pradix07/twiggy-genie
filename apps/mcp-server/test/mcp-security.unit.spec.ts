import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { TwiggyGenieApiClient } from '../src/client/api-client.js';
import { validateMcpEnv } from '../src/config/env.js';
import { createMcpApp } from '../src/server.js';

function jsonRes(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('MCP Security Hardening (Day 7 Milestone 4)', () => {
  it('rejects wildcard CORS_ORIGIN configuration', () => {
    expect(() => validateMcpEnv({ CORS_ORIGIN: '*' })).toThrow(/Wildcard CORS_ORIGIN/);
    expect(() => validateMcpEnv({ CORS_ORIGIN: 'http://localhost:3000, *' })).toThrow(
      /Wildcard CORS_ORIGIN/,
    );
  });

  it('blocks disallowed Origin (403), DNS rebinding Host (403), and malformed Authorization (401)', async () => {
    const env = {
      ...validateMcpEnv({
        CORS_ORIGIN: 'http://localhost:3000',
        MCP_ALLOWED_HOSTS: '127.0.0.1,localhost',
      }),
      MCP_PORT: 0,
    };
    const { start, stop } = createMcpApp(env);
    const server = await start();

    try {
      const port = (server.address() as AddressInfo).port;
      const baseUrl = `http://127.0.0.1:${port}`;

      // Disallowed Origin rejected with 403 on POST /mcp (not silently executed).
      const badOrigin = await fetch(`${baseUrl}/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil.example',
        },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'tools/list', id: 1 }),
      });
      expect(badOrigin.status).toBe(403);

      // DNS rebinding Host header rejected with 403.
      const badHost = await new Promise<number>((resolve, reject) => {
        import('node:http').then((http) => {
          const req = http.request(
            {
              hostname: '127.0.0.1',
              port,
              path: '/mcp',
              method: 'POST',
              headers: {
                Host: 'rebind.attacker.example',
                'Content-Type': 'application/json',
              },
            },
            (res) => {
              res.resume();
              resolve(res.statusCode ?? 0);
            },
          );
          req.on('error', reject);
          req.write('{}');
          req.end();
        }, reject);
      });
      expect(badHost).toBe(403);

      // Malformed Authorization header rejected with 401.
      const badAuth = await fetch(`${baseUrl}/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Basic dXNlcjpwYXNz',
        },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'tools/list', id: 1 }),
      });
      expect(badAuth.status).toBe(401);
    } finally {
      await stop(server);
    }
  });

  it('isolates concurrent stateless clients without cross-leaking Authorization headers', async () => {
    const fetchMock = vi.fn(async (_url: string | URL, init?: RequestInit) => {
      const auth = (init?.headers as Record<string, string>)?.Authorization ?? 'none';
      // Small stagger to force overlapping in-flight requests.
      await new Promise((r) => setTimeout(r, auth.includes('alice') ? 30 : 5));
      return jsonRes(200, { ownerTokenEcho: auth.includes('alice') ? 'alice' : 'bob' });
    });

    const apiClient = new TwiggyGenieApiClient({
      baseUrl: 'http://api.local',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const env = { ...validateMcpEnv({}), MCP_PORT: 0 };
    const { start, stop } = createMcpApp(env, { apiClient });
    const server = await start();

    try {
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

      const clientA = new Client({ name: 'alice', version: '0.1.0' });
      const clientB = new Client({ name: 'bob', version: '0.1.0' });

      await clientA.connect(
        new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
          requestInit: { headers: { Authorization: 'Bearer tok_alice_123' } },
        }),
      );
      await clientB.connect(
        new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
          requestInit: { headers: { Authorization: 'Bearer tok_bob_456' } },
        }),
      );

      const [resA, resB] = await Promise.all([
        clientA.callTool({ name: 'view_cart', arguments: {} }),
        clientB.callTool({ name: 'view_cart', arguments: {} }),
      ]);

      const textA = (resA.content as Array<{ text: string }>)[0].text;
      const textB = (resB.content as Array<{ text: string }>)[0].text;
      expect(textA).toContain('"ownerTokenEcho":"alice"');
      expect(textB).toContain('"ownerTokenEcho":"bob"');

      await Promise.all([clientA.close(), clientB.close()]);
    } finally {
      await stop(server);
    }
  });

  it('enforces POST /mcp rate limiting with 429 and Retry-After header', async () => {
    const env = {
      ...validateMcpEnv({
        MCP_RATE_LIMIT_MAX: '2',
        MCP_RATE_LIMIT_WINDOW_MS: '60000',
      }),
      MCP_PORT: 0,
    };
    const { start, stop } = createMcpApp(env);
    const server = await start();

    try {
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const r1 = await fetch(`${baseUrl}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const r2 = await fetch(`${baseUrl}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const r3 = await fetch(`${baseUrl}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });

      expect(r1.status).not.toBe(429);
      expect(r2.status).not.toBe(429);
      expect(r3.status).toBe(429);
      expect(r3.headers.get('retry-after')).toBeTruthy();
    } finally {
      await stop(server);
    }
  });
});
