import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { describe, expect, it, vi } from 'vitest';
import { TwiggyGenieApiClient } from '../src/client/api-client.js';
import { validateMcpEnv } from '../src/config/env.js';
import { createOAuthRouter } from '../src/oauth/oauth-server.js';
import { createMcpApp } from '../src/server.js';
import { GENIE_TOOL_NAMES } from '../src/tools/schemas.js';

function jsonRes(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function makePkcePair() {
  const verifier = 'v'.repeat(48) + '_secure_pkce_verifier_1234567890';
  const challenge = createHash('sha256').update(verifier, 'utf8').digest('base64url');
  return { verifier, challenge };
}

describe('OAuth 2.1 Authorization Server (ChatGPT MCP Compatible)', () => {
  it('serves RFC 9728 Protected Resource Metadata and RFC 8414 Authorization Server Metadata', async () => {
    const env = {
      ...validateMcpEnv({ MCP_PUBLIC_URL: 'https://twiggy-genie-mcp-j3ep.onrender.com' }),
      MCP_PORT: 0,
    };
    const { start, stop } = createMcpApp(env);
    const server = await start();
    try {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

      const prm = await fetch(`${base}/.well-known/oauth-protected-resource/mcp`);
      expect(prm.status).toBe(200);
      const prmBody = (await prm.json()) as {
        resource: string;
        authorization_servers: string[];
        bearer_methods_supported: string[];
      };
      expect(prmBody.resource).toBe('https://twiggy-genie-mcp-j3ep.onrender.com/mcp');
      expect(prmBody.authorization_servers).toEqual(['https://twiggy-genie-mcp-j3ep.onrender.com']);
      expect(prmBody.bearer_methods_supported).toEqual(['header']);

      const asm = await fetch(`${base}/.well-known/oauth-authorization-server`);
      expect(asm.status).toBe(200);
      const asmBody = (await asm.json()) as {
        issuer: string;
        authorization_endpoint: string;
        token_endpoint: string;
        registration_endpoint: string;
        code_challenge_methods_supported: string[];
      };
      expect(asmBody.issuer).toBe('https://twiggy-genie-mcp-j3ep.onrender.com');
      expect(asmBody.authorization_endpoint).toBe(
        'https://twiggy-genie-mcp-j3ep.onrender.com/oauth/authorize',
      );
      expect(asmBody.token_endpoint).toBe('https://twiggy-genie-mcp-j3ep.onrender.com/oauth/token');
      expect(asmBody.registration_endpoint).toBe(
        'https://twiggy-genie-mcp-j3ep.onrender.com/oauth/register',
      );
      expect(asmBody.code_challenge_methods_supported).toEqual(['S256']);

      // Malformed Authorization header on /mcp returns 401 + WWW-Authenticate challenge.
      const bad = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Basic abc' },
        body: '{}',
      });
      expect(bad.status).toBe(401);
      expect(bad.headers.get('www-authenticate')).toContain('resource_metadata=');
    } finally {
      await stop(server);
    }
  });

  it('completes full DCR -> PKCE S256 authorize -> login -> token -> replay reject -> revoke flow', async () => {
    const fetchMock = vi.fn(async (url: string | URL) => {
      const target = String(url);
      if (target.endsWith('/auth/login')) {
        return jsonRes(200, {
          accessToken: 'tg_session_real_opaque_token_xyz_123456',
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        });
      }
      if (target.endsWith('/auth/logout')) {
        return new Response(null, { status: 204 });
      }
      return jsonRes(404, { message: 'Not Found' });
    });

    const express = (await import('express')).default;
    const env = validateMcpEnv({
      API_BASE_URL: 'http://api.internal',
      MCP_PUBLIC_URL: 'http://127.0.0.1:4199',
    });
    const app = express();
    app.use(express.json());
    app.use(createOAuthRouter({ env, fetchImpl: fetchMock as unknown as typeof fetch }));
    const server = await new Promise<import('node:http').Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

      // Reject insecure/invalid redirect URIs
      const badDcr = await fetch(`${base}/oauth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ redirect_uris: ['http://evil.example/cb'] }),
      });
      expect(badDcr.status).toBe(400);

      // Register valid ChatGPT HTTPS redirect URI
      const dcr = await fetch(`${base}/oauth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_name: 'ChatGPT',
          redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
          token_endpoint_auth_method: 'none',
        }),
      });
      expect(dcr.status).toBe(201);
      const client = (await dcr.json()) as { client_id: string };

      const { verifier, challenge } = makePkcePair();

      // Reject plain PKCE
      const plainRes = await fetch(
        `${base}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(client.client_id)}&redirect_uri=${encodeURIComponent('https://chatgpt.com/connector_platform_oauth_redirect')}&code_challenge=${challenge}&code_challenge_method=plain`,
      );
      expect(plainRes.status).toBe(400);

      // GET authorize login form
      const getAuth = await fetch(
        `${base}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(client.client_id)}&redirect_uri=${encodeURIComponent('https://chatgpt.com/connector_platform_oauth_redirect')}&state=state_abc&code_challenge=${challenge}&code_challenge_method=S256`,
      );
      expect(getAuth.status).toBe(200);
      const html = await getAuth.text();
      const setCookie = getAuth.headers.get('set-cookie') ?? '';
      const csrfMatch = html.match(/name="csrf_token" value="([^"]+)"/);
      expect(csrfMatch?.[1]).toBeTruthy();

      // POST credentials -> 302 redirect with code & state
      const postAuth = await fetch(`${base}/oauth/authorize`, {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Cookie: setCookie.split(';')[0],
        },
        body: new URLSearchParams({
          csrf_token: csrfMatch![1],
          client_id: client.client_id,
          redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect',
          state: 'state_abc',
          scope: 'mcp:read mcp:write mcp:order',
          code_challenge: challenge,
          code_challenge_method: 'S256',
          email: 'user@example.com',
          password: 'ValidLongPassword123!',
        }),
      });
      expect(postAuth.status).toBe(302);
      const loc = new URL(postAuth.headers.get('location')!);
      expect(loc.searchParams.get('state')).toBe('state_abc');
      const code = loc.searchParams.get('code')!;
      expect(code.length).toBeGreaterThan(20);

      // Wrong PKCE verifier rejected (consumes code on attempt!)
      const badTok = await fetch(`${base}/oauth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          client_id: client.client_id,
          redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect',
          code_verifier: 'wrong_verifier_123456789012345678901234567890123456',
        }),
      });
      expect(badTok.status).toBe(400);

      // Second fresh code exchange with VALID PKCE verifier succeeds
      const getAuth2 = await fetch(
        `${base}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(client.client_id)}&redirect_uri=${encodeURIComponent('https://chatgpt.com/connector_platform_oauth_redirect')}&state=st2&code_challenge=${challenge}&code_challenge_method=S256`,
      );
      const html2 = await getAuth2.text();
      const cookie2 = (getAuth2.headers.get('set-cookie') ?? '').split(';')[0];
      const csrf2 = html2.match(/name="csrf_token" value="([^"]+)"/)![1];
      const postAuth2 = await fetch(`${base}/oauth/authorize`, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie2 },
        body: new URLSearchParams({
          csrf_token: csrf2,
          client_id: client.client_id,
          redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect',
          state: 'st2',
          scope: 'mcp:read mcp:write mcp:order',
          code_challenge: challenge,
          code_challenge_method: 'S256',
          email: 'user@example.com',
          password: 'ValidLongPassword123!',
        }),
      });
      const code2 = new URL(postAuth2.headers.get('location')!).searchParams.get('code')!;

      const tokRes = await fetch(`${base}/oauth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code: code2,
          client_id: client.client_id,
          redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect',
          code_verifier: verifier,
        }),
      });
      expect(tokRes.status).toBe(200);
      const tokBody = (await tokRes.json()) as { access_token: string; token_type: string };
      expect(tokBody.token_type).toBe('Bearer');
      expect(tokBody.access_token).toBe('tg_session_real_opaque_token_xyz_123456');

      // Replay of same code rejected
      const replay = await fetch(`${base}/oauth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code: code2,
          client_id: client.client_id,
          redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect',
          code_verifier: verifier,
        }),
      });
      expect(replay.status).toBe(400);

      // Revocation forwards to API /auth/logout
      const revoke = await fetch(`${base}/oauth/revoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: tokBody.access_token }),
      });
      expect(revoke.status).toBe(200);
      expect(fetchMock).toHaveBeenCalledWith(
        'http://api.internal/auth/logout',
        expect.objectContaining({ method: 'POST' }),
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('verifies all 8 MCP tools: public catalog works unauthenticated, all 6 protected tools reject unauthenticated and work authenticated', async () => {
    const fetchMock = vi.fn(async (url: string | URL) => {
      const target = String(url);
      if (target.includes('/addresses')) {
        return jsonRes(200, [{ id: '00000000-0000-4000-8000-000000000011', isDefault: true }]);
      }
      return jsonRes(200, { ok: true, items: [], restaurant: { id: 'R001', name: 'Test' } });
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

      // Unauthenticated client
      const unauth = new Client({ name: 'unauth', version: '0.1.0' });
      await unauth.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`)));
      const listed = await unauth.listTools();
      expect(listed.tools.map((t) => t.name).sort()).toEqual([...GENIE_TOOL_NAMES].sort());

      expect((await unauth.callTool({ name: 'search_restaurants', arguments: {} })).isError).toBeFalsy();
      expect((await unauth.callTool({ name: 'get_menu', arguments: { restaurantId: 'R001' } })).isError).toBeFalsy();

      for (const [name, args] of [
        ['add_to_cart', { dishId: 'D0001', quantity: 1 }],
        ['view_cart', {}],
        ['preview_order', {}],
        ['place_order', { confirmationId: '00000000-0000-4000-8000-000000000001' }],
        ['track_order', { orderId: '00000000-0000-4000-8000-000000000002' }],
        ['cancel_order', { orderId: '00000000-0000-4000-8000-000000000002' }],
      ] as const) {
        const res = await unauth.callTool({ name, arguments: args });
        expect(res.isError).toBe(true);
        expect((res.content as Array<{ text: string }>)[0].text).toContain('401');
      }
      await unauth.close();

      // Authenticated client (with Bearer + out-of-band approval token on place_order)
      const authClient = new Client({ name: 'chatgpt-auth', version: '0.1.0' });
      await authClient.connect(
        new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
          requestInit: {
            headers: {
              Authorization: 'Bearer oauth_verified_token_123456',
              'x-approval-token': 'human_approval_token_987654',
            },
          },
        }),
      );
      for (const [name, args] of [
        ['search_restaurants', {}],
        ['get_menu', { restaurantId: 'R001' }],
        ['add_to_cart', { dishId: 'D0001', quantity: 1 }],
        ['view_cart', {}],
        ['preview_order', {}],
        ['place_order', { confirmationId: '00000000-0000-4000-8000-000000000001' }],
        ['track_order', { orderId: '00000000-0000-4000-8000-000000000002' }],
        ['cancel_order', { orderId: '00000000-0000-4000-8000-000000000002' }],
      ] as const) {
        const res = await authClient.callTool({ name, arguments: args });
        expect(res.isError).toBeFalsy();
      }
      await authClient.close();
    } finally {
      await stop(server);
    }
  });

  it('enforces 401 WWW-Authenticate challenge when MCP_REQUIRE_AUTH=true and allows ChatGPT CORS + all well-known aliases', async () => {
    const env = {
      ...validateMcpEnv({
        MCP_PUBLIC_URL: 'https://twiggy-genie-mcp-j3ep.onrender.com',
        MCP_REQUIRE_AUTH: 'true',
      }),
      MCP_PORT: 0,
    };
    const { start, stop } = createMcpApp(env);
    const server = await start();

    try {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

      // All 7 discovery paths return 200.
      for (const p of [
        '/.well-known/oauth-protected-resource',
        '/.well-known/oauth-protected-resource/mcp',
        '/mcp/.well-known/oauth-protected-resource',
        '/.well-known/oauth-authorization-server',
        '/.well-known/oauth-authorization-server/mcp',
        '/.well-known/openid-configuration',
        '/mcp/.well-known/openid-configuration',
      ]) {
        const res = await fetch(`${base}${p}`);
        expect(res.status).toBe(200);
      }

      // Browser preflight from ChatGPT succeeds on discovery metadata.
      const pre = await fetch(`${base}/.well-known/oauth-protected-resource`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://chatgpt.com' },
      });
      expect(pre.status).toBe(204);
      expect(pre.headers.get('access-control-allow-origin')).toBe('*');

      // Unauthenticated POST /mcp returns 401 + RFC 9728 WWW-Authenticate header.
      const challenge = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://chatgpt.com' },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'initialize', id: 1 }),
      });
      expect(challenge.status).toBe(401);
      expect(challenge.headers.get('www-authenticate')).toContain(
        'https://twiggy-genie-mcp-j3ep.onrender.com/.well-known/oauth-protected-resource/mcp',
      );
      expect(challenge.headers.get('access-control-allow-origin')).toBe('https://chatgpt.com');
    } finally {
      await stop(server);
    }
  });
});
