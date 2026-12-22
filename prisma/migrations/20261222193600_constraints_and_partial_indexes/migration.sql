-- Twiggy Genie — Custom PostgreSQL CHECK Constraints & Partial Unique Indexes
-- These invariants are documented in docs/DATABASE_DESIGN.md and cannot be
-- expressed directly in Prisma schema syntax alone.

-- ============================================================================
-- Partial Unique Indexes
-- ============================================================================

-- At most one default delivery address per user.
CREATE UNIQUE INDEX "addresses_user_id_default_unique"
  ON "addresses" ("user_id")
  WHERE "is_default" = true;

-- At most one active personal cart per user (group carts use group_order_id).
CREATE UNIQUE INDEX "carts_user_id_active_personal_unique"
  ON "carts" ("user_id")
  WHERE "status" = 'ACTIVE' AND "group_order_id" IS NULL;

-- ============================================================================
-- CHECK Constraints
-- ============================================================================

-- User profiles & group participants: spice preference bounds (0..5 when set)
ALTER TABLE "user_profiles"
  ADD CONSTRAINT "user_profiles_max_spice_level_check"
  CHECK ("max_spice_level" IS NULL OR ("max_spice_level" >= 0 AND "max_spice_level" <= 5));

ALTER TABLE "group_participants"
  ADD CONSTRAINT "group_participants_max_spice_level_check"
  CHECK ("max_spice_level" IS NULL OR ("max_spice_level" >= 0 AND "max_spice_level" <= 5));

-- Restaurants: ratings, price band, and 24-hour minute schedule bounds
ALTER TABLE "restaurants"
  ADD CONSTRAINT "restaurants_rating_check"
  CHECK ("rating" >= 0 AND "rating" <= 5);

ALTER TABLE "restaurants"
  ADD CONSTRAINT "restaurants_price_band_check"
  CHECK ("price_band" IN (1, 2, 3));

ALTER TABLE "restaurants"
  ADD CONSTRAINT "restaurants_open_minute_check"
  CHECK ("open_minute" >= 0 AND "open_minute" <= 1439);

ALTER TABLE "restaurants"
  ADD CONSTRAINT "restaurants_close_minute_check"
  CHECK ("close_minute" >= 0 AND "close_minute" <= 1439);

-- Dishes: spice level, positive paise price, positive prep time, rating bounds
ALTER TABLE "dishes"
  ADD CONSTRAINT "dishes_spice_level_check"
  CHECK ("spice_level" >= 0 AND "spice_level" <= 5);

ALTER TABLE "dishes"
  ADD CONSTRAINT "dishes_price_positive_check"
  CHECK ("price" > 0);

ALTER TABLE "dishes"
  ADD CONSTRAINT "dishes_prep_minutes_positive_check"
  CHECK ("prep_minutes" > 0);

ALTER TABLE "dishes"
  ADD CONSTRAINT "dishes_rating_check"
  CHECK ("rating" >= 0 AND "rating" <= 5);

-- Cart & order items: positive quantities and non-negative monetary values
ALTER TABLE "cart_items"
  ADD CONSTRAINT "cart_items_quantity_positive_check"
  CHECK ("quantity" > 0);

ALTER TABLE "order_items"
  ADD CONSTRAINT "order_items_quantity_positive_check"
  CHECK ("quantity" > 0);

-- Orders: server-computed integer paise total invariant
ALTER TABLE "orders"
  ADD CONSTRAINT "orders_subtotal_non_negative_check"
  CHECK ("subtotal" >= 0);

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_delivery_fee_non_negative_check"
  CHECK ("delivery_fee" >= 0);

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_tax_amount_non_negative_check"
  CHECK ("tax_amount" >= 0);

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_total_amount_consistency_check"
  CHECK ("total_amount" = "subtotal" + "delivery_fee" + "tax_amount");
