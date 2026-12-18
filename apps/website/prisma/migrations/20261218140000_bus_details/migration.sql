ALTER TABLE "Bus"
  ADD COLUMN "registrationNumber" TEXT,
  ADD COLUMN "images" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "cancellationPolicy" TEXT,
  ADD COLUMN "luggagePolicy" TEXT,
  ADD COLUMN "boardingInstructions" TEXT;

CREATE UNIQUE INDEX "Bus_registrationNumber_key"
  ON "Bus"("registrationNumber");
