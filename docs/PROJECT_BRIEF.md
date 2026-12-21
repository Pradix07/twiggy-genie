# Project Brief — Twiggy Genie

## 1. Overview
**Twiggy Genie** is a professional AI-powered food ordering platform that pairs a high-craft restaurant storefront with a conversational ordering assistant powered by LangGraph.js, OpenAI GPT, and the Model Context Protocol (MCP).

## 2. Locked Technology Stack
- **Frontend:** Next.js + TypeScript (`apps/web`)
- **Backend API:** NestJS + TypeScript (`apps/api`)
- **Database & ORM:** PostgreSQL + Prisma
- **Agent Orchestration:** LangGraph.js
- **LLM:** OpenAI GPT API
- **Tool Protocol:** Official MCP TypeScript SDK (`apps/mcp-server`)
- **Validation:** Zod
- **Deployment:** Vercel (web) + Railway (API, MCP server, PostgreSQL)

## 3. Design Direction
- Deep black and charcoal backgrounds
- Vivid warm orange accents
- Cinematic food photography
- Elegant typography with strong editorial hierarchy
- Avoid generic AI dashboard, SaaS sidebar, or neon-purple chatbot templates

## 4. Requirements

> **Baseline Note:** Exact MCP tool names and dataset source policy are locked per project owner review. Preserve all mandatory requirements, good-to-have features, and bonus features below (mapped as M1–M6, G1–G3, and B1–B3 in the project baseline).

### 4.1 Mandatory Requirements
1. **Restaurant & Menu Discovery** — Browse and search restaurants and dishes by cuisine, dietary tags, price range, rating, and availability.
2. **Menu & Item Details** — View complete item descriptions, prices, ingredients, allergens, portion info, and customization options.
3. **Cart Management** — Create a cart, add items, update quantities, remove items, and compute accurate totals server-side.
4. **Order Placement & Tracking** — Place validated orders persisted in PostgreSQL and retrieve current order status and order history.
5. **AI Conversational Ordering** — Use LangGraph.js + OpenAI GPT API to understand natural-language cravings, constraints, and cart actions.
6. **MCP Tool Layer** — Execute ordering and catalog operations exclusively through the **eight required MCP tools** built with the Official MCP TypeScript SDK.
7. **Strict Schema Validation** — Validate API inputs, agent tool payloads, and shared contracts with Zod.
8. **PostgreSQL + Prisma Persistence** — Store restaurants, menus, carts, orders, and conversation references reliably in PostgreSQL via Prisma.
9. **Premium Restaurant Web Experience** — Deliver a responsive, editorial Next.js storefront matching the dark charcoal / warm orange visual direction.
10. **Production Deployment Readiness** — Configure environment-driven deployments for Vercel (`apps/web`) and Railway (`apps/api`, `apps/mcp-server`, PostgreSQL).

### 4.2 Good-to-Have Features
1. **Dietary & Allergen Filtering** — Persistent quick-filters (veg, vegan, gluten-free, spicy, nut-free) synchronized between browse UI and AI chat.
2. **Saved Addresses & Reorder** — One-click reorder from past orders and saved delivery preferences.
3. **Curated Chef / Editorial Collections** — Featured collections and seasonal pairings presented with cinematic imagery.
4. **Smart Substitution Suggestions** — Offer close alternatives when an item is unavailable or exceeds a budget constraint.
5. **Structured Error & Empty States** — Graceful handling for out-of-stock items, LLM timeouts, and ambiguous prompts.
6. **Observability & Tool Traceability** — Structured logging of API requests, LangGraph node transitions, and MCP tool calls (without leaking secrets or PII).

### 4.3 Three Bonus Features
1. **Voice Ordering Mode** — Hands-free speech-to-text ordering flow that feeds transcripts into the existing LangGraph.js + MCP pipeline.
2. **Personalized Taste & Budget Memory** — Remember opted-in user preferences (cuisine affinities, spice level, typical budget) to tailor recommendations.
3. **Live Order Progress Timeline** — Real-time visual order lifecycle view (Confirmed → Preparing → Quality Check → Out for Delivery → Delivered).

## 5. Exact Eight Required MCP Tool Names
See [ARCHITECTURE.md](ARCHITECTURE.md#4-the-eight-required-mcp-tools) for the full contract table.

1. `search_restaurants`
2. `get_menu`
3. `add_to_cart`
4. `view_cart`
5. `preview_order`
6. `place_order`
7. `track_order`
8. `cancel_order`

> **Locked:** These exact eight MCP tool names are confirmed by the project owner.

## 6. Dataset Source Policy
- **Source:** Official challenge dataset ZIP previously supplied by the project owner.
- **Strict Rule:** Do not generate fake records or invent a replacement dataset.
- **Schema Design:** Prisma schema design remains **pending inspection** of the official challenge dataset ZIP.

## 7. Phase 0 Out of Scope
- Full web or backend application implementation
- Authentication / authorization flows
- Database schema migrations or seed data
- LangGraph.js agent graphs or OpenAI API calls
- MCP tool handlers
- Voice features
- Invented dataset records, real API keys, or secrets
