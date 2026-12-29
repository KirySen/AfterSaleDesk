-- Reserve product stock when a storefront order is placed and track release/expiry.
ALTER TABLE "Order"
  ADD COLUMN "stockReservedAt" TIMESTAMP(3),
  ADD COLUMN "stockReleasedAt" TIMESTAMP(3),
  ADD COLUMN "stockReservationExpiresAt" TIMESTAMP(3);

CREATE INDEX "Order_status_stockReservationExpiresAt_idx"
  ON "Order"("status", "stockReservationExpiresAt");
