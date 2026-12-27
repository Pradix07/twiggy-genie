import { z } from 'zod';

/**
 * Validated runtime environment schema for Twiggy Genie API.
 * Security rule: never log or echo DATABASE_URL or any secret values.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z
    .string()
    .trim()
    .min(1)
    .default('http://localhost:3000'),
  DATABASE_URL: z
    .string()
    .trim()
    .min(1, 'DATABASE_URL is required')
    .refine(
      (value) => value.startsWith('postgresql://') || value.startsWith('postgres://'),
      'DATABASE_URL must use the postgresql:// or postgres:// scheme',
    ),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),
  // Explicit reverse-proxy hop count (0 = disabled; never blindly trust all proxies).
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  // AI agent configuration (optional OPENAI_API_KEY so API boots safely when unconfigured).
  OPENAI_API_KEY: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().min(1).optional(),
  ),
  OPENAI_MODEL: z.string().trim().min(1).default('gpt-4o-mini'),
  AGENT_MAX_STEPS: z.coerce.number().int().min(1).max(20).default(8),
  // Optional real weather provider (Open-Meteo, no API key required). Disabled by default so tests stay offline.
  WEATHER_PROVIDER_ENABLED: z
    .preprocess((v) => (v === 'true' || v === true ? true : false), z.boolean())
    .default(false),
  // Optional MCP server URL for remote Streamable HTTP integration checks.
  MCP_SERVER_URL: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().url().optional(),
  ),
  // Tool transport mode for LangGraph: 'local' (in-process) or 'mcp' (remote Streamable HTTP /mcp).
  TOOL_TRANSPORT: z.enum(['local', 'mcp']).default('local'),
  MCP_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).default(15_000),
});

export type AppEnv = z.infer<typeof envSchema>;

/**
 * Validates environment variables without ever printing secret values.
 */
export function validateEnv(rawEnv: Record<string, unknown>): AppEnv {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration — ${issues}`);
  }
  return parsed.data;
}
