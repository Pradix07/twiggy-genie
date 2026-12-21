# Architecture — Twiggy Genie

## 1. High-Level System Architecture

```mermaid
flowchart LR
    Web["apps/web<br/>Next.js + TypeScript<br/>(Vercel)"]
    API["apps/api<br/>NestJS + TypeScript<br/>(Railway)"]
    Agent["LangGraph.js Orchestrator<br/>+ OpenAI GPT API"]
    MCP["apps/mcp-server<br/>Official MCP TypeScript SDK<br/>(Railway)"]
    DB[("PostgreSQL<br/>via Prisma ORM")]
    Shared["packages/shared<br/>Types & Zod Schemas"]

    Web -->|"HTTPS / REST + Zod"| API
    API --> Agent
    Agent -->|"MCP Tool Calls"| MCP
    API -->|"Prisma"| DB
    MCP -->|"Prisma / API Client"| DB
    Shared -.-> Web
    Shared -.-> API
    Shared -.-> MCP
```

## 2. Monorepo Structure
- `apps/web` — Customer-facing Next.js storefront with dark charcoal/black editorial design and warm orange accents.
- `apps/api` — NestJS REST API, LangGraph.js conversational workflow, OpenAI GPT integration, and Prisma data access.
- `apps/mcp-server` — Dedicated MCP server using the Official MCP TypeScript SDK exposing the exact eight required tools.
- `packages/shared` — Shared TypeScript types, domain constants, and Zod schemas reused across web, API, and MCP server.
- `data/` — Placement directory for the real dataset (gitignored except `data/README.md`).
- `docs/` — Architecture, brief, roadmap, and development log.

## 3. Data Flow & Validation Boundaries
1. **User → Web (`apps/web`):** Customer interacts via browse UI or conversational Genie drawer.
2. **Web → API (`apps/api`):** Typed requests validated with **Zod** schemas from `packages/shared`.
3. **API → LangGraph.js + OpenAI GPT:** Agent classifies intent, gathers constraints, and chooses from the registered MCP tools.
4. **LangGraph.js → MCP Server (`apps/mcp-server`):** Tool inputs and outputs are strictly validated with **Zod** before execution.
5. **MCP Server / API → PostgreSQL (Prisma):** All cart totals, prices, and order state transitions are computed and persisted server-side.

## 4. The Eight Required MCP Tools

> **Locked Baseline:** These exact eight MCP tool names are confirmed by the project owner.

| # | Tool Name | Purpose | Status |
| --- | --- | --- | --- |
| 1 | `search_restaurants` | Search/filter restaurants by query, cuisine, rating, dietary tags, or price range | Planned (Phase 0 doc only) |
| 2 | `get_menu` | Fetch categorized menu items for a specified restaurant | Planned (Phase 0 doc only) |
| 3 | `add_to_cart` | Add a validated menu item and options to the active cart | Planned (Phase 0 doc only) |
| 4 | `view_cart` | Inspect current cart contents, item quantities, and server-computed subtotal | Planned (Phase 0 doc only) |
| 5 | `preview_order` | Generate a validated pre-checkout order summary (items, fees, taxes, total) without placing the order | Planned (Phase 0 doc only) |
| 6 | `place_order` | Validate cart contents, compute authoritative totals, and persist an order | Planned (Phase 0 doc only) |
| 7 | `track_order` | Retrieve the current lifecycle status and tracking summary for a placed order | Planned (Phase 0 doc only) |
| 8 | `cancel_order` | Cancel an eligible order and record the status transition server-side | Planned (Phase 0 doc only) |

> **Database Schema Note:** Prisma schema design for PostgreSQL remains **pending inspection** of the official challenge dataset ZIP previously supplied by the project owner. Do not invent dataset records or prematurely lock column mappings.

## 5. Security & Configuration Boundaries
- All secrets (`OPENAI_API_KEY`, `DATABASE_URL`, `SESSION_SECRET`) live exclusively server-side in environment variables.
- `.env.example` documents required keys with placeholder values only.
- `.env` and `.env.*` (except `.env.example`) are excluded via `.gitignore`.
- No authentication is implemented in Phase 0; auth boundaries will be designed before production exposure.

## 6. Deployment Topology (Planned)
- **Vercel:** `apps/web` (Next.js frontend, `NEXT_PUBLIC_API_URL` pointing to Railway API)
- **Railway:**
  - `apps/api` (NestJS backend service)
  - `apps/mcp-server` (MCP server service)
  - Managed **PostgreSQL** instance
