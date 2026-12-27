import type { Server } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  TwiggyGenieApiClient,
  extractValidBearerHeader,
  type ApiAuthContext,
} from './client/api-client.js';
import type { McpEnv } from './config/env.js';
import { buildWwwAuthenticateHeader, createOAuthRouter } from './oauth/oauth-server.js';
import { registerGenieTools } from './tools/register-tools.js';

export type McpServerFactory = (req: Request) => McpServer;

export interface CreateMcpAppOptions {
  apiClient?: TwiggyGenieApiClient;
  createMcpServer?: McpServerFactory;
}

export interface CreatedMcpApp {
  app: express.Express;
  start: () => Promise<Server>;
  stop: (server: Server) => Promise<void>;
}

function parseCsvSet(raw: string): Set<string> {
  return new Set(
    raw
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
  );
}

/**
 * Extracts hostname (without port) safely from an HTTP Host header for DNS rebinding checks.
 */
function extractHostname(hostHeader?: string): string | null {
  if (!hostHeader || typeof hostHeader !== 'string') {
    return null;
  }
  const trimmed = hostHeader.trim().toLowerCase();
  if (!trimmed || /\s/.test(trimmed)) {
    return null;
  }
  if (trimmed.startsWith('[')) {
    const endBracket = trimmed.indexOf(']');
    return endBracket > 0 ? trimmed.slice(0, endBracket + 1) : null;
  }
  const colonIdx = trimmed.indexOf(':');
  return colonIdx > 0 ? trimmed.slice(0, colonIdx) : trimmed;
}

function extractAuthContext(req: Request): ApiAuthContext {
  const authorizationHeader =
    typeof req.headers.authorization === 'string'
      ? extractValidBearerHeader(req.headers.authorization)
      : undefined;
  const rawApproval = req.headers['x-approval-token'];
  const approvalToken =
    typeof rawApproval === 'string' &&
    !/\s/.test(rawApproval.trim()) &&
    rawApproval.trim().length > 0 &&
    rawApproval.trim().length <= 128
      ? rawApproval.trim()
      : undefined;
  const rawIdempotency = req.headers['idempotency-key'];
  const idempotencyKey =
    typeof rawIdempotency === 'string' && rawIdempotency.trim().length <= 128
      ? rawIdempotency.trim()
      : undefined;

  return { authorizationHeader, approvalToken, idempotencyKey };
}

/**
 * Lightweight single-instance fixed-window rate limiter for POST /mcp.
 * Zero extra dependencies. Complement with gateway/edge limiting for multi-instance prod.
 */
function createRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = req.ip ?? req.socket.remoteAddress ?? 'unknown';

    // Periodic lazy pruning to prevent unbounded memory growth.
    if (buckets.size > 1024) {
      for (const [k, entry] of buckets.entries()) {
        if (entry.resetAt <= now) {
          buckets.delete(k);
        }
      }
    }

    const current = buckets.get(key);
    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (current.count >= maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: 'Rate limit exceeded. Please retry later.',
        },
        id: null,
      });
      return;
    }

    current.count += 1;
    next();
  };
}

/**
 * Creates a hardened, stateless Streamable HTTP MCP Express application with the
 * exact 8 locked Twiggy Genie tools registered per request.
 */
export function createMcpApp(
  env: McpEnv,
  options: CreateMcpAppOptions = {},
): CreatedMcpApp {
  const app = express();
  const allowedOrigins = new Set([
    ...parseCsvSet(env.CORS_ORIGIN),
    'https://chatgpt.com',
    'https://chat.openai.com',
  ]);
  const allowedHosts = new Set(
    [...parseCsvSet(env.MCP_ALLOWED_HOSTS)].map((h) => h.toLowerCase()),
  );

  const apiClient =
    options.apiClient ??
    new TwiggyGenieApiClient({
      baseUrl: env.API_BASE_URL,
      timeoutMs: env.MCP_REQUEST_TIMEOUT_MS,
    });

  const serverFactory: McpServerFactory =
    options.createMcpServer ??
    ((req: Request) => {
      const mcpServer = new McpServer({
        name: env.MCP_SERVER_NAME,
        version: env.MCP_SERVER_VERSION,
      });
      registerGenieTools(mcpServer, apiClient, extractAuthContext(req));
      return mcpServer;
    });

  const mcpRateLimiter = createRateLimiter(env.MCP_RATE_LIMIT_MAX, env.MCP_RATE_LIMIT_WINDOW_MS);

  // Security headers & CORS / Origin enforcement.
  app.disable('x-powered-by');
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');

    const isOAuthRoute =
      req.path.startsWith('/.well-known/') ||
      req.path.startsWith('/mcp/.well-known/') ||
      req.path.startsWith('/oauth/');

    const origin = req.headers.origin;
    if (isOAuthRoute) {
      // RFC 9728 / RFC 8414 / RFC 7591 discovery & OAuth endpoints allow browser cross-origin reads.
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
    } else if (typeof origin === 'string') {
      if (allowedOrigins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, Accept, Mcp-Session-Id, Last-Event-ID, x-approval-token, Idempotency-Key',
        );
        res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id, WWW-Authenticate');
      } else if (req.path === '/mcp' || req.method === 'OPTIONS') {
        res.status(403).json({
          jsonrpc: '2.0',
          error: {
            code: -32000,
            message: 'Origin not permitted',
          },
          id: null,
        });
        return;
      }
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  });

  app.use(express.json({ limit: '256kb' }));

  // OAuth 2.1 discovery, DCR, PKCE S256 authorize/token & revocation endpoints.
  app.use(createOAuthRouter({ env }));

  app.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({
      status: 'ok',
      service: env.MCP_SERVER_NAME,
      transport: env.MCP_SERVER_TRANSPORT,
      timestamp: new Date().toISOString(),
    });
  });

  // DNS rebinding protection + OAuth 2.1 Bearer challenge guard on /mcp.
  app.use('/mcp', (req: Request, res: Response, next: NextFunction) => {
    // Allow path-relative /.well-known discovery routes under /mcp to fall through cleanly.
    if (req.path.startsWith('/.well-known/')) {
      next();
      return;
    }

    const hostname = extractHostname(req.headers.host);
    if (!hostname || !allowedHosts.has(hostname)) {
      res.status(403).json({
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: 'Host header not permitted',
        },
        id: null,
      });
      return;
    }

    // Strict Bearer check when Authorization is present, OR when MCP_REQUIRE_AUTH=true.
    if (req.headers.authorization !== undefined) {
      const validBearer =
        typeof req.headers.authorization === 'string'
          ? extractValidBearerHeader(req.headers.authorization)
          : undefined;
      if (!validBearer) {
        res.setHeader('WWW-Authenticate', buildWwwAuthenticateHeader(env, req));
        res.status(401).json({
          jsonrpc: '2.0',
          error: {
            code: -32001,
            message: 'Malformed Authorization header; expected Bearer <token>',
          },
          id: null,
        });
        return;
      }
    } else if (env.MCP_REQUIRE_AUTH) {
      res.setHeader('WWW-Authenticate', buildWwwAuthenticateHeader(env, req));
      res.status(401).json({
        jsonrpc: '2.0',
        error: {
          code: -32001,
          message: 'Authentication required. Complete OAuth 2.1 authorization to connect.',
        },
        id: null,
      });
      return;
    }

    next();
  });

  // Stateless Streamable HTTP endpoint: fresh McpServer + transport per POST request.
  app.post('/mcp', mcpRateLimiter, async (req: Request, res: Response) => {
    const mcpServer = serverFactory(req);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    res.on('close', () => {
      void transport.close();
      void mcpServer.close();
    });

    try {
      await mcpServer.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: {
            code: -32603,
            message: 'Internal MCP server error',
          },
          id: null,
        });
      }
    }
  });

  // In stateless Streamable HTTP mode, GET/DELETE session streams are not supported.
  const methodNotAllowedHandler = (_req: Request, res: Response) => {
    res.status(405).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed in stateless Streamable HTTP mode',
      },
      id: null,
    });
  };

  app.get('/mcp', methodNotAllowedHandler);
  app.delete('/mcp', methodNotAllowedHandler);

  // Safe 404 fallback.
  app.use((_req: Request, res: Response) => {
    res.status(404).json({ statusCode: 404, message: 'Not Found' });
  });

  // Sanitized error handler — never leaks stack traces, tokens, or internal errors.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const statusCode =
      err &&
      typeof err === 'object' &&
      'status' in err &&
      typeof (err as { status: unknown }).status === 'number' &&
      (err as { status: number }).status >= 400 &&
      (err as { status: number }).status < 500
        ? (err as { status: number }).status
        : 500;

    res.status(statusCode).json({
      statusCode,
      message: statusCode < 500 ? 'Invalid request' : 'Internal server error',
    });
  });

  const start = () =>
    new Promise<Server>((resolve, reject) => {
      const server = app.listen(env.MCP_PORT, () => resolve(server));
      server.once('error', reject);
    });

  const stop = (server: Server) =>
    new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });

  return { app, start, stop };
}
