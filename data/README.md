# Dataset Directory (`data/`)

This directory is reserved for the **official challenge dataset ZIP** previously supplied by the project owner (restaurants, menus, items, pricing, dietary metadata, etc.).

## Phase 0 Policy
- **Official source only:** Use the official challenge dataset ZIP supplied by the project owner.
- **No invented data:** Do not generate fake records, mock fixtures, or invent a replacement dataset.
- **Schema pending:** Prisma schema design remains **pending inspection** of the dataset ZIP contents.
- Raw local data files placed inside `data/` are ignored by Git (see root `.gitignore`); only this `README.md` is tracked.
- Do not commit API keys, secrets, personally identifiable information (PII), or unapproved third-party data dumps.

## Next Steps (Later Phase)
1. Inspect the exact structure and format of the official challenge dataset ZIP.
2. Map source columns to the PostgreSQL + Prisma schema in `apps/api`.
3. Add a repeatable, idempotent seed script and Zod validation before importing any records.
