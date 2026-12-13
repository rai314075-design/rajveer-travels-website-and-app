ALTER TABLE "Bus" ADD COLUMN "pricePerKm" DECIMAL(10,2), ADD COLUMN "minimumFare" DECIMAL(10,2), ADD COLUMN "roundingRule" TEXT NOT NULL DEFAULT '1', ADD COLUMN "feeConfig" JSONB;
ALTER TABLE "Trip" ADD COLUMN "minPrice" DECIMAL(10,2);
ALTER TABLE "Trip" ADD COLUMN "pricePerKm" DECIMAL(10,2), ADD COLUMN "minimumFare" DECIMAL(10,2), ADD COLUMN "roundingRule" TEXT, ADD COLUMN "feeConfig" JSONB;
ALTER TABLE "Booking" ADD COLUMN "pickupSnapshot" JSONB, ADD COLUMN "dropSnapshot" JSONB, ADD COLUMN "distanceKm" DECIMAL(10,2), ADD COLUMN "farePerSeat" DECIMAL(10,2), ADD COLUMN "feeAmount" DECIMAL(10,2) NOT NULL DEFAULT 0, ADD COLUMN "contactPhone" TEXT, ADD COLUMN "contactEmail" TEXT, ADD COLUMN "ticketToken" TEXT;
CREATE UNIQUE INDEX "Booking_ticketToken_key" ON "Booking"("ticketToken");
CREATE TABLE "RoutePoint" (
  "id" TEXT NOT NULL, "busId" TEXT NOT NULL, "type" TEXT NOT NULL, "name" TEXT NOT NULL, "city" TEXT NOT NULL,
  "address" TEXT, "distanceFromStartKm" DECIMAL(10,2) NOT NULL, "time" TEXT, "phone" TEXT,
  "order" INTEGER NOT NULL DEFAULT 0, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "RoutePoint_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RoutePoint_busId_type_order_idx" ON "RoutePoint"("busId", "type", "order");
CREATE INDEX "RoutePoint_city_idx" ON "RoutePoint"("city");
ALTER TABLE "RoutePoint" ADD CONSTRAINT "RoutePoint_busId_fkey" FOREIGN KEY ("busId") REFERENCES "Bus"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "SpecialFare" (
  "id" TEXT NOT NULL, "busId" TEXT NOT NULL, "pickupPointId" TEXT NOT NULL, "dropPointId" TEXT NOT NULL,
  "price" DECIMAL(10,2) NOT NULL, CONSTRAINT "SpecialFare_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SpecialFare_busId_pickupPointId_dropPointId_key" ON "SpecialFare"("busId", "pickupPointId", "dropPointId");
CREATE INDEX "SpecialFare_busId_idx" ON "SpecialFare"("busId");
ALTER TABLE "SpecialFare" ADD CONSTRAINT "SpecialFare_busId_fkey" FOREIGN KEY ("busId") REFERENCES "Bus"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpecialFare" ADD CONSTRAINT "SpecialFare_pickupPointId_fkey" FOREIGN KEY ("pickupPointId") REFERENCES "RoutePoint"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpecialFare" ADD CONSTRAINT "SpecialFare_dropPointId_fkey" FOREIGN KEY ("dropPointId") REFERENCES "RoutePoint"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Backfill the search display price from the existing per trip fare. Existing bookings and saved amounts remain untouched.
UPDATE "Trip" SET "minPrice" = "fare";
