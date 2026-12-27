# Development Log — Twiggy Genie

## 2026-12-21 — Phase 0: Foundation & Documentation

### Workspace Inspection
- Checked workspace directory: empty (no existing files, no `.git` directory, no remote).
- Checked local tooling:
  - Node.js: `v24.19.0`
  - npm: `11.17.0`
  - corepack: `0.35.0`
  - git: `2.55.0.windows.5`
  - `pnpm`: not currently in `PATH` (enable via `corepack enable` when ready to install packages).

### Completed
- Created pnpm TypeScript monorepo configuration: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`.
- Created directory scaffolds: `apps/web`, `apps/api`, `apps/mcp-server`, `packages/shared` (minimal placeholder `package.json`, `tsconfig.json`, `README.md`, and `packages/shared/src/index.ts`).
- Created documentation: `docs/PROJECT_BRIEF.md`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT_ROADMAP.md`, `docs/DEVELOPMENT_LOG.md`.
- Created root files: `README.md`, `.gitignore`, `.env.example`, `data/README.md`.
- Documented locked stack, design direction, mandatory requirements, good-to-have features, three bonus features, and the eight baseline MCP tool names.
- Initialized local Git repository on `main` without committing, pushing, or inventing a remote URL.

### Explicitly Deferred (Out of Scope for Phase 0)
- Application code (Next.js, NestJS), AI agent (LangGraph.js / OpenAI), authentication, Prisma schema/migrations, MCP tool implementations, voice features, dataset records, and API keys/secrets.

### Open Items for User Review
1. Confirm or replace the baseline **mandatory requirements**, **good-to-have features**, and **three bonus features** against the authoritative PRD if needed.
2. Enable `pnpm` (e.g., `corepack enable`) before Phase 1 dependency installation.

## 2026-12-21 — Phase 0: Baseline Corrections & GitHub Preparation

### Updated
- Replaced the baseline MCP tool list everywhere with the exact eight confirmed names:
  `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
- Documented the official dataset policy in `docs/PROJECT_BRIEF.md`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT_ROADMAP.md`, and `data/README.md`: use the official challenge dataset ZIP supplied by the project owner; do not invent fake records; keep Prisma schema design pending dataset inspection.
- Preserved all approved requirements, architecture decisions, security rules, and all three bonus features.
- Configured Git remote `origin` as `https://github.com/Pradix07/twiggy-genie.git`.
- Prepared initial commit (`chore: initialize Twiggy Genie project foundation`) after JSON/config and hygiene checks.

## 2026-12-22 — Day 1 Phase 2: NestJS Backend Foundation

### Completed
- Implemented modular NestJS TypeScript foundation in `apps/api`:
  - `src/config/env.schema.ts` & `src/config/config.module.ts` (`@nestjs/config` + Zod validation, secret-safe errors).
  - `src/database/prisma.service.ts` & `src/database/database.module.ts` (`PrismaService` with lifecycle connect/disconnect and read-only `checkHealth()`).
  - `src/health/` (`GET /health` returning `200`/`503` without exposing credentials or internal errors).
  - `src/common/pipes/validation.pipe.ts`, `src/common/filters/all-exceptions.filter.ts`, and `src/common/middleware/request-logging.middleware.ts`.
  - Unit tests (`env.schema.spec.ts`, `health.service.spec.ts`) and smoke integration test (`health.smoke.spec.ts`).
- Updated `apps/api/package.json`, root `package.json`, and `apps/api/README.md` with setup, build, typecheck, test, and health-check documentation.


## 2026-12-27 — Final Submission Completion (Group Ordering, Smart Suggestions, Eval, Complete Frontend & Voice Genie)

### Completed & Verified
- **Evaluation (`apps/api/src/eval/` + `scripts/eval-runner.mjs`):**
  - Implemented `POST /api/eval/token` (rate-limited, strict Zod/class-validator DTO, isolated `eval+<uuid>@eval.twiggygenie.local` users, SHA-256 hashed bearer tokens).
  - Live runner executed all 40 supplied intents (`40/40`, `100%`, `0` constraint violations, `105 ms` avg latency) and `8/8` security/isolation checks. Synthetic eval users cleaned from PostgreSQL afterward.
- **Smart Food Suggestions (`apps/api/src/suggestions/`):**
  - `GET /suggestions` with deterministic filtering (Asia/Kolkata operating hours, dish availability, diet/Jain, excluded allergens, spice level, integer paise budget) before ranking (meal period, order history, optional real Open-Meteo weather when `WEATHER_PROVIDER_ENABLED=true`, never fabricated).
- **Group Ordering (`apps/api/src/groups/`):**
  - Full lifecycle over existing Prisma `GroupOrder`/`GroupParticipant`/`GroupParticipantAllergen` schema: create, list, join by CSPRNG expiring code, rotate code, lock/unlock, cancel, add/update/remove own items (strict combined allergen hard-blocking across all participants), host-only preview, atomic idempotent checkout with explicit human approval + high-value (> ₹2,000) confirmation.
- **Web Storefront (`apps/web`):**
  - Applied Cliff-House-inspired editorial design (`Inter Tight`, `#EDE3D8` warm sand, `#15120F` charcoal, `#C07A58` terracotta, floating pill nav, Lenis smooth scroll, bespoke generated local hero/band visuals, pinned 3D gallery backed by live API, 4-stage clip-path process wipe, parallax closing band).
  - Added HttpOnly-cookie BFF routes (`/api/auth/login`, `/register`, `/logout`, `/me`, `/api/proxy/[...path]`).
  - Built all missing screens: `/login`, `/signup`, `/dashboard`, `/profile` (preferences + address CRUD), `/cart` (with explicit approval & high-value > ₹2,000 modals), `/orders`, `/orders/[id]` (timeline + cancel), `/suggestions`, `/groups`, `/groups/[id]`, `/voice` (original animated SVG/CSS Voice Genie companion with STT/TTS/mute/stop/text fallback wired to LangGraph `/agent/threads/*`).
  - Wired real `Add` to cart buttons on `/restaurants/[id]` dish cards.
- **Documentation & Deployment Configs:**
  - Updated `README.md`; created `docs/SECURITY.md`, `docs/API_REFERENCE.md`, `docs/EVALUATION.md`, `docs/DEPLOYMENT.md` (incl. 20-min walkthrough), `render.yaml`, `apps/web/vercel.json`.

### Verification Summary
- `prisma validate` & `prisma migrate status`: valid, 3 migrations up to date.
- `apps/api`: typecheck PASS, lint PASS, build PASS, `94/94` unit tests PASS (`31` DB-integration tests skipped without live flag).
- `apps/mcp-server`: typecheck PASS, lint PASS, build PASS, `17/17` unit tests PASS (`1` E2E skipped).
- `apps/web`: typecheck PASS, lint PASS (`0` errors, `0` warnings), `13/13` unit tests PASS, production build PASS (`20` routes incl. 5 BFF API routes).
- Live HTTP probes confirmed all web, API, and MCP routes responding `200`.

### Blocked by External Credentials / Manual Steps
- Live OpenAI GPT inference (`OPENAI_API_KEY` absent in root `.env`).
- Live Render (`render.yaml`) & Vercel (`apps/web/vercel.json`) cloud deployments (`gh`, `vercel`, and `render` CLIs not installed; no hosting tokens or managed cloud `DATABASE_URL` configured).
- Official external hidden evaluator not executed locally.


## 2026-12-27 — Remote MCP Client, Render Blueprint Fix & Full Live Verification

### Completed & Verified
- **Remote MCP Client (`apps/api/src/agent/tools/mcp-http-tool.adapter.ts`):**
  - Added `@modelcontextprotocol/sdk@^1.32.3` to `apps/api` and implemented `McpHttpToolAdapter` implementing `GenieToolPort` over Streamable HTTP (`/mcp`).
  - Validates remote `tools/list` exposes **exact** 8 locked `GENIE_TOOL_NAMES` (rejects missing/extra tools).
  - Propagates ephemeral Bearer token (`accessToken`) and out-of-band `x-approval-token` / `Idempotency-Key` via `AsyncLocalStorage` (`GenieTrustedRunContext` -> `TrustedToolContext`) — physically excluded from LLM messages, DB rows, and LangGraph checkpoints.
  - Timeouts, single retry on idempotent read-only tools only, clean transport/client shutdown, and clean `TOOL_TRANSPORT=local` fallback.
  - Verified live: `McpHttpToolAdapter` -> `http://127.0.0.1:4100/mcp` -> `http://127.0.0.1:4000` -> PostgreSQL (discovered exact 8 tools, executed `search_restaurants`).
- **Render Blueprint Fix (`render.yaml`):**
  - Fixed `MCP_ALLOWED_ORIGINS` -> `CORS_ORIGIN` on `twiggy-genie-mcp` to match `apps/mcp-server/src/config/env.ts` (prevents production `403 Origin not permitted`).
  - Added `TOOL_TRANSPORT=mcp`, `MCP_SERVER_URL`, and `MCP_REQUEST_TIMEOUT_MS` to `twiggy-genie-api`.
- **Full Executed Test Totals (0 skipped, 0 failed):**
  - `apps/api`: `131/131` (incl. all `32` live PostgreSQL integration tests + `PostgresSaver` checkpoint restart + `6` `McpHttpToolAdapter` tests)
  - `apps/mcp-server`: `18/18` (incl. live `mcp-e2e.integration.spec.ts`)
  - `apps/web`: `13/13` + clean production build (`20` routes)
  - Live cleanup confirmed: `120` restaurants, `3,000` dishes, `8` cuisines, `7` allergens, `0` stray users/carts/orders.
- **OpenAI Key Status:** Confirmed `OPENAI_API_KEY` absent. App boots cleanly and returns explicit HTTP `503` configuration error (`OpenAI chat model is not configured (OPENAI_API_KEY is missing)`) when live GPT chat is requested — zero fabricated AI responses.
