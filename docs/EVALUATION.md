# Twiggy Genie — Evaluation Guide

## Mandatory Evaluation Token Endpoint

```http
POST /api/eval/token
Content-Type: application/json

{
  "diet": "VEG",
  "allergens": ["peanut", "dairy"],
  "city": "Mumbai",
  "budget": 500
}
```

Returns a fresh, isolated test user (`eval+<uuid>@eval.twiggygenie.local`), persisted `UserProfile` + `UserAllergenPreference`, and an expiring opaque Bearer token (stored only as SHA-256 hash). Rate-limited (`15 req / 60s`).

## Running the Reproducible 40-Intent Evaluation Runner

Ensure `apps/api` is running against the seeded PostgreSQL database, then run:

```bash
node scripts/eval-runner.mjs
```

Optional environment variables:
- `API_BASE_URL` (default `http://localhost:4000`)
- `MAX_INTENTS` (default `40`)

## Metrics Reported
- `intentsEvaluated` / `intentsPassed` / `taskSuccessRatePct`
- `constraintViolations` (diet, Jain, allergen, budget violations — target: `0`)
- `totalToolCalls` & `averageLatencyMs`
- `estimatedOpenAiCostUsd` (`0` for deterministic API/catalog evaluation; live LLM cost depends on configured `OPENAI_MODEL` when `OPENAI_API_KEY` is provided)
- `securityChecks` (unauthenticated rejection, eval token issuance, invalid allergen rejection, allergen/diet/budget filtering, cross-user cart isolation, DB health, invalid restaurant 404, unapproved order rejection)

## Known Dataset Note
Intent #6 in `data/intents.json` references `"Spice House 7"`, which does not match an official record in `data/restaurants.json`. It is preserved verbatim and never silently remapped.

## Honesty Disclaimer
Passing local deterministic and mock-LLM evaluations does **not** guarantee passing the official external hidden evaluator. Live OpenAI agent evaluation requires setting `OPENAI_API_KEY`.
