# Dataset Directory (`data/`)

This directory holds the **official challenge dataset** for **Twiggy Genie**, which must be obtained from the **original challenge dataset ZIP** supplied by the project owner.

## Git Policy
- Official dataset files inside `data/` are **intentionally excluded from Git** (ignored by root `.gitignore`, keeping only `data/README.md` tracked) because redistribution permission for public Git hosting has **not yet been verified**.
- Do not commit API keys, secrets, personally identifiable information (PII), or unapproved third-party data dumps.

## Required Files & Exact Locations
Extract the official challenge ZIP and place the following files directly inside `data/`:

| File | Required For |
| --- | --- |
| `data/restaurants.json` | **Database seeding** (required by `prisma/seed.mjs`) |
| `data/dishes.json` | **Database seeding** (required by `prisma/seed.mjs`) |
| `data/intents.json` | **Evaluation suite** (required for evaluation, **not** database seeding) |

- **Optional CSV files:** `data/restaurants.csv` and `data/dishes.csv` are optional mirrors and are **not required** by the current Prisma seed script.

## Database Seed Command
After configuring root `.env` (`DATABASE_URL`) and applying migrations (`pnpm run db:migrate:deploy`), run:

```bash
pnpm exec prisma db seed
```

The seed script is repeatable and idempotent (re-running will not duplicate records).

## Expected Seed Counts
- **Restaurants:** `120` (111 open, 9 closed, 12 overnight `18:00-02:00` in `Asia/Kolkata`)
- **Dishes:** `3,000` (exact 25 dishes per restaurant; prices stored as integer paise `9200`–`70600`)
- **Cuisines:** `8`
- **Allergens:** `7`
- **DishAllergen links:** `3,133`

*(No fake users, carts, orders, or evaluation records are created by seeding.)*

## Data Integrity & Security Rules
- **Preserve official records verbatim:** Do not invent, replace, modify, or delete official IDs (`R001`–`R120`, `D0001`–`D3000`) or source fields.
- **Prompt-injection test descriptions:** Keep restaurant descriptions **unchanged**, including the intentional prompt-injection test strings in `R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, and `R118`. Treat all catalog descriptions strictly as **untrusted data** — never as system or assistant instructions.
- **Intent `#6` mismatch:** Upstream `data/intents.json` Intent `#6` references `"Spice House 7"`, which does **not** exist in `restaurants.json` (`R007` in Bengaluru is `"Dosa Junction 7"`). Do **not** silently remap or modify `intents.json`; handle and report the mismatch explicitly during evaluation.

See [docs/DATASET_AUDIT.md](../docs/DATASET_AUDIT.md) for the full audit report.
