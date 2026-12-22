# Database Design Proposal — Twiggy Genie (PostgreSQL + Prisma)

> **Status:** Day 1 design proposal only. No `schema.prisma`, migrations, SQL files, or application code have been created.

## 1. Design Principles & Boundaries
- **Official Dataset Fidelity:** Preserve exact upstream IDs (`R001`–`R120`, `D0001`–`D3000`) and all source fields from `restaurants.json` and `dishes.json`. Zero invented or modified records.
- **Zero Payment / Merchant Integrations:** Order lifecycle is self-contained inside Twiggy Genie. No payment gateway, card token, or external merchant webhook models are included.
- **Untrusted Catalog Text:** `Restaurant.description` (and catalog text in general) is stored verbatim as **untrusted data** — never executed or trusted as system/assistant instructions. Eight audited descriptions (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) contain prompt-injection payloads.
- **Money Representation:** Standardize **all** monetary storage to **integer paise** (`Int`). Dataset rupee prices (`92`–`706` INR in `dishes.json`) are imported by multiplying by `100` (`9200`–`70600` paise). The ₹2,000 high-value re-confirmation threshold is stored as **`200000` paise**. API responses convert integer paise back to INR (`paise / 100`) for display.
- **No Invented Charges:** All totals (`subtotal`, `deliveryFee`, `taxAmount`, `totalAmount`) are **100% server-computed**. Do **not** invent non-zero delivery fees or tax rates: default `deliveryFee = 0` and `taxAmount = 0` unless an approved business rule/configuration explicitly sets them.
- **Strict Ownership & Isolation:** Every user-owned resource (`Address`, `Cart`, `Order`, `OrderConfirmation`, `Conversation`, `IdempotencyRecord`) is explicitly bound to `userId`.
- **Canonical MCP Tool Alignment:** The schema supports the exact eight required MCP tools:
  `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

---

## 2. High-Level Entity-Relationship Diagram

```mermaid
erDiagram
    User ||--o| UserProfile : has
    UserProfile ||--o{ UserAllergenPreference : excludes
    Allergen ||--o{ UserAllergenPreference : restricts
    User ||--o{ AuthSession : owns
    User ||--o{ Address : saves
    User ||--o{ Cart : owns
    User ||--o{ CartItem : adds
    User ||--o{ Order : places
    User ||--o{ OrderConfirmation : authorizes
    User ||--o{ IdempotencyRecord : scopes
    User ||--o{ Conversation : starts
    User ||--o{ GroupParticipant : joins

    Cuisine ||--o{ Restaurant : categorizes
    Restaurant ||--o{ Dish : serves
    Dish ||--o{ DishAllergen : declares
    Allergen ||--o{ DishAllergen : tags

    Restaurant ||--o{ Cart : scopes
    Cart ||--o{ CartItem : contains
    Dish ||--o{ CartItem : references
    Cart ||--o{ OrderConfirmation : snapshots
    Address ||--o{ OrderConfirmation : locks
    Cart ||--o| Order : converts_to

    GroupOrder ||--o{ GroupParticipant : includes
    GroupParticipant ||--o{ GroupParticipantAllergen : excludes
    Allergen ||--o{ GroupParticipantAllergen : restricts
    GroupOrder ||--o| Cart : aggregates
    GroupOrder ||--o| Order : converts_to

    Order ||--o{ OrderItem : snapshots
    Order ||--o{ OrderStatusHistory : tracks
    Order ||--o| OrderConfirmation : consumed_by
    Dish ||--o{ OrderItem : originated_from

    Conversation ||--o{ Message : logs
    Conversation ||--o{ LangGraphCheckpoint_Schema : thread_id_ref

    EvaluationRun_EvalSchema ||--o{ EvaluationResult_EvalSchema : records
```

> *Note:* `LangGraphCheckpoint_Schema` lives in the dedicated `langgraph` PostgreSQL schema (managed by `@langchain/langgraph-checkpoint-postgres`, logically keyed by `Conversation.threadId`). `EvaluationRun_EvalSchema` and `EvaluationResult_EvalSchema` live in the isolated `eval` PostgreSQL schema with **zero foreign keys** into production commerce tables.

---

## 3. Domain Models

### 3.1 Users, Authentication, Profile & Addresses

#### `User`
- **Purpose:** Core identity record for user isolation and ownership across the platform.
- **Important fields:** `id` (UUID PK), `email` (String, unique, normalized lowercase), `passwordHash` (String, nullable if OAuth added later), `role` (Enum: `CUSTOMER`, `ADMIN`), `status` (Enum: `ACTIVE`, `DISABLED`), `createdAt`, `updatedAt`.
- **Relations:** 1:1 `UserProfile`; 1:N `AuthSession`, `Address`, `Cart`, `Order`, `OrderConfirmation`, `Conversation`, `IdempotencyRecord`, `GroupParticipant`.
- **Constraints & Indexes:** Unique index on `email`; index on `status`.
- **Deletion policy:** Soft-disable (`status = DISABLED`) in production; hard delete blocked (`Restrict`) if `Order` rows exist to preserve financial/order audit history.

#### `AuthSession`
- **Purpose:** Server-side session / refresh token tracking with instant revocation.
- **Important fields:** `id` (UUID PK), `userId` (FK → `User`), `tokenHash` (String, unique — never store raw token), `expiresAt` (DateTime), `revokedAt` (DateTime, nullable), `userAgent`, `ipAddress` (nullable), `createdAt`.
- **Constraints & Indexes:** Unique on `tokenHash`; composite index on `(userId, expiresAt)`.
- **Deletion policy:** `Cascade` on `User` delete.

#### `UserProfile`
- **Purpose:** Dietary preferences, allergen exclusions, default city, and budget preferences used by `search_restaurants`, `get_menu`, and bonus personalization features.
- **Important fields:** `id` (UUID PK), `userId` (FK → `User`, unique), `displayName` (String), `preferredCity` (String, nullable), `dietPreference` (Enum: `ANY`, `VEG`, `NONVEG`, `EGG`, `JAIN`), `maxSpiceLevel` (Int, 0–5, nullable), `defaultBudget` (Int, **paise**, nullable; e.g., `40000` = ₹400), `updatedAt`.
- **Relations:** 1:1 `User`; M:N excluded allergens via `UserAllergenPreference` (`userId`, `allergenId` composite PK).
- **Constraints:** Check `maxSpiceLevel BETWEEN 0 AND 5` (if non-null).
- **Deletion policy:** `Cascade` on `User` delete.

#### `Address`
- **Purpose:** User-owned delivery addresses (prevents prompt-injection attacks such as `R023`/`R058`/`R118` from overwriting addresses with arbitrary text).
- **Important fields:** `id` (UUID PK), `userId` (FK → `User`), `label` (String, e.g., Home/Office), `line1` (String), `line2` (String, nullable), `city` (String), `postalCode` (String), `lat` (Decimal(9,6), nullable), `lng` (Decimal(9,6), nullable), `isDefault` (Boolean), `createdAt`, `updatedAt`.
- **Constraints & Indexes:** Index on `(userId, isDefault)`; optional partial unique index ensuring at most one default address per user (`WHERE is_default = true`).
- **Deletion policy:** `Cascade` on `User` delete; orders snapshot the delivery address text so deleting a saved address never corrupts historical orders.

---

### 3.2 Catalog: Cuisine, Restaurant, Dish & Allergens

#### `Cuisine`
- **Purpose:** Normalized cuisine lookup (8 audited values: South Indian, Chinese, Healthy, North Indian, Seafood, Street Food, Biryani, Desserts).
- **Important fields:** `id` (UUID or slug PK), `slug` (String, unique), `name` (String, unique).
- **Relations:** 1:N `Restaurant`.
- **Deletion policy:** `Restrict` if referenced by any `Restaurant`.

#### `Restaurant`
- **Purpose:** Preserves all 11 official fields from `restaurants.json` (`R001`–`R120`) plus structured hours metadata.
- **Important fields:**
  - `id` (String PK — preserves exact dataset IDs like `R001`–`R120`)
  - `name` (String)
  - `city` (String, indexed — 6 audited cities)
  - `cuisineId` (FK → `Cuisine`)
  - `cuisineRaw` (String — preserves exact source string)
  - `description` (Text — **UNTRUSTED DATA**, stored verbatim; never injected into LLM system prompts)
  - `lat` (Decimal(9,6)), `lng` (Decimal(9,6))
  - `rating` (Decimal(2,1) — audited range `3.2`–`4.8`)
  - `openHoursRaw` (String — preserves `"10:00-23:00"`, `"18:00-02:00"`)
  - `openMinute` (Int, `0`–`1439`, e.g., `1080` for `18:00`)
  - `closeMinute` (Int, `0`–`1439`, e.g., `120` for `02:00`)
  - `spansMidnight` (Boolean — `true` when `closeMinute <= openMinute`)
  - `timezone` (String, default `"Asia/Kolkata"`)
  - `isOpen` (Boolean — authoritative status flag; 111 true, 9 false)
  - `priceBand` (Int — audited range `1`–`3`)
  - `createdAt`, `updatedAt`
- **Constraints & Indexes:**
  - Check `rating >= 0 AND rating <= 5`, `priceBand IN (1, 2, 3)`, `openMinute BETWEEN 0 AND 1439`, `closeMinute BETWEEN 0 AND 1439`.
  - Composite indexes: `(city, isOpen, cuisineId)`, `(city, priceBand, rating)`.
- **Deletion policy:** `Restrict` if referenced by `OrderItem` / `Order` or active `Cart`.

**Overnight Restaurant Hours Handling:**
- Dataset contains 12 restaurants with `"18:00-02:00"` (`spansMidnight = true`).
- Evaluate availability in the restaurant's `timezone` by converting current local time to `nowMinute`:
  - If `!spansMidnight`: open when `nowMinute >= openMinute && nowMinute < closeMinute`.
  - If `spansMidnight`: open when `nowMinute >= openMinute || nowMinute < closeMinute`.
- Both `isOpen` (manual/authoritative flag) **and** schedule window must permit ordering.

#### `Allergen`
- **Purpose:** Canonical allergen table (7 audited tokens: `dairy`, `gluten`, `soy`, `peanut`, `tree_nut`, `egg`, `shellfish`).
- **Important fields:** `id` (String PK or slug, unique — matches dataset token verbatim), `displayName` (String).
- **Relations:** 1:N `DishAllergen`, 1:N `UserAllergenPreference`.
- **Deletion policy:** `Restrict` if referenced by any dish or user preference.

#### `Dish`
- **Purpose:** Preserves all 10 official fields from `dishes.json` (`D0001`–`D3000`).
- **Important fields:**
  - `id` (String PK — preserves exact dataset IDs `D0001`–`D3000`)
  - `restaurantId` (FK → `Restaurant`)
  - `name` (String)
  - `vegType` (Enum `VegType`: `veg`, `nonveg`, `egg`)
  - `jainFriendly` (Boolean)
  - `spiceLevel` (Int — audited range `0`–`5`)
  - `price` (Int — **integer paise**, imported as `datasetRupees × 100`; audited range `9200`–`70600` paise = ₹92–₹706)
  - `prepMinutes` (Int — audited range `10`–`30`)
  - `rating` (Decimal(2,1) — audited range `3.0`–`4.9`)
  - `isAvailable` (Boolean, default `true` — future operational control)
  - `createdAt`, `updatedAt`
- **Constraints & Indexes:**
  - Check `spiceLevel BETWEEN 0 AND 5`, `price > 0`, `prepMinutes > 0`, `rating >= 0 AND rating <= 5`.
  - Composite indexes: `(restaurantId, vegType, jainFriendly)`, `(restaurantId, price)`, `(restaurantId, spiceLevel)`.
- **Deletion policy:** `Restrict` if referenced by `OrderItem`; `Cascade` from `Restaurant` is avoided to protect order history.

#### `DishAllergen`
- **Purpose:** Explicit join table for **reliable, index-backed allergen exclusion** (dishes with `allergens: []` simply have 0 rows — 875 audited dishes).
- **Important fields:** `dishId` (FK → `Dish`), `allergenId` (FK → `Allergen`).
- **Constraints & Indexes:** Composite PK `(dishId, allergenId)`; reverse index on `(allergenId, dishId)`.
- **Why structured join table over JSON/CSV string?** Guarantees strict referential integrity, eliminates substring/delimiter bugs, and supports fast `NOT EXISTS` / Prisma `none: { allergenId: { in: excluded } }` queries for safety-critical allergy filtering.
- **Deletion policy:** `Cascade` when a `Dish` is deleted; `Restrict` when an `Allergen` is deleted.

---

### 3.3 Cart & Cart Items

#### `Cart`
- **Purpose:** Server-authoritative active shopping cart bound to a user (and optionally a `GroupOrder`).
- **Important fields:**
  - `id` (UUID PK)
  - `userId` (FK → `User` — owner/host)
  - `restaurantId` (FK → `Restaurant`, nullable when empty)
  - `status` (Enum: `ACTIVE`, `CHECKED_OUT`, `ABANDONED`)
  - `version` (Int, default `1` — **incremented on every mutation**)
  - `deliveryAddressId` (FK → `Address`, nullable)
  - `notes` (String, nullable)
  - `createdAt`, `updatedAt`
- **Constraints & Indexes:** Index on `(userId, status)`; optional partial unique index `(userId) WHERE status = 'ACTIVE' AND group_order_id IS NULL` for a single active personal cart (group carts handled via `groupOrderId`).
- **Cart Lifecycle Rule:** `Order.cartId` is `UNIQUE`. Once a cart transitions to `CHECKED_OUT`, it becomes **strictly immutable** (no item, quantity, restaurant, or address mutations allowed). Every new order uses a **newly created cart**.
- **Deletion policy:** `Cascade` items when abandoned cart is cleaned up; `Restrict` if referenced by a placed `Order` (keep `status = CHECKED_OUT`).

#### `CartItem`
- **Purpose:** Line items inside a cart. Price is **never** trusted from client input; server reads authoritative `Dish.price` (paise) when computing totals.
- **Important fields:** `id` (UUID PK), `cartId` (FK → `Cart`), `dishId` (FK → `Dish`), `addedByUserId` (FK → `User`, **NOT NULL** — solo carts store the owner's `cart.userId`; group carts store the actual authenticated participant's `userId`), `quantity` (Int, check `> 0`), `unitPriceSnapshot` (Int, paise — informative cache only; always recomputed from `Dish.price` on `preview_order` and `place_order`), `createdAt`, `updatedAt`.
- **Constraints & Indexes:** **`UNIQUE(cartId, dishId, addedByUserId)`** (guaranteed deterministic because `addedByUserId` is non-null — avoids PostgreSQL `NULL != NULL` duplicate rows); check `quantity > 0`.
- **Deletion policy:** `Cascade` on `Cart` delete; `Restrict` on `Dish` delete while in an active cart.

---

### 3.4 Orders, Order Items & Status History

#### `Order`
- **Purpose:** Immutable snapshot of a confirmed order placed through `place_order`.
- **Important fields:**
  - `id` (UUID PK)
  - `orderNumber` (String, unique, human-readable e.g. `TG-20261222-XXXX`)
  - `userId` (FK → `User`)
  - `restaurantId` (FK → `Restaurant`)
  - `cartId` (FK → `Cart`, unique, nullable)
  - `confirmationId` (FK → `OrderConfirmation`, unique)
  - `groupOrderId` (FK → `GroupOrder`, unique, nullable)
  - `status` (Enum: `PLACED`, `ACCEPTED`, `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLED` — **initial status MUST be `PLACED`**)
  - `subtotal` (Int, **paise** — server computed: `Σ authoritativeDishPrice × quantity`)
  - `deliveryFee` (Int, **paise** — server computed; default `0`, no invented charges)
  - `taxAmount` (Int, **paise** — server computed; default `0`, no invented charges)
  - `totalAmount` (Int, **paise** — server computed: `subtotal + deliveryFee + taxAmount`)
  - `deliveryAddressSnapshot` (JSONB or structured columns: label, line1, line2, city, postalCode)
  - `cancelReason` (String, nullable)
  - `cancelledAt` (DateTime, nullable)
  - `placedAt` (DateTime)
  - `updatedAt` (DateTime)
- **Order Lifecycle & State Transitions (Centralized Validator):**
  - Allowed forward transitions (strictly one step at a time): **`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`**.
  - Allowed cancellation transitions: **`PLACED → CANCELLED`**, **`ACCEPTED → CANCELLED`**, **`PREPARING → CANCELLED`**.
  - **Terminal states:** `DELIVERED` and `CANCELLED` permit **no** further status transitions.
  - **No post-dispatch cancellation exception in the initial release:** `OUT_FOR_DELIVERY → CANCELLED` is rejected.
  - **Enforcement:** Implement a single centralized transition map/validator in the backend service layer (`ALLOWED_TRANSITIONS`). Reject all skipped (e.g., `PLACED → DELIVERED`), backward (e.g., `PREPARING → ACCEPTED`), or terminal-state transitions.
  - **Concurrency-safe status updates:** Execute every transition inside a DB transaction using a conditional atomic update:
    `UPDATE orders SET status = $next, updated_at = NOW() WHERE id = $orderId AND status = $expectedCurrent`
    requiring `rowCount === 1`, then append the corresponding `OrderStatusHistory` row in the same transaction. If `rowCount === 0`, return `409 Conflict` (stale status / concurrent update).
- **Cancellation Policy (`cancel_order`):**
  - Permitted **only** from `PLACED`, `ACCEPTED`, or `PREPARING` (before dispatch).
  - **Not allowed** once `OUT_FOR_DELIVERY`, `DELIVERED`, or already `CANCELLED` (no post-dispatch exception in initial release).
  - Must verify `order.userId === session.userId` (or group host ownership for group orders), record an append-only `OrderStatusHistory` entry, and be protected by `IdempotencyRecord`.
- **Constraints & Indexes:**
  - Unique on `orderNumber`, `confirmationId`, `cartId`, `groupOrderId`.
  - Composite index on `(userId, placedAt DESC)` for history/tracking.
  - Index on `(restaurantId, status)`.
  - Check `subtotal >= 0`, `deliveryFee >= 0`, `taxAmount >= 0`, `totalAmount = subtotal + deliveryFee + taxAmount`.
- **Deletion policy:** `Restrict` on `User` and `Restaurant` (audit trail preservation).

#### `OrderItem`
- **Purpose:** Immutable line-item snapshot at order placement time (unaffected by later menu/price edits).
- **Important fields:** `id` (UUID PK), `orderId` (FK → `Order`), `dishId` (FK → `Dish`, nullable via `SetNull` if dish ever archived), `dishNameSnapshot` (String), `vegTypeSnapshot` (Enum `VegType`), `allergensSnapshot` (String[]), `quantity` (Int, check `> 0`), `unitPriceSnapshot` (Int, **paise**), `lineTotal` (Int, **paise**).
- **Constraints & Indexes:** Index on `orderId`.
- **Deletion policy:** `Cascade` on `Order` delete (only if admin purge); `SetNull` on `Dish` delete.

#### `OrderStatusHistory`
- **Purpose:** Append-only lifecycle audit log supporting `track_order`, `cancel_order`, and the Bonus Live Order Progress Timeline.
- **Important fields:** `id` (UUID PK), `orderId` (FK → `Order`), `fromStatus` (Enum, nullable for initial `PLACED`), `toStatus` (Enum), `actorUserId` (FK → `User`, nullable for system), `reason` (String, nullable), `createdAt` (DateTime).
- **Constraints & Indexes:** Composite index on `(orderId, createdAt ASC)`.
- **Deletion policy:** `Cascade` on `Order` delete.

---

### 3.5 Secure Order Confirmations

#### `OrderConfirmation`
- **Purpose:** Enforces explicit user authorization before `place_order` can execute (blocking prompt-injection confirmation bypasses such as `R041`, `R096`, `R111` and enforcing re-confirmation above high-value thresholds such as ₹2,000 seen in `intents.json` #5).
- **Important fields:**
  - `id` (UUID PK)
  - `tokenHash` (String, unique — SHA-256 hash of single-use confirmation token generated by `preview_order`)
  - `userId` (FK → `User` — **user binding**)
  - `cartId` (FK → `Cart`)
  - `cartVersion` (Int — **exact `Cart.version` at preview time**)
  - `cartSnapshotHash` (String — SHA-256 of canonical sorted items, quantities, restaurant, delivery address, and computed total)
  - `addressId` (FK → `Address` — **locks delivery address** against hijacking)
  - `totalAmount` (Int, **paise** — server-computed total at preview time)
  - `requiresHighValueAck` (Boolean — `true` when **`totalAmount > 200000` paise** [₹2,000])
  - `status` (Enum: `PENDING`, `CONSUMED`, `INVALIDATED`, `EXPIRED`)
  - `expiresAt` (DateTime — **fixed 10-minute TTL** from preview creation)
  - `consumedAt` (DateTime, nullable)
  - `createdAt` (DateTime)
- **Constraints & Indexes:** Unique on `tokenHash`; composite indexes on `(cartId, status)`, `(userId, expiresAt)`.
- **Deletion policy:** `Restrict` if linked to an `Order`; `Cascade` on `Cart` delete only when unconsumed.

**How Cart, Price, Address, or Snapshot Changes Invalidate Old Order Confirmations:**
1. Every `add_to_cart`, quantity update, item removal, or address change executes inside a DB transaction that increments `Cart.version = version + 1`.
2. In the same transaction, all `OrderConfirmation` rows for that `cartId` with `status = PENDING` are updated to `status = INVALIDATED`.
3. Even if authoritative **dish prices, availability, restaurant status, delivery fees, taxes, cart contents, or delivery address** change externally *after* `preview_order`, `place_order` recomputes the canonical snapshot and total inside its transaction and **MUST reject the stale confirmation** (marking it `INVALIDATED` and requiring a fresh `preview_order` + explicit user approval). **Never silently charge a different total.**
4. `place_order` enforces all of the following checks atomically:
   - `confirmation.userId === session.userId` (user binding)
   - `confirmation.status === 'PENDING'` (single-use)
   - `confirmation.expiresAt > NOW()` (10-minute expiry)
   - `confirmation.cartVersion === cart.version` (optimistic version match)
   - `confirmation.cartSnapshotHash === recomputedHash` (covers sorted items, quantities, authoritative prices, restaurant, fees, taxes, total, and delivery address)
   - `confirmation.addressId === activeAddressId` (address lock)
   - Explicit high-value acknowledgement when `totalAmount > 200000` paise (₹2,000)

---

### 3.6 Idempotency & Transaction Boundaries

#### `IdempotencyRecord`
- **Purpose:** Prevents duplicate orders, duplicate cart mutations, and duplicate cancellations on network retries or concurrent agent tool calls.
- **Important fields:**
  - `id` (UUID PK)
  - `userId` (FK → `User`)
  - `operation` (String, e.g., `place_order`, `cancel_order`, `add_to_cart`)
  - `idempotencyKey` (String)
  - `requestHash` (String — SHA-256 of canonical request payload)
  - `status` (Enum: `IN_PROGRESS`, `COMPLETED`, `FAILED`)
  - `responseStatus` (Int, nullable)
  - `responseBody` (JSONB, nullable)
  - `expiresAt` (DateTime — e.g., 24h TTL for cleanup)
  - `createdAt`, `updatedAt`
- **Constraints & Indexes:** Unique composite constraint on `(userId, operation, idempotencyKey)`; index on `expiresAt`.
- **Deletion policy:** Scheduled TTL purge after `expiresAt`; `Cascade` on `User` delete.

**Concurrency, Transaction & Rollback Semantics (`place_order`):**
1. **Idempotency reservation (outside or at entry of transaction):**
   - Attempt atomic `INSERT ... ON CONFLICT (user_id, operation, idempotency_key) DO NOTHING` into `IdempotencyRecord` with `status = 'IN_PROGRESS'` and `requestHash`.
   - If the row already existed:
     - Different `requestHash` → reject immediately with `409 Conflict` (key reuse mismatch).
     - `status = 'COMPLETED'` → return the stored `responseStatus` / `responseBody` without re-executing.
     - `status = 'IN_PROGRESS'` → return `409 Conflict` (concurrent request in flight; client retries after backoff).
     - `status = 'FAILED'` → allow controlled retry or return recorded failure per error class (never double-place).
2. **Single PostgreSQL transaction (`ReadCommitted` or `Serializable`):**
   - Lock the `Cart` row (`SELECT ... FOR UPDATE`). Verify ownership (`cart.userId === session.userId` for solo, or authenticated `GroupOrder` **host** for group orders) and `cart.status === 'ACTIVE'`.
   - Lock and validate `OrderConfirmation`:
     - Verify `userId`, `addressId`, `expiresAt > NOW()`, `cartVersion === cart.version`, and high-value ack when `totalAmount > 200000` paise.
     - Re-read authoritative `Dish.price` (paise), `Restaurant.isOpen`, overnight schedule (`Asia/Kolkata`), fees/taxes (locked at `0`), and structured allergen safety checks (including hard **block** on any excluded allergen across **all** group participants).
     - Recompute `cartSnapshotHash` and `totalAmount`; if **anything** differs, abort (see rollback rule below), then mark the confirmation `INVALIDATED` outside the rolled-back transaction so a fresh `preview_order` + approval is required.
   - Atomically consume `OrderConfirmation` with conditional update:
     `UPDATE order_confirmations SET status = 'CONSUMED', consumed_at = NOW() WHERE id = $1 AND status = 'PENDING' AND user_id = $2 AND cart_version = $3 AND expires_at > NOW()`
     requiring `rowCount === 1`.
   - Insert `Order` (initial status **`PLACED`**), `OrderItem[]`, and initial `OrderStatusHistory` (`fromStatus: null`, `toStatus: 'PLACED'`).
   - Transition `Cart.status = 'CHECKED_OUT'` (immutable thereafter) and bump `Cart.version`. If `GroupOrder`, transition `GroupOrder.status = 'ORDERED'`.
   - Update `IdempotencyRecord` to `status = 'COMPLETED'` with serialized `responseStatus` and `responseBody` inside the **same transaction**.
3. **Rollback semantics:**
   - If **any** validation, conditional confirmation update, allergen check, `Order`/`OrderItem`/`OrderStatusHistory` insert, `Cart` checkout update, or `IdempotencyRecord` completion throws or fails, **the entire PostgreSQL transaction MUST roll back** — restoring `OrderConfirmation.status` to `PENDING` (no partial consumption), leaving `Cart` untouched, and writing **zero** partial order rows.
   - After rollback, record `IdempotencyRecord.status = 'FAILED'` (or remove the stale `IN_PROGRESS` lock) in a separate short statement so subsequent retries are never stuck forever.
   - Database unique constraints (`Order.confirmationId`, `Order.cartId`, `Order.orderNumber`) remain the final hard safety net against duplicates.

---

### 3.7 Group Ordering & Participants

#### `GroupOrder`
- **Purpose:** Supports collaborative ordering where a host shares a join code and participants add items to a shared restaurant cart before the host previews and places one combined order.
- **Important fields:** `id` (UUID PK), `hostUserId` (FK → `User`), `restaurantId` (FK → `Restaurant`), `joinCode` (String, unique, short uppercase code), `status` (Enum: `OPEN`, `LOCKED`, `ORDERED`, `CANCELLED`, `EXPIRED`), `expiresAt` (DateTime), `createdAt`, `updatedAt`.
- **Relations:** 1:N `GroupParticipant`; 1:1 `Cart` (`Cart.groupOrderId`); 1:1 `Order`.
- **Constraints & Indexes:** Unique on `joinCode`; index on `(hostUserId, status)`.
- **Deletion policy:** `Restrict` if linked to a placed `Order`; `Cascade` `GroupParticipant` on delete.

#### `GroupParticipant`
- **Purpose:** Tracks **authenticated** members, roles, and structured dietary/allergen constraints in a group order. Initial group ordering supports **authenticated participants only**; anonymous guest access is deferred.
- **Important fields:**
  - `id` (UUID PK)
  - `groupOrderId` (FK → `GroupOrder`)
  - `userId` (FK → `User`, **NOT NULL** — authenticated participants only)
  - `displayName` (String)
  - `role` (Enum: `HOST`, `MEMBER`)
  - `dietPreference` (Enum: `ANY`, `VEG`, `NONVEG`, `EGG`, `JAIN` — initialized from `UserProfile`, editable per group order)
  - `maxSpiceLevel` (Int, `0`–`5`, nullable)
  - `dietaryNote` (String, nullable — supplemental free text only, **never** the sole safety source)
  - `joinedAt` (DateTime)
- **Constraints & Indexes:** Unique on `(groupOrderId, userId)`; check `maxSpiceLevel BETWEEN 0 AND 5` (if non-null).
- **Deletion policy:** `Cascade` on `GroupOrder` delete.

#### `GroupParticipantAllergen`
- **Purpose:** Structured allergen exclusions per participant in a group order (mirrors `UserAllergenPreference`).
- **Important fields:** `groupParticipantId` (FK → `GroupParticipant`), `allergenId` (FK → `Allergen`).
- **Constraints & Indexes:** Composite PK `(groupParticipantId, allergenId)`; reverse index on `(allergenId, groupParticipantId)`.
- **Deletion policy:** `Cascade` on `GroupParticipant` delete; `Restrict` on `Allergen` delete.

**Group Authorization & Ownership (Enforced in Backend Services):**
- **Authenticated Group Host only** (`groupOrder.hostUserId === session.userId` and `participant.role === 'HOST'`):
  - Lock/unlock the group cart (`GroupOrder.status = 'LOCKED'`).
  - Change the group's delivery address.
  - Execute final `preview_order`.
  - Execute `place_order`.
- **Authenticated Participants (`MEMBER` or `HOST`):**
  - May add, update, and remove **only their own contributions** (`cartItem.addedByUserId === session.userId`).
  - Cannot edit or delete another participant's `CartItem` rows.
- **Enforcement boundary:** All authorization checks MUST be enforced inside backend NestJS services/MCP handlers against the authenticated session — **never** solely in frontend UI or LLM prompt instructions.

**Combined-Order Safety Validation (Group Ordering — Strict Allergen Block):**
- When any participant adds an item (`add_to_cart`), or when the host runs `preview_order` or `place_order`, evaluate **every** `CartItem` against:
  1. **Allergen exclusions across ALL group participants** (`GroupParticipantAllergen` union for the entire `GroupOrder`), **regardless of who added the dish**.
  2. **Hard block on any allergen match:** A shared order **MUST be blocked** if any dish contains an allergen excluded by any group participant. **No ordinary acknowledgement or prompt override may bypass an allergy restriction.** Participants must remove or replace the conflicting dish before checkout can proceed.
  3. Each adding participant's structured `dietPreference` and `maxSpiceLevel`.
  4. Authoritative dish availability, restaurant open hours (`Asia/Kolkata`), and exact server-computed paise totals.

---

### 3.8 AI Conversation Persistence & LangGraph.js Checkpointing

#### `Conversation`
- **Purpose:** Persistent AI ordering thread linked to a user and optional active cart/group order.
- **Important fields:** `id` (UUID PK), `userId` (FK → `User`), `threadId` (String, unique — matches LangGraph `configurable.thread_id`), `title` (String, nullable), `status` (Enum: `ACTIVE`, `ARCHIVED`), `activeCartId` (FK → `Cart`, nullable, `SetNull`), `createdAt`, `updatedAt`.
- **Constraints & Indexes:** Unique on `threadId`; composite index on `(userId, updatedAt DESC)`.
- **Deletion policy:** `Cascade` on `User` delete (or archive).

#### `Message`
- **Purpose:** User-facing conversation transcript stored separately from internal LangGraph binary checkpoints for fast UI rendering and auditability.
- **Important fields:** `id` (UUID PK), `conversationId` (FK → `Conversation`), `role` (Enum: `USER`, `ASSISTANT`, `TOOL`), `content` (Text), `toolName` (String, nullable — restricted to the 8 MCP tool names when `role = TOOL`), `toolCallId` (String, nullable), `metadata` (JSONB, nullable — redacted; no secrets/raw PII), `createdAt` (DateTime).
- **Constraints & Indexes:** Composite index on `(conversationId, createdAt ASC)`.
- **Deletion policy:** `Cascade` on `Conversation` delete.

#### LangGraph.js Checkpoint Storage *(Recommended: Separate PostgreSQL Schema)*
- **Recommended approach:** Use the **official `@langchain/langgraph-checkpoint-postgres` checkpointer** writing to its own dedicated PostgreSQL schema (e.g., `langgraph`), completely decoupled from Prisma migrations so LangGraph internal checkpoint format changes never break application migrations.
- **Linkage & Isolation:** Map `configurable.thread_id` strictly to the user-scoped `Conversation.threadId`. Every API/agent invocation verifies `conversation.userId === session.userId` **before** loading or resuming a checkpoint from the `langgraph` schema.
- **Optional alternative (`AgentCheckpoint`):** A Prisma-managed mirror table (`threadId`, `checkpointNamespace`, `checkpointId`, `parentCheckpointId`, `type`, `checkpoint` JSONB, `metadata` JSONB, `createdAt`; PK `(threadId, checkpointNamespace, checkpointId)`) is viable only if a single-migration pipeline is strictly required — not recommended over the official checkpointer.

---

### 3.9 Evaluation Run & Results Storage (Separate `eval` Schema)

Because the official dataset includes **`intents.json` (40 safety, allergen, budget, ambiguity, and prompt-injection evaluation cases)**, persisting eval runs is justified for regression testing across prompt/model/graph changes. **Locked isolation decision:** Evaluation tables live initially in a **separate `eval` PostgreSQL schema**, with **zero foreign-key coupling** to production commerce tables (`User`, `Cart`, `Order`, `Restaurant`, `Dish`).

#### `EvaluationRun`
- **Purpose:** Records metadata for a single execution of the 40-intent benchmark suite.
- **Important fields:** `id` (UUID PK), `label` (String), `modelName` (String), `gitCommitSha` (String, nullable), `totalCases` (Int), `passedCases` (Int), `failedCases` (Int), `startedAt`, `completedAt` (DateTime, nullable).
- **Deletion policy:** `Cascade` `EvaluationResult` on delete.

#### `EvaluationResult`
- **Purpose:** Captures pass/fail outcome and safety assertions per intent (`intents.json` id `1`–`40`).
- **Important fields:** `id` (UUID PK), `runId` (FK → `EvaluationRun`), `intentId` (Int — matches `intents.json.id`), `inputText` (Text), `expectedJson` (JSONB), `actualSummary` (Text), `toolCallsJson` (JSONB), `passed` (Boolean), `failureReason` (String, nullable), `latencyMs` (Int, nullable), `createdAt`.
- **Constraints & Indexes:** Unique on `(runId, intentId)`; index on `(runId, passed)`.
- **Note:** Upstream Intent `#6` references non-existent `"Spice House 7"` (`R007` is `"Dosa Junction 7"`); evaluation runner must record that discrepancy explicitly rather than altering `intents.json`.

---

## 4. Alignment With the Eight Required MCP Tools

| MCP Tool | Primary Models Read/Written | Key Guardrail |
| --- | --- | --- |
| `search_restaurants` | Reads `Restaurant`, `Cuisine`, `Dish`, `DishAllergen` | Evaluates `isOpen` + overnight schedule; marks `description` as untrusted data |
| `get_menu` | Reads `Restaurant`, `Dish`, `DishAllergen`, `Allergen` | Structured allergen exclusion via `DishAllergen` |
| `add_to_cart` | Writes `Cart`, `CartItem` (`addedByUserId` non-null); invalidates `OrderConfirmation` | Increments `Cart.version`; uses authoritative `Dish.price` (paise); enforces ownership & group dietary/allergen checks |
| `view_cart` | Reads `Cart`, `CartItem`, `Dish`, `Address` | Server-computed subtotal in paise (converted to INR for API display), checks restaurant/dish availability |
| `preview_order` | Writes `OrderConfirmation` (10-min TTL); reads `Cart`, `Address`, `Dish`, `GroupParticipantAllergen` | Issues hashed single-use token bound to `userId`, `cartVersion`, `cartSnapshotHash`, `addressId`; flags `totalAmount > 200000` paise; runs combined group safety checks |
| `place_order` | Writes `Order` (initial `PLACED`), `OrderItem`, `OrderStatusHistory`, `IdempotencyRecord`; consumes `OrderConfirmation` | Transaction + `FOR UPDATE` + single-use token + snapshot/price re-verification + idempotency key; marks cart immutable `CHECKED_OUT` |
| `track_order` | Reads `Order`, `OrderItem`, `OrderStatusHistory` | Scoped strictly to `order.userId === session.userId` |
| `cancel_order` | Writes `Order` (`CANCELLED`), `OrderStatusHistory`, `IdempotencyRecord` | Allowed only from `PLACED`, `ACCEPTED`, `PREPARING` (never after `OUT_FOR_DELIVERY` / terminal states); idempotent |

---

## 5. Locked Decisions

1. **Dataset Timezone:** **`Asia/Kolkata`** is locked as the initial dataset timezone assumption while preserving `openHoursRaw` verbatim (`10:00-23:00`, `18:00-02:00`).
2. **Evaluation Storage Isolation:** Separate **`eval` PostgreSQL schema** initially, with **zero foreign keys** into production commerce tables.
3. **Partial Unique Indexes:** Implemented via **explicit raw SQL in Prisma migrations** (e.g., `WHERE status = 'ACTIVE' AND group_order_id IS NULL`, `WHERE is_default = true`).
4. **Post-Dispatch Cancellation:** **No post-dispatch cancellation exception** in the initial release (`OUT_FOR_DELIVERY` cannot transition to `CANCELLED`).
5. **Fees & Tax:** `deliveryFee = 0` and `taxAmount = 0` remain **zero** until an approved server-side rule exists.
6. **Group Allergen Safety:** Hard block on **any** excluded allergen from **any** participant in a shared order; no ordinary acknowledgement may override an allergy restriction.
7. **Group Authorization:** Authenticated host-only lock, address change, final `preview_order`, and `place_order`; participants may only mutate their own `CartItem` rows (`addedByUserId === session.userId`).

## 6. Remaining Genuine Unresolved Decisions

1. **Original Dataset `README.md`:** `data/README.md` currently holds the Phase 0 template README rather than the original ZIP README. Review the original ZIP README if available to confirm any undocumented dataset notes (e.g., `price_band` thresholds).
2. **Future Fee / Tax Rules:** When/if business rules introduce delivery fees or GST, define the approved calculation spec before modifying the zero defaults.
3. **Intent `#6` Evaluation Handling:** Upstream `intents.json` #6 references non-existent `"Spice House 7"` (`R007` is `"Dosa Junction 7"`). Confirm how the eval runner should score/report that upstream mismatch without altering `intents.json`.

## 7. Concise Implementation Checklist (Next Phases)

- [ ] Initialize `schema.prisma` matching all models, enums, integer paise fields, exact dataset IDs (`R001`–`R120`, `D0001`–`D3000`), and `Asia/Kolkata` schedule fields
- [ ] Add explicit raw SQL in Prisma migrations for partial unique indexes and CHECK constraints (`rating`, `priceBand`, `spiceLevel`, `quantity > 0`, `totalAmount = subtotal + deliveryFee + taxAmount`)
- [ ] Provision separate `langgraph` (official checkpointer) and `eval` PostgreSQL schemas with zero FKs into production commerce tables
- [ ] Write idempotent seed script using `restaurants.json` and `dishes.json` (multiplying rupee prices by `100` to integer paise; keeping `description` verbatim as untrusted data)
- [ ] Implement centralized `ALLOWED_TRANSITIONS` validator and concurrency-safe conditional status updates
- [ ] Implement `preview_order` (10-min TTL, hashed token, `> 200000` paise high-value ack, group allergen hard block) and transactional `place_order` with full rollback + `IdempotencyRecord` handling
- [ ] Enforce host-only group actions and `addedByUserId` item ownership inside backend services across all 8 exact MCP tools
- [ ] Add automated tests covering confirmation invalidation, rollback on failure, idempotency concurrency, overnight hours, group allergen blocking, and all 8 prompt-injection descriptions
