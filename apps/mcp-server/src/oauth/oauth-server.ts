import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import express, { type Request, type Response, type Router } from 'express';
import { extractValidBearerHeader } from '../client/api-client.js';
import type { McpEnv } from '../config/env.js';

const OAUTH_SCOPES = ['mcp:read', 'mcp:write', 'mcp:order'] as const;
const MAX_CLIENTS = 512;
const MAX_AUTH_CODES = 1024;
const CSRF_COOKIE_NAME = 'tg_oauth_csrf';

interface RegisteredClient {
  clientId: string;
  clientSecretHash: string | null;
  clientName: string;
  redirectUris: string[];
  tokenEndpointAuthMethod: 'none' | 'client_secret_post';
  issuedAt: number;
}

interface StoredAuthCode {
  codeHash: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
  accessToken: string;
  expiresInSeconds: number;
  expiresAtMs: number;
}

function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

function sha256Base64Url(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('base64url');
}

function safeEqualString(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function isAllowedRedirectUri(raw: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.hash) return false;
  if (parsed.protocol === 'https:') return true;
  if (
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]')
  ) {
    return true;
  }
  return false;
}

function normalizeScope(raw?: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    return OAUTH_SCOPES.join(' ');
  }
  const allowed = new Set<string>(OAUTH_SCOPES);
  const filtered = raw
    .trim()
    .split(/\s+/)
    .filter((s) => allowed.has(s));
  return filtered.length > 0 ? Array.from(new Set(filtered)).join(' ') : OAUTH_SCOPES.join(' ');
}

export function resolveMcpPublicBaseUrl(env: McpEnv, req?: Request): string {
  if (env.MCP_PUBLIC_URL) {
    return env.MCP_PUBLIC_URL.replace(/\/+$/, '');
  }
  if (req) {
    const protoHeader = req.headers['x-forwarded-proto'];
    const proto =
      typeof protoHeader === 'string' && protoHeader.split(',')[0].trim() === 'https'
        ? 'https'
        : req.protocol === 'https'
          ? 'https'
          : 'http';
    const host = typeof req.headers.host === 'string' ? req.headers.host.trim() : `localhost:${env.MCP_PORT}`;
    return `${proto}://${host}`;
  }
  return `http://localhost:${env.MCP_PORT}`;
}

export function buildWwwAuthenticateHeader(env: McpEnv, req?: Request): string {
  const base = resolveMcpPublicBaseUrl(env, req);
  return `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp", scope="${OAUTH_SCOPES.join(' ')}"`;
}

function renderAuthorizePage(params: {
  clientName: string;
  scope: string;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  csrfToken: string;
  error?: string;
}): string {
  const safeErr = params.error
    ? `<div class="err" role="alert">${escapeHtml(params.error)}</div>`
    : '';
  const scopeItems = params.scope
    .split(' ')
    .filter(Boolean)
    .map((s) => `<li>${escapeHtml(s)}</li>`)
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Authorize ${escapeHtml(params.clientName)} — Twiggy Genie</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh; display: flex; align-items: center; justify-content: center;
      background: #15120F; color: #F2EEE8; font-family: system-ui, -apple-system, sans-serif;
      padding: 20px;
    }
    .card {
      width: 100%; max-width: 420px; background: #1D1915;
      border: 1px solid rgba(242,238,232,0.14); border-radius: 16px; padding: 28px;
    }
    .eyebrow {
      font-size: 10px; letter-spacing: 0.28em; text-transform: uppercase; color: #C07A58;
    }
    h1 { font-size: 24px; font-weight: 600; margin-top: 8px; }
    p { font-size: 13px; line-height: 1.55; color: #8E8277; margin-top: 8px; }
    ul {
      margin: 14px 0 0 18px; font-size: 12px; color: #F2EEE8; opacity: 0.85;
      display: grid; gap: 4px;
    }
    label { display: block; font-size: 12px; color: #8E8277; margin-top: 14px; }
    input[type="email"], input[type="password"] {
      width: 100%; height: 42px; margin-top: 6px; border-radius: 8px;
      border: 1px solid rgba(242,238,232,0.16); background: #15120F;
      color: #F2EEE8; padding: 0 12px; font-size: 14px;
    }
    input:focus { outline: 2px solid #C07A58; outline-offset: 1px; }
    .err {
      margin-top: 14px; padding: 10px 12px; border-radius: 8px;
      background: rgba(127,29,29,0.45); border: 1px solid rgba(239,68,68,0.5);
      color: #FECACA; font-size: 12px;
    }
    button {
      width: 100%; height: 44px; margin-top: 20px; border: 0; border-radius: 999px;
      background: #C07A58; color: #15120F; font-size: 14px; font-weight: 600;
      cursor: pointer;
    }
    button:hover { background: #D18A66; }
    .note { font-size: 11px; color: #8E8277; margin-top: 14px; text-align: center; }
  </style>
</head>
<body>
  <main class="card">
    <div class="eyebrow">Twiggy Genie · OAuth 2.1</div>
    <h1>Authorize ${escapeHtml(params.clientName)}</h1>
    <p>Sign in with your Twiggy Genie account to connect this MCP client securely using PKCE (S256).</p>
    <ul>${scopeItems}</ul>
    ${safeErr}
    <form method="POST" action="/oauth/authorize" autocomplete="off">
      <input type="hidden" name="csrf_token" value="${escapeHtml(params.csrfToken)}" />
      <input type="hidden" name="client_id" value="${escapeHtml(params.clientId)}" />
      <input type="hidden" name="redirect_uri" value="${escapeHtml(params.redirectUri)}" />
      <input type="hidden" name="state" value="${escapeHtml(params.state)}" />
      <input type="hidden" name="scope" value="${escapeHtml(params.scope)}" />
      <input type="hidden" name="code_challenge" value="${escapeHtml(params.codeChallenge)}" />
      <input type="hidden" name="code_challenge_method" value="${escapeHtml(params.codeChallengeMethod)}" />
      <label for="email">Email</label>
      <input id="email" name="email" type="email" required placeholder="you@example.com" />
      <label for="password">Password</label>
      <input id="password" name="password" type="password" required minlength="12" placeholder="Minimum 12 characters" />
      <button type="submit">Sign In &amp; Authorize</button>
    </form>
    <p class="note">Orders always require separate explicit human approval — this client can never bypass backend authorization.</p>
  </main>
</body>
</html>`;
}

export interface CreateOAuthRouterOptions {
  env: McpEnv;
  fetchImpl?: typeof fetch;
}

/**
 * Self-contained OAuth 2.1 Authorization Server router for ChatGPT & standard MCP clients.
 * Delegates user authentication & session storage directly to apps/api (`POST /auth/login`
 * and `POST /auth/logout`), so issued OAuth access tokens ARE real PostgreSQL-backed
 * SHA-256-hashed `AuthSession` bearer tokens.
 */
export function createOAuthRouter(options: CreateOAuthRouterOptions): Router {
  const { env } = options;
  const fetchImpl = options.fetchImpl ?? fetch;
  const router = express.Router();

  const clients = new Map<string, RegisteredClient>();
  const authCodes = new Map<string, StoredAuthCode>();

  const pruneAuthCodes = () => {
    const now = Date.now();
    for (const [k, v] of authCodes.entries()) {
      if (v.expiresAtMs <= now) authCodes.delete(k);
    }
  };

  const allowDiscoveryCors = (res: Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  };

  // ---------------------------------------------------------------------------
  // 1. RFC 9728 Protected Resource Metadata
  // ---------------------------------------------------------------------------
  const protectedResourceHandler = (req: Request, res: Response) => {
    allowDiscoveryCors(res);
    const base = resolveMcpPublicBaseUrl(env, req);
    res.status(200).json({
      resource: `${base}/mcp`,
      authorization_servers: [base],
      bearer_methods_supported: ['header'],
      scopes_supported: [...OAUTH_SCOPES],
      resource_documentation: `${base}/health`,
    });
  };
  router.get('/.well-known/oauth-protected-resource', protectedResourceHandler);
  router.get('/.well-known/oauth-protected-resource/mcp', protectedResourceHandler);
  router.get('/mcp/.well-known/oauth-protected-resource', protectedResourceHandler);

  // ---------------------------------------------------------------------------
  // 2. RFC 8414 Authorization Server Metadata (+ OIDC alias)
  // ---------------------------------------------------------------------------
  const authServerMetadataHandler = (req: Request, res: Response) => {
    allowDiscoveryCors(res);
    const base = resolveMcpPublicBaseUrl(env, req);
    res.status(200).json({
      issuer: base,
      authorization_endpoint: `${base}/oauth/authorize`,
      token_endpoint: `${base}/oauth/token`,
      registration_endpoint: `${base}/oauth/register`,
      revocation_endpoint: `${base}/oauth/revoke`,
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
      scopes_supported: [...OAUTH_SCOPES],
    });
  };
  router.get('/.well-known/oauth-authorization-server', authServerMetadataHandler);
  router.get('/.well-known/oauth-authorization-server/mcp', authServerMetadataHandler);
  router.get('/.well-known/openid-configuration', authServerMetadataHandler);
  router.get('/mcp/.well-known/openid-configuration', authServerMetadataHandler);

  // ---------------------------------------------------------------------------
  // 3. RFC 7591 Dynamic Client Registration (DCR)
  // ---------------------------------------------------------------------------
  router.post('/oauth/register', (req: Request, res: Response) => {
    allowDiscoveryCors(res);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;

    const rawUris = body.redirect_uris;
    if (!Array.isArray(rawUris) || rawUris.length === 0 || rawUris.length > 10) {
      res.status(400).json({
        error: 'invalid_redirect_uri',
        error_description: 'redirect_uris must be a non-empty array (max 10 URIs)',
      });
      return;
    }
    const redirectUris = rawUris.filter((u): u is string => typeof u === 'string' && isAllowedRedirectUri(u));
    if (redirectUris.length !== rawUris.length) {
      res.status(400).json({
        error: 'invalid_redirect_uri',
        error_description: 'Only HTTPS redirect URIs (or localhost loopback for dev) are permitted',
      });
      return;
    }

    const authMethod =
      body.token_endpoint_auth_method === 'client_secret_post' ? 'client_secret_post' : 'none';
    const clientName =
      typeof body.client_name === 'string' && body.client_name.trim().length > 0
        ? body.client_name.trim().slice(0, 80)
        : 'MCP Client';

    // Bound memory usage cleanly.
    if (clients.size >= MAX_CLIENTS) {
      const oldestKey = clients.keys().next().value;
      if (oldestKey) clients.delete(oldestKey);
    }

    const clientId = `tg_mcp_${randomBytes(16).toString('base64url')}`;
    const rawSecret =
      authMethod === 'client_secret_post' ? `tgs_${randomBytes(24).toString('base64url')}` : null;
    const issuedAt = Math.floor(Date.now() / 1000);

    clients.set(clientId, {
      clientId,
      clientSecretHash: rawSecret ? sha256Hex(rawSecret) : null,
      clientName,
      redirectUris,
      tokenEndpointAuthMethod: authMethod,
      issuedAt,
    });

    res.status(201).json({
      client_id: clientId,
      ...(rawSecret ? { client_secret: rawSecret, client_secret_expires_at: 0 } : {}),
      client_id_issued_at: issuedAt,
      client_name: clientName,
      redirect_uris: redirectUris,
      grant_types: ['authorization_code'],
      response_types: ['code'],
      token_endpoint_auth_method: authMethod,
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Authorization Endpoint (GET form + POST credential login & code issue)
  // ---------------------------------------------------------------------------
  router.get('/oauth/authorize', (req: Request, res: Response) => {
    const responseType = String(req.query.response_type ?? '');
    const clientId = String(req.query.client_id ?? '');
    const redirectUri = String(req.query.redirect_uri ?? '');
    const state = String(req.query.state ?? '');
    const codeChallenge = String(req.query.code_challenge ?? '');
    const codeChallengeMethod = String(req.query.code_challenge_method ?? '');
    const scope = normalizeScope(req.query.scope);

    if (responseType !== 'code') {
      res.status(400).send('Unsupported response_type; expected code.');
      return;
    }
    const client = clients.get(clientId);
    if (!client || !client.redirectUris.includes(redirectUri)) {
      res.status(400).send('Invalid client_id or unregistered redirect_uri.');
      return;
    }
    if (!codeChallenge || codeChallenge.length < 43 || codeChallengeMethod !== 'S256') {
      res.status(400).send('PKCE with code_challenge_method=S256 is required.');
      return;
    }

    const csrfToken = randomBytes(24).toString('base64url');
    const isSecure = resolveMcpPublicBaseUrl(env, req).startsWith('https://');
    res.setHeader(
      'Set-Cookie',
      `${CSRF_COOKIE_NAME}=${encodeURIComponent(csrfToken)}; HttpOnly; SameSite=Lax; Path=/oauth/authorize${isSecure ? '; Secure' : ''}`,
    );
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
    );
    res.status(200).type('html').send(
      renderAuthorizePage({
        clientName: client.clientName,
        scope,
        clientId,
        redirectUri,
        state,
        codeChallenge,
        codeChallengeMethod,
        csrfToken,
      }),
    );
  });

  router.post(
    '/oauth/authorize',
    express.urlencoded({ extended: false, limit: '16kb' }),
    async (req: Request, res: Response) => {
      const body = (req.body ?? {}) as Record<string, string | undefined>;
      const csrfForm = body.csrf_token ?? '';
      const cookies = parseCookies(req.headers.cookie);
      const csrfCookie = cookies[CSRF_COOKIE_NAME] ?? '';
      const clientId = body.client_id ?? '';
      const redirectUri = body.redirect_uri ?? '';
      const state = body.state ?? '';
      const scope = normalizeScope(body.scope);
      const codeChallenge = body.code_challenge ?? '';
      const codeChallengeMethod = body.code_challenge_method ?? '';
      const email = (body.email ?? '').trim();
      const password = body.password ?? '';

      const client = clients.get(clientId);
      if (!client || !client.redirectUris.includes(redirectUri)) {
        res.status(400).send('Invalid client_id or unregistered redirect_uri.');
        return;
      }
      if (!codeChallenge || codeChallenge.length < 43 || codeChallengeMethod !== 'S256') {
        res.status(400).send('PKCE S256 is required.');
        return;
      }

      const sendErrorPage = (message: string) => {
        const nextCsrf = randomBytes(24).toString('base64url');
        const isSecure = resolveMcpPublicBaseUrl(env, req).startsWith('https://');
        res.setHeader(
          'Set-Cookie',
          `${CSRF_COOKIE_NAME}=${encodeURIComponent(nextCsrf)}; HttpOnly; SameSite=Lax; Path=/oauth/authorize${isSecure ? '; Secure' : ''}`,
        );
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
        );
        res.status(401).type('html').send(
          renderAuthorizePage({
            clientName: client.clientName,
            scope,
            clientId,
            redirectUri,
            state,
            codeChallenge,
            codeChallengeMethod,
            csrfToken: nextCsrf,
            error: message,
          }),
        );
      };

      if (!csrfForm || !csrfCookie || !safeEqualString(csrfForm, csrfCookie)) {
        sendErrorPage('Invalid or expired authorization session. Please try again.');
        return;
      }
      if (!email || password.length < 12) {
        sendErrorPage('Enter a valid email and password (minimum 12 characters).');
        return;
      }

      // Authenticate strictly against apps/api POST /auth/login (never log credentials/tokens).
      try {
        const apiBase = env.API_BASE_URL.replace(/\/+$/, '');
        const loginRes = await fetchImpl(`${apiBase}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ email, password }),
          signal: AbortSignal.timeout(env.MCP_REQUEST_TIMEOUT_MS),
        });

        if (!loginRes.ok) {
          sendErrorPage('Invalid email or password.');
          return;
        }

        const loginData = (await loginRes.json()) as {
          accessToken?: string;
          expiresAt?: string;
        };
        if (!loginData.accessToken) {
          sendErrorPage('Authentication service returned an invalid response.');
          return;
        }

        pruneAuthCodes();
        if (authCodes.size >= MAX_AUTH_CODES) {
          const oldest = authCodes.keys().next().value;
          if (oldest) authCodes.delete(oldest);
        }

        const rawCode = randomBytes(32).toString('base64url');
        const codeHash = sha256Hex(rawCode);
        const expiresInSeconds = loginData.expiresAt
          ? Math.max(60, Math.floor((Date.parse(loginData.expiresAt) - Date.now()) / 1000))
          : 7 * 24 * 60 * 60;

        authCodes.set(codeHash, {
          codeHash,
          clientId,
          redirectUri,
          codeChallenge,
          scope,
          accessToken: loginData.accessToken,
          expiresInSeconds,
          expiresAtMs: Date.now() + env.OAUTH_CODE_TTL_SECONDS * 1000,
        });

        // Clear CSRF cookie on redirect.
        res.setHeader(
          'Set-Cookie',
          `${CSRF_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/oauth/authorize; Max-Age=0`,
        );

        const target = new URL(redirectUri);
        target.searchParams.set('code', rawCode);
        if (state) target.searchParams.set('state', state);
        res.redirect(302, target.toString());
      } catch {
        sendErrorPage('Unable to reach authentication service. Please try again.');
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 5. Token Endpoint (PKCE S256 Verified, Single-Use Code)
  // ---------------------------------------------------------------------------
  router.post(
    '/oauth/token',
    express.urlencoded({ extended: false, limit: '16kb' }),
    (req: Request, res: Response) => {
      allowDiscoveryCors(res);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');

      const body = (req.body ?? {}) as Record<string, string | undefined>;
      if (body.grant_type !== 'authorization_code') {
        res.status(400).json({ error: 'unsupported_grant_type' });
        return;
      }

      const rawCode = body.code ?? '';
      const clientId = body.client_id ?? '';
      const redirectUri = body.redirect_uri ?? '';
      const codeVerifier = body.code_verifier ?? '';
      const clientSecret = body.client_secret ?? '';

      if (!rawCode || !clientId || !redirectUri || !codeVerifier) {
        res.status(400).json({ error: 'invalid_request' });
        return;
      }

      const codeHash = sha256Hex(rawCode);
      const record = authCodes.get(codeHash);
      // Single-use: delete immediately on lookup to prevent replay.
      authCodes.delete(codeHash);

      if (!record || record.expiresAtMs <= Date.now()) {
        res.status(400).json({ error: 'invalid_grant', error_description: 'Authorization code is invalid or expired' });
        return;
      }

      const client = clients.get(clientId);
      if (!client || record.clientId !== clientId || record.redirectUri !== redirectUri) {
        res.status(400).json({ error: 'invalid_grant', error_description: 'Client or redirect_uri mismatch' });
        return;
      }

      if (client.tokenEndpointAuthMethod === 'client_secret_post') {
        if (!clientSecret || !client.clientSecretHash || !safeEqualString(sha256Hex(clientSecret), client.clientSecretHash)) {
          res.status(401).json({ error: 'invalid_client' });
          return;
        }
      }

      // PKCE S256 verification (timing-safe).
      const computedChallenge = sha256Base64Url(codeVerifier);
      if (!safeEqualString(computedChallenge, record.codeChallenge)) {
        res.status(400).json({ error: 'invalid_grant', error_description: 'Invalid PKCE code_verifier' });
        return;
      }

      res.status(200).json({
        access_token: record.accessToken,
        token_type: 'Bearer',
        expires_in: record.expiresInSeconds,
        scope: record.scope,
      });
    },
  );

  // ---------------------------------------------------------------------------
  // 6. Revocation Endpoint (RFC 7009)
  // ---------------------------------------------------------------------------
  router.post(
    '/oauth/revoke',
    express.urlencoded({ extended: false, limit: '8kb' }),
    async (req: Request, res: Response) => {
      allowDiscoveryCors(res);
      const body = (req.body ?? {}) as Record<string, string | undefined>;
      const rawToken = body.token ?? '';
      const validBearer = rawToken ? extractValidBearerHeader(`Bearer ${rawToken}`) : undefined;
      if (validBearer) {
        const apiBase = env.API_BASE_URL.replace(/\/+$/, '');
        await fetchImpl(`${apiBase}/auth/logout`, {
          method: 'POST',
          headers: { Authorization: validBearer },
          signal: AbortSignal.timeout(env.MCP_REQUEST_TIMEOUT_MS),
        }).catch(() => undefined);
      }
      // RFC 7009 always responds 200 OK.
      res.status(200).json({ revoked: true });
    },
  );

  return router;
}
