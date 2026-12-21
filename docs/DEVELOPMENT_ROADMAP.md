# Development Roadmap — Twiggy Genie

## Phase 0 — Foundation & Documentation (Current)
- [x] Inspect workspace and Git status
- [x] Initialize pnpm TypeScript monorepo config
- [x] Scaffold `apps/web`, `apps/api`, `apps/mcp-server`, `packages/shared`
- [x] Create `README.md`, `.gitignore`, `.env.example`, `data/README.md`
- [x] Document brief, architecture, roadmap, development log, requirements, bonus features, and the 8 MCP tool names
- [x] Confirm exact 8 MCP tool names and official challenge dataset ZIP source
- [ ] Configure GitHub remote (`origin`), make initial commit, and push `main`

## Phase 1 — Dataset Inspection, Database Schema & Shared Contracts
- Inspect the official challenge dataset ZIP supplied by the project owner before finalizing schema design
- Define shared domain types and Zod schemas in `packages/shared`
- Initialize Prisma with PostgreSQL in `apps/api`
- Model restaurants, menus, items, customizations, carts, orders, and order status history based on the inspected dataset
- Create idempotent seed script for the **official challenge dataset** (no invented records)

## Phase 2 — MCP Server (Official MCP TypeScript SDK)
- Bootstrap `apps/mcp-server` with the Official MCP TypeScript SDK
- Implement and Zod-validate all eight required MCP tools
- Add unit/integration tests for each tool contract and edge case

## Phase 3 — Backend API & AI Agent (NestJS + LangGraph.js + OpenAI)
- Bootstrap `apps/api` with NestJS + TypeScript
- Expose REST endpoints for restaurants, menus, carts, orders, and chat
- Build LangGraph.js agent workflow connected to `apps/mcp-server` and OpenAI GPT API
- Enforce server-side price calculation, error handling, and structured logging

## Phase 4 — Premium Web Storefront (Next.js)
- Bootstrap `apps/web` with Next.js + TypeScript
- Build design system: deep black/charcoal palette, vivid warm orange accents, elegant typography, cinematic food imagery
- Implement restaurant discovery, editorial collections, menu/item view, cart drawer, checkout flow, order tracking, and Genie conversational UI

## Phase 5 — Good-to-Have & Bonus Features
- Dietary/allergen filter sync, saved addresses/reorder, smart substitutions
- **Bonus 1:** Voice ordering mode
- **Bonus 2:** Personalized taste & budget memory
- **Bonus 3:** Live order progress timeline

## Phase 6 — Testing, Hardening & Deployment
- End-to-end tests across web, API, MCP server, and agent flows
- Configure auth, rate limiting, CORS, and secret management
- Deploy `apps/web` to **Vercel** and `apps/api`, `apps/mcp-server`, and PostgreSQL to **Railway**
