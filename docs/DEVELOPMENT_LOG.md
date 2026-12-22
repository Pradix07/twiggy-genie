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
