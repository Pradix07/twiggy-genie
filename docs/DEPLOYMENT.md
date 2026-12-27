# Twiggy Genie — Deployment Guide (Render + Vercel + PostgreSQL)

## Architecture
- **Frontend (`apps/web`):** Vercel (Next.js 15 App Router)
- **Backend API (`apps/api`):** Render Web Service (NestJS 11 + Prisma)
- **MCP Server (`apps/mcp-server`):** Render Web Service (Streamable HTTP at `/mcp`)
- **Database:** Managed PostgreSQL (Render Postgres / Supabase / Railway)

## Step 1 — Managed PostgreSQL & Render Services
A ready-to-use Render Blueprint is included at [render.yaml](../render.yaml).

1. Connect the public GitHub repository (`Pradix07/twiggy-genie`) in Render → **New Blueprint**.
2. Set the secret environment variables (marked `sync: false`):
   - **API (`twiggy-genie-api`):** `CORS_ORIGIN`, `OPENAI_API_KEY` (optional for non-LLM endpoints; required for live GPT chat).
   - **MCP (`twiggy-genie-mcp`):** `API_BASE_URL`, `MCP_ALLOWED_HOSTS`, `MCP_ALLOWED_ORIGINS`.
3. Deploy. Render runs `db:migrate:deploy` on API startup and checks `/health`.
4. Seed the official dataset once using a one-off Render shell (`pnpm exec prisma db seed`) after uploading the official challenge JSON files securely (`data/restaurants.json`, `data/dishes.json`).

## Step 2 — Vercel Frontend
1. Import `Pradix07/twiggy-genie` in Vercel and set **Root Directory** to `apps/web`.
2. Configuration is provided in [apps/web/vercel.json](../apps/web/vercel.json).
3. Set environment variable:
   - `NEXT_PUBLIC_API_URL=https://<your-render-api>.onrender.com`
4. Deploy and copy the production Vercel URL back into Render's `CORS_ORIGIN` and `MCP_ALLOWED_ORIGINS`.

## Step 3 — Live Verification Checklist
- `GET https://<api>/health` → `200` with `database.status === "up"`
- `GET https://<mcp>/health` → `200`
- Streamable HTTP MCP client connects to `https://<mcp>/mcp` and lists exact 8 tools
- `POST https://<api>/api/eval/token` returns `201` with fresh bearer token
- Vercel frontend loads `/`, `/restaurants`, `/login`, `/signup`, `/cart`, `/voice`, `/groups`, `/suggestions`

## 20-Minute AI Walkthrough Script
1. **0–3 min:** Problem & architecture (`apps/web` BFF → `apps/api` → PostgreSQL + Prisma → `apps/mcp-server` `/mcp` → LangGraph.js).
2. **3–6 min:** Security foundation (Argon2id, SHA-256 tokens, HttpOnly cookies, `eval` isolation, prompt-injection defense on untrusted catalog descriptions).
3. **6–10 min:** Commerce & Order Safety (Asia/Kolkata overnight hours, integer paise, preview snapshot hash, explicit human approval + separate high-value `> ₹2,000` modal, idempotency leases).
4. **10–14 min:** MCP Server & LangGraph (exact 8 tools over Streamable HTTP, `interrupt()` / resume, secret redaction).
5. **14–17 min:** Voice Genie + Group Ordering + Smart Suggestions (living culinary emblem, shared allergen hard-block across all group participants, deterministic filtering + optional Open-Meteo weather).
6. **17–20 min:** Evaluation (`POST /api/eval/token`, `scripts/eval-runner.mjs`), live limits (simulated payments/delivery), and roadmap.
