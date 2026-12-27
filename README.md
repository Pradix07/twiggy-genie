# Twiggy Genie

AI-powered food ordering platform built as a TypeScript `pnpm` monorepo with deterministic safety controls, explicit human order approval, Streamable HTTP MCP tooling, LangGraph.js orchestration, voice ordering, group ordering, and smart recommendations.

> **Important:** Payments, courier dispatch, and restaurant fulfillment are **simulated** for the challenge. Real payment gateways and live courier tracking are not integrated.

---

## Architecture

```mermaid
flowchart LR
  Web["Next.js Web + Voice UI (apps/web)"] -->|"HttpOnly Cookie BFF /api/proxy/*"| API["NestJS API (apps/api)"]
  API --> DB[("PostgreSQL + Prisma (22 models)")]
  API --> Graph["LangGraph.js Agent + PG Checkpointer"]
  MCP["MCP Server /mcp (apps/mcp-server)"] -->|"Bearer Forwarding"| API
  Client["External MCP Clients"] -->|"Streamable HTTP"| MCP
  API -.->|"Optional when key set"| OpenAI["OpenAI GPT API"]
  API -.->|"Optional Open-Meteo"| Weather["Weather API"]
```

## Locked Technology Stack
- **Frontend:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, Lenis
- **Backend:** NestJS 11, TypeScript, PostgreSQL, Prisma 6.19.3
- **AI Agent:** LangGraph.js, PostgreSQL checkpointer, OpenAI GPT API
- **MCP:** Official MCP TypeScript SDK, Streamable HTTP at `/mcp`
- **Validation:** Zod + NestJS `ValidationPipe`
- **Deployment Targets:** Vercel (`apps/web`), Render (`apps/api`, `apps/mcp-server`), Managed PostgreSQL

## Exact Eight MCP Tools
1. `search_restaurants`
2. `get_menu`
3. `add_to_cart`
4. `view_cart`
5. `preview_order`
6. `place_order`
7. `track_order`
8. `cancel_order`

Human approval endpoints (`/orders/confirmations/:id/approve` and `/orders/confirmations/:id/approve-high-value`) are **never** exposed as MCP tools.

## Features
- **Auth & Profiles:** Argon2id hashing, opaque SHA-256 session tokens, HttpOnly BFF cookies, diet/allergen/spice/budget preferences, multi-address CRUD.
- **Commerce Catalog:** 120 restaurants, 3,000 dishes, 8 cuisines, 7 allergens, `Asia/Kolkata` schedule evaluation (including overnight hours), ETA breakdown.
- **Cart & Secure Checkout:** Atomic versioned carts, integer paise pricing, SHA-256 snapshot confirmation (10-min TTL), single-use explicit human approval, separate high-value (> ₹2,000) confirmation modal, idempotent placement, lifecycle tracking & pre-dispatch cancellation.
- **Group Ordering:** Host-created shared carts, CSPRNG expiring/rotatable invite codes, combined allergen hard-blocking across all participants, participant ownership checks, host-only checkout.
- **Smart Food Suggestions:** Deterministic dietary/allergen/spice/budget filtering before meal-period/history/optional real weather ranking, with explicit selection reasons.
- **Voice Genie Assistant:** Animated culinary SVG/CSS companion (idle, listening, processing, speaking), browser SpeechRecognition + `speechSynthesis`, mute/stop controls, duplicate-command guard, text fallback, wired to LangGraph `/agent/threads/*`.
- **Evaluation Endpoint:** `POST /api/eval/token` + reproducible runner (`node scripts/eval-runner.mjs`).

## Local Setup

```bash
pnpm install
# Copy .env.example to .env and configure DATABASE_URL (+ optional OPENAI_API_KEY)
pnpm run prisma:generate
pnpm run db:migrate:deploy
pnpm exec prisma db seed   # Requires official data/restaurants.json & data/dishes.json
```

Start services:
```bash
pnpm --filter @twiggy-genie/api dev         # http://localhost:4000
pnpm --filter @twiggy-genie/mcp-server dev  # http://localhost:4100/mcp
pnpm --filter @twiggy-genie/web dev         # http://localhost:3000
```

## Documentation
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [docs/API_REFERENCE.md](docs/API_REFERENCE.md)
- [docs/DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md)
- [docs/SECURITY.md](docs/SECURITY.md)
- [docs/EVALUATION.md](docs/EVALUATION.md)
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- [docs/DEVELOPMENT_LOG.md](docs/DEVELOPMENT_LOG.md)

## Screenshots
_Placeholders — add production screenshots after Render/Vercel deployment:_
- Landing Page: `[TODO: screenshot]`
- Restaurant Discovery & Menu: `[TODO: screenshot]`
- Voice Genie Assistant: `[TODO: screenshot]`
- Group Ordering Room: `[TODO: screenshot]`
- Cart, Approval & High-Value Modals: `[TODO: screenshot]`
