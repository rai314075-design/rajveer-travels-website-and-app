CREATE TYPE "TripJourneyStatus" AS ENUM (
  'UPCOMING',
  'BOARDING',
  'STARTED',
  'ON_TIME',
  'DELAYED',
  'ARRIVING',
  'COMPLETED'
);

CREATE TYPE "TripStatusSource" AS ENUM ('ADMIN', 'QR_SCAN', 'MIGRATION');

ALTER TABLE "Bus"
  ADD COLUMN "hasWifi" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "hasChargingPoints" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Route"
  ADD COLUMN "pickupAddress" TEXT,
  ADD COLUMN "pickupMapsUrl" TEXT,
  ADD COLUMN "dropAddress" TEXT,
  ADD COLUMN "dropMapsUrl" TEXT;

CREATE TABLE "OperatorInformation" (
  "id" TEXT NOT NULL,
  "busId" TEXT NOT NULL,
  "supportPhone" TEXT,
  "emergencyPhone" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OperatorInformation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OperatorInformation_busId_key"
  ON "OperatorInformation"("busId");

ALTER TABLE "OperatorInformation"
  ADD CONSTRAINT "OperatorInformation_busId_fkey"
  FOREIGN KEY ("busId") REFERENCES "Bus"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "TripJourneyState" (
  "id" TEXT NOT NULL,
  "tripId" TEXT NOT NULL,
  "status" "TripJourneyStatus" NOT NULL DEFAULT 'UPCOMING',
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TripJourneyState_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TripJourneyState_tripId_key"
  ON "TripJourneyState"("tripId");

ALTER TABLE "TripJourneyState"
  ADD CONSTRAINT "TripJourneyState_tripId_fkey"
  FOREIGN KEY ("tripId") REFERENCES "Trip"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "TripStatusHistory" (
  "id" TEXT NOT NULL,
  "tripId" TEXT NOT NULL,
  "previousStatus" "TripJourneyStatus",
  "status" "TripJourneyStatus" NOT NULL,
  "source" "TripStatusSource" NOT NULL,
  "actorId" TEXT,
  "note" TEXT,
  "idempotencyKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TripStatusHistory_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TripStatusHistory_idempotencyKey_key"
  ON "TripStatusHistory"("idempotencyKey");
CREATE INDEX "TripStatusHistory_tripId_createdAt_idx"
  ON "TripStatusHistory"("tripId", "createdAt");
CREATE INDEX "TripStatusHistory_status_createdAt_idx"
  ON "TripStatusHistory"("status", "createdAt");

ALTER TABLE "TripStatusHistory"
  ADD CONSTRAINT "TripStatusHistory_tripId_fkey"
  FOREIGN KEY ("tripId") REFERENCES "Trip"("id")
  ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "TripStatusHistory_actorId_fkey"
  FOREIGN KEY ("actorId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

WITH "InitialJourneyStates" AS (
  SELECT
    trip."id" AS "tripId",
    CASE
      WHEN EXISTS (
        SELECT 1 FROM "Booking" booking
        WHERE booking."tripId" = trip."id" AND booking."status" = 'COMPLETED'
      ) THEN 'COMPLETED'::"TripJourneyStatus"
      WHEN EXISTS (
        SELECT 1 FROM "Booking" booking
        WHERE booking."tripId" = trip."id" AND booking."status" = 'BOARDED'
      ) THEN 'BOARDING'::"TripJourneyStatus"
      ELSE 'UPCOMING'::"TripJourneyStatus"
    END AS "status",
    NULL::TIMESTAMP(3) AS "startedAt",
    (
      SELECT MAX(booking."completedAt")
      FROM "Booking" booking
      WHERE booking."tripId" = trip."id" AND booking."status" = 'COMPLETED'
    ) AS "completedAt"
  FROM "Trip" trip
)
INSERT INTO "TripJourneyState" ("id", "tripId", "status", "startedAt", "completedAt", "updatedAt")
SELECT
  md5('phase1-state:' || "tripId"),
  "tripId",
  "status",
  "startedAt",
  "completedAt",
  CURRENT_TIMESTAMP
FROM "InitialJourneyStates";

INSERT INTO "TripStatusHistory"
  ("id", "tripId", "previousStatus", "status", "source", "note", "createdAt")
SELECT
  md5('phase1-history:' || "tripId"),
  "tripId",
  NULL,
  "status",
  'MIGRATION',
  CASE
    WHEN "status" = 'UPCOMING' THEN 'Initial journey state'
    ELSE 'Initial journey state inferred from existing booking records'
  END,
  CASE
    WHEN state."status" = 'COMPLETED' THEN COALESCE(state."completedAt", CURRENT_TIMESTAMP)
    WHEN state."status" = 'BOARDING' THEN COALESCE((
      SELECT MIN(booking."boardedAt")
      FROM "Booking" booking
      WHERE booking."tripId" = state."tripId" AND booking."status" IN ('BOARDED', 'COMPLETED')
    ), CURRENT_TIMESTAMP)
    ELSE trip."createdAt"
  END
FROM "TripJourneyState" state
JOIN "Trip" trip ON trip."id" = state."tripId";
