# `@twiggy-genie/api`

Backend service for **Twiggy Genie** built with **NestJS + TypeScript**, **PostgreSQL + Prisma**, and **Zod**.

## Implemented (Day 1 Phase 2 — Backend Foundation)
- **Validated environment config (`src/config/`):** `@nestjs/config` global module + Zod schema (`NODE_ENV`, `API_PORT`, `CORS_ORIGIN`, `DATABASE_URL`). Never logs secret values.
- **Prisma lifecycle (`src/database/`):** Global `PrismaService` extending `PrismaClient` with `OnModuleInit` (`$connect`), `OnModuleDestroy` (`$disconnect`), and a safe read-only `checkHealth()` probe (`SELECT 1`).
- **Health endpoint (`src/health/`):** `GET /health` returns `{ status, service, timestamp, database: { status } }` (`200` when DB is up, `503` when DB is down). Never exposes credentials or raw driver errors.
- **Global validation (`src/common/pipes/validation.pipe.ts`):** NestJS `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`).
- **Error handling (`src/common/filters/all-exceptions.filter.ts`):** Consistent JSON error responses with `requestId`, suppressing internal details for 5xx errors.
- **Structured logging (`src/common/middleware/request-logging.middleware.ts`):** JSON request logs (`requestId`, `method`, `path`, `statusCode`, `durationMs`) without logging headers, bodies, or credentials.

## Local Setup
1. Ensure root `.env` defines `DATABASE_URL` pointing to `twiggy_genie` (never commit `.env`).
2. Ensure Prisma Client is generated (`pnpm run prisma:generate`).
3. Build and start the API:
   ```bash
   pnpm --filter @twiggy-genie/api build
   pnpm dev:api
   ```
   The API listens on `API_PORT` (default `4000`).

## Health Check
```bash
curl http://localhost:4000/health
```
Expected response when PostgreSQL is reachable (`HTTP 200`):
```json
{
  "status": "ok",
  "service": "twiggy-genie-api",
  "timestamp": "2026-12-22T15:00:00.000Z",
  "database": { "status": "up" }
}
```
When PostgreSQL is unreachable, returns `HTTP 503` with `"status": "degraded"` and `"database": { "status": "down" }`.

## Scripts
- `pnpm --filter @twiggy-genie/api build` — Compile TypeScript to `dist/`
- `pnpm --filter @twiggy-genie/api typecheck` — Strict TypeScript check (`--noEmit`)
- `pnpm --filter @twiggy-genie/api lint` — Run ESLint with flat configuration (`eslint.config.mjs`) and TypeScript support
- `pnpm --filter @twiggy-genie/api test` — Run unit & smoke integration tests (Vitest + Supertest)

## Out of Scope in Phase 2
Authentication, commerce endpoints, MCP tools, LangGraph.js agent, and OpenAI integration are scheduled for upcoming phases.

## Security & Deployment Configuration (Day 2)
- **Argon2id parameters:** `memoryCost: 19456` (19 MiB), `timeCost: 2`, `parallelism: 1` (OWASP-aligned and sized for Railway container limits).
- **Proxy trust (`TRUST_PROXY_HOPS`):** Defaults to `0` (disabled). Never blindly trust all proxies. When deploying behind Railway's reverse proxy, explicitly set `TRUST_PROXY_HOPS=1` so client IPs and rate limiting resolve accurately.
- **Rate limiting:** Uses NestJS `@nestjs/throttler` in-memory storage (`5 req / 60s` on `/auth/register` and `/auth/login`). Effective for single-instance deployments; migrate to shared Redis-backed storage before scaling to multiple API replicas.
