# Twiggy Genie

A professional AI-powered food ordering platform built as a TypeScript monorepo.

> **Current status:** Phase 0 (Foundation & Documentation). Application code, AI agent, authentication, database migrations, MCP tools, and voice features are intentionally **not** implemented yet.

## Locked Stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js + TypeScript |
| Backend API | NestJS + TypeScript |
| Database & ORM | PostgreSQL + Prisma |
| Agent Orchestration | LangGraph.js |
| LLM | OpenAI GPT API |
| Tool Protocol | Official MCP TypeScript SDK |
| Validation | Zod |
| Deployment | Vercel (`apps/web`) + Railway (`apps/api`, `apps/mcp-server`, PostgreSQL) |

## Design Direction

Premium restaurant website aesthetic:
- Deep black / charcoal backgrounds
- Vivid warm orange accents
- Cinematic food photography
- Elegant typography
- No generic AI dashboard layouts

## Monorepo Structure

```text
Twiggy-Genie/
├── apps/
│   ├── web/          # Next.js storefront (Vercel)
│   ├── api/          # NestJS backend + LangGraph.js + Prisma (Railway)
│   └── mcp-server/   # Official MCP TypeScript SDK server (Railway)
├── packages/
│   └── shared/       # Shared TypeScript types, constants, Zod schemas
├── data/             # Real dataset placement notes (no invented records)
├── docs/
│   ├── PROJECT_BRIEF.md
│   ├── ARCHITECTURE.md
│   ├── DEVELOPMENT_ROADMAP.md
│   └── DEVELOPMENT_LOG.md
├── .env.example
├── .gitignore
├── package.json
├── pnpm-workspace.yaml
└── tsconfig.base.json
```

## Documentation

- [Project Brief](docs/PROJECT_BRIEF.md) — Vision, design direction, requirements, good-to-have features, bonus features, and Phase 0 scope
- [Architecture](docs/ARCHITECTURE.md) — System design, data flow, deployment topology, and the eight required MCP tool names
- [Development Roadmap](docs/DEVELOPMENT_ROADMAP.md) — Phased implementation plan
- [Development Log](docs/DEVELOPMENT_LOG.md) — Chronological engineering log
- [Dataset Guide](data/README.md) — Placement and integrity rules for real dataset files

## Local Setup (Phase 0)

1. Ensure Node.js `>=20` and `pnpm` (via Corepack: `corepack enable`) are available.
2. Copy `.env.example` to `.env` once local credentials are ready (never commit `.env`).
3. Do not run migrations or start services yet — Phase 0 contains directory scaffolding and documentation only.

## Git Status

Repository is initialized locally and prepared for GitHub. No commits, pushes, or remotes have been configured automatically.
