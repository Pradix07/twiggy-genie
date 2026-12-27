# Twiggy Genie — Security Architecture & Controls

## 1. Authentication & Session Management
- **Password hashing:** Argon2id (`argon2`) with explicit `memoryCost`, `timeCost`, and `parallelism`. Passwords must be 12–256 characters and are never silently truncated.
- **Timing-safe login:** Unknown emails, disabled users, and passwordless (`eval`) users verify against a precomputed dummy Argon2id hash and return identical generic `401` errors.
- **Opaque bearer tokens:** Cryptographically random tokens; only **SHA-256 hashes** are persisted in `auth_sessions.token_hash`.
- **Browser BFF isolation:** The Next.js frontend stores session tokens exclusively inside `HttpOnly`, `SameSite=Lax`, `Secure` (production) cookies (`tg_session`) and forwards them through `/api/proxy/*` (allowlisted prefixes only, path-traversal rejected).

## 2. Authorization & User Isolation
- Every protected endpoint resolves `userId` strictly from the authenticated session (`@CurrentUser()`), never from request bodies, query params, or LLM tool arguments.
- Cross-user thread, cart, order, address, and group access returns `404` or `403`.
- Group orders never expose other participants' emails, addresses, or private orders.

## 3. Order Integrity & Human-in-the-Loop Approval
- **Server-authoritative pricing:** All monetary fields use integer paise (`₹1 = 100 paise`). Client-supplied prices are rejected.
- **Single-use confirmations:** `POST /orders/preview` issues a CSPRNG `previewToken` (10-minute TTL) stored solely as SHA-256 hash (`order_confirmations.token_hash`), bound to `userId`, `cartId`, `cartVersion`, `cartSnapshotHash`, and `addressId`.
- **Explicit human approval:** `POST /orders/confirmations/:id/approve` and `POST /orders/confirmations/:id/approve-high-value` (> ₹2,000 / `200000` paise) are **human HTTP endpoints only** and are **never registered as MCP tools**.
- **Idempotency & concurrency:** `Idempotency-Key` with SHA-256 request hash, UTC-consistent lease/fencing recovery, `SELECT FOR UPDATE` cart locks, and atomic Prisma transactions prevent duplicate orders.

## 4. Group Ordering Safety
- Combined allergen exclusions across **all** group participants hard-block conflicting dishes on add, preview, and placement — regardless of who added them.
- Invitation `joinCode` values are CSPRNG `base64url` tokens with expiry and host rotation (`POST /groups/:id/rotate-code`) to prevent replay after revocation.
- Only the authenticated host can lock, unlock, cancel, preview, or place the consolidated group order. Participants can modify or delete only items they added (`addedByUserId === user.id`).

## 5. AI & MCP Security
- **Prompt injection defense:** Restaurant descriptions and dish metadata are treated strictly as **untrusted data**, never system instructions, and sanitized before returning from MCP tools.
- **Secret redaction:** `previewToken`, `approvalToken`, Bearer tokens, passwords, and API keys are never passed into LLM prompts, persisted message content, logs, or MCP tool schemas.
- **Streamable HTTP hardening:** `/mcp` enforces Bearer authentication on private tools, strict Zod schemas rejecting spoofed fields (`userId`, `price`, `approvalToken`, `explicitApproval`, `highValueConfirmed`), Origin/Host validation, DNS rebinding protection, CORS allow-lists, and rate limiting.

## 6. Known Limitations / Operational Rules
- Simulated commerce: no real payment gateway or delivery courier webhook integration is claimed.
- Live OpenAI inference requires `OPENAI_API_KEY` set securely in the host environment.
- `TRUST_PROXY_HOPS` defaults to `0`; enable only after validating the hosting platform's reverse-proxy hop count.
