-- Additive migration: server-verified human approval state for OrderConfirmation.
-- Preserves all existing rows and constraints.

ALTER TABLE "order_confirmations"
  ADD COLUMN "approved_at" TIMESTAMP(3),
  ADD COLUMN "high_value_approved_at" TIMESTAMP(3),
  ADD COLUMN "approval_token_hash" TEXT;

CREATE UNIQUE INDEX "order_confirmations_approval_token_hash_key"
  ON "order_confirmations"("approval_token_hash");
