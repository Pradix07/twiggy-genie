# Twiggy Genie — API Reference

Base URL (local): `http://localhost:4000`

## Health
- `GET /health` — Application status + PostgreSQL connectivity (`200` / `503`).

## Authentication & Sessions
- `POST /auth/register` — Create user, profile, and session (`409` duplicate email).
- `POST /auth/login` — Authenticate and issue expiring bearer token.
- `POST /auth/logout` — Revoke current session (Bearer auth).
- `POST /auth/logout-all` — Revoke all user sessions (Bearer auth).
- `GET /auth/me` — Return authenticated user and profile.
- `GET /auth/sessions` — List active sessions.
- `DELETE /auth/sessions/:id` — Revoke a specific session.

## Profile & Addresses
- `GET /users/me/profile` / `PATCH /users/me/profile` — Manage name, city, `dietPreference`, `maxSpiceLevel`, `defaultBudgetPaise`, `excludedAllergens`.
- `GET /addresses` / `POST /addresses` / `PATCH /addresses/:id` / `PATCH /addresses/:id/default` / `DELETE /addresses/:id`.

## Catalog & Availability (Public, Optional Auth for ETA by `addressId`)
- `GET /restaurants` — Search & filter (`q`, `city`, `cuisine`, `vegType`, `priceBand`, `minRating`, `openOnly`, `excludeAllergens`, `sortBy`, `sortOrder`, `page`, `limit`). Open-only schedule filtering in `Asia/Kolkata` (including overnight hours) happens before pagination.
- `GET /restaurants/cuisines` — Canonical cuisine list with counts.
- `GET /restaurants/allergens` — Canonical allergen list (`dairy`, `gluten`, `soy`, `peanut`, `tree_nut`, `egg`, `shellfish`).
- `GET /restaurants/:id` — Restaurant detail + live schedule availability + ETA breakdown.
- `GET /restaurants/:id/menu` — Dish search & filtering (`q`, `vegType`, `jainFriendly`, `maxSpiceLevel`, `availableOnly`, `excludeAllergens`, `sortBy`, `sortOrder`, `page`, `limit`).

## Smart Food Suggestions (Optional Auth)
- `GET /suggestions` — Deterministic filtering (open hours, diet, allergens, spice, budget in INR/paise) + meal-period/history/optional-live-weather ranking with explicit `reasons[]`.

## Personal Cart (Bearer Auth)
- `GET /cart` — Active personal cart (`id: null, version: 0` when empty).
- `POST /cart/items` — Add dish (validates open restaurant, single restaurant per cart, price snapshot).
- `PATCH /cart/items/:id` — Update quantity.
- `DELETE /cart/items/:id` — Remove item.
- `DELETE /cart` — Clear cart.

## Orders & Human Approvals (Bearer Auth)
- `POST /orders/preview` — Authoritative preview, safety checks, 10-min `OrderConfirmation` + `previewToken`.
- `POST /orders/confirmations/:id/approve` — **Human HTTP only** explicit approval.
- `POST /orders/confirmations/:id/approve-high-value` — **Human HTTP only** second approval when total > ₹2,000 (`200000` paise).
- `POST /orders` — Place order (`Idempotency-Key` header required).
- `GET /orders` — Paginated order history (`limit <= 50`).
- `GET /orders/:id` — Order detail + lifecycle status history.
- `POST /orders/:id/cancel` — Cancel order before dispatch.

## Group Ordering (Bearer Auth)
- `POST /groups` — Host creates group + linked shared cart + CSPRNG `joinCode`.
- `GET /groups` — List groups where user is host/member.
- `POST /groups/join` — Join `OPEN`, non-expired group with `joinCode`.
- `GET /groups/:id` — Group detail, combined safety union, shared cart (no member emails/addresses leaked).
- `POST /groups/:id/rotate-code` — Host revokes & rotates `joinCode`.
- `POST /groups/:id/lock` / `POST /groups/:id/unlock` — Host lock controls.
- `POST /groups/:id/cancel` — Host cancels group order.
- `POST /groups/:id/items` / `PATCH /groups/:id/items/:itemId` / `DELETE /groups/:id/items/:itemId` — Participant items (allergen conflicts hard-blocked across all members; edits restricted to `addedByUserId === user.id`).
- `POST /groups/:id/preview` — Host consolidated preview (requires `LOCKED`).
- `POST /groups/:id/orders` — Host atomic group checkout (`Idempotency-Key` + human approval + high-value guard).

## LangGraph AI Agent (Bearer Auth)
- `POST /agent/threads` / `GET /agent/threads` / `GET /agent/threads/:threadId/messages` / `POST /agent/threads/:threadId/messages` / `POST /agent/threads/:threadId/resume`.

## Evaluation Endpoint (Rate-Limited)
- `POST /api/eval/token` — Creates an isolated fresh evaluator user with `{ diet, allergens, city, budget | budgetPaise, maxSpiceLevel, displayName }` and returns `{ accessToken, tokenType: 'Bearer', expiresAt, user }`.

## MCP Server (`http://localhost:4100/mcp`)
Streamable HTTP transport registering **exact 8 tools**:
`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
