import { z } from 'zod';

/**
 * Validated runtime environment schema for Twiggy Genie MCP Server.
 * Note: OPENAI_API_KEY and DATABASE_URL are NOT required or used by apps/mcp-server.
 */
export const mcpEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  MCP_PORT: z.coerce.number().int().min(1).max(65535).default(4100),
  MCP_SERVER_NAME: z.string().trim().min(1).max(80).default('twiggy-genie-mcp'),
  MCP_SERVER_VERSION: z.string().trim().min(1).max(32).default('0.1.0'),
  MCP_SERVER_TRANSPORT: z.literal('streamable-http').default('streamable-http'),
  API_BASE_URL: z
    .string()
    .trim()
    .url('API_BASE_URL must be a valid HTTP/HTTPS URL')
    .refine(
      (value) => value.startsWith('http://') || value.startsWith('https://'),
      'API_BASE_URL must use http:// or https://',
    )
    .default('http://localhost:4000'),
  CORS_ORIGIN: z
    .string()
    .trim()
    .min(1)
    .refine(
      (value) => !value.split(',').some((o) => o.trim() === '*'),
      'Wildcard CORS_ORIGIN "*" is not permitted',
    )
    .default('http://localhost:3000'),
  /**
   * Comma-separated allow-list of hostnames accepted in the HTTP Host header
   * (DNS rebinding protection for Streamable HTTP).
   */
  MCP_ALLOWED_HOSTS: z
    .string()
    .trim()
    .min(1)
    .default('localhost,127.0.0.1,[::1]'),
  MCP_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).default(15_000),
  MCP_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10_000).default(120),
  MCP_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3_600_000).default(60_000),
  /**
   * Canonical public origin for OAuth 2.1 metadata discovery (RFC 9728 / RFC 8414),
   * e.g. `https://twiggy-genie-mcp-j3ep.onrender.com`. Derived from request Host if omitted.
   */
  MCP_PUBLIC_URL: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .trim()
      .url('MCP_PUBLIC_URL must be a valid HTTP/HTTPS URL')
      .refine(
        (value) => value.startsWith('http://') || value.startsWith('https://'),
        'MCP_PUBLIC_URL must use http:// or https://',
      )
      .optional(),
  ),
  OAUTH_CODE_TTL_SECONDS: z.coerce.number().int().min(60).max(600).default(300),
  /**
   * When true, ALL `/mcp` requests without a valid Bearer token return HTTP 401
   * with RFC 9728 `WWW-Authenticate: Bearer resource_metadata=...` to trigger
   * automatic OAuth 2.1 discovery in ChatGPT and strict MCP clients.
   */
  MCP_REQUIRE_AUTH: z
    .preprocess((v) => v === 'true' || v === true, z.boolean())
    .default(false),
});

export type McpEnv = z.infer<typeof mcpEnvSchema>;

/**
 * Validates MCP server environment variables without exposing secret values.
 */
export function validateMcpEnv(rawEnv: Record<string, unknown>): McpEnv {
  const parsed = mcpEnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid MCP server environment configuration — ${issues}`);
  }
  return parsed.data;
}
