ALTER TABLE "Bus"
  DROP COLUMN "pickupLocation",
  DROP COLUMN "dropLocation",
  ADD COLUMN "routeId" TEXT;

CREATE INDEX "Bus_routeId_idx" ON "Bus"("routeId");

ALTER TABLE "Bus"
  ADD CONSTRAINT "Bus_routeId_fkey"
  FOREIGN KEY ("routeId") REFERENCES "Route"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
