ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'SUPER_ADMIN';

ALTER TABLE "Bus" ADD COLUMN "ownerId" TEXT;
ALTER TABLE "Route" ADD COLUMN "ownerId" TEXT;
ALTER TABLE "Vehicle" ADD COLUMN "ownerId" TEXT;

-- A locked, passwordless owner allows clean installs to migrate before the
-- environment-backed seed creates the first real SUPER_ADMIN.
INSERT INTO "User" ("id", "name", "email", "role", "isActive")
VALUES ('system-owner-bootstrap', 'Ownership migration account', 'ownership-migration@invalid.local', 'USER', false)
ON CONFLICT ("id") DO NOTHING;

-- Preserve existing operations under the earliest admin. The seed script can
-- move these legacy rows to SUPER_ADMIN_EMAIL after it promotes that account.
WITH "InitialOwner" AS (
  SELECT "id" FROM "User" WHERE "role" = 'ADMIN' ORDER BY "createdAt", "id" LIMIT 1
)
UPDATE "Bus" SET "ownerId" = COALESCE((SELECT "id" FROM "InitialOwner"), 'system-owner-bootstrap');
WITH "InitialOwner" AS (
  SELECT "id" FROM "User" WHERE "role" = 'ADMIN' ORDER BY "createdAt", "id" LIMIT 1
)
UPDATE "Route" SET "ownerId" = COALESCE((SELECT "id" FROM "InitialOwner"), 'system-owner-bootstrap');
WITH "InitialOwner" AS (
  SELECT "id" FROM "User" WHERE "role" = 'ADMIN' ORDER BY "createdAt", "id" LIMIT 1
)
UPDATE "Vehicle" SET "ownerId" = COALESCE((SELECT "id" FROM "InitialOwner"), 'system-owner-bootstrap');

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Bus" WHERE "ownerId" IS NULL)
    OR EXISTS (SELECT 1 FROM "Route" WHERE "ownerId" IS NULL)
    OR EXISTS (SELECT 1 FROM "Vehicle" WHERE "ownerId" IS NULL) THEN
    RAISE EXCEPTION 'Create at least one admin account before applying ownership migration';
  END IF;
END $$;

CREATE TABLE "BusConductor" (
  "busId" TEXT NOT NULL,
  "conductorId" TEXT NOT NULL,
  "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BusConductor_pkey" PRIMARY KEY ("busId", "conductorId")
);

INSERT INTO "BusConductor" ("busId", "conductorId")
SELECT "assignedBusId", "id" FROM "User" WHERE "assignedBusId" IS NOT NULL
ON CONFLICT DO NOTHING;
INSERT INTO "BusConductor" ("busId", "conductorId")
SELECT trip."busId", users."id"
FROM "User" users JOIN "Trip" trip ON trip."id" = users."assignedTripId"
WHERE users."assignedTripId" IS NOT NULL
ON CONFLICT DO NOTHING;

ALTER TABLE "User" DROP COLUMN "assignedBusId", DROP COLUMN "assignedTripId";
ALTER TABLE "Bus" ALTER COLUMN "ownerId" SET NOT NULL;
ALTER TABLE "Route" ALTER COLUMN "ownerId" SET NOT NULL;
ALTER TABLE "Vehicle" ALTER COLUMN "ownerId" SET NOT NULL;

CREATE INDEX "Bus_ownerId_idx" ON "Bus"("ownerId");
CREATE INDEX "Route_ownerId_idx" ON "Route"("ownerId");
CREATE INDEX "Vehicle_ownerId_idx" ON "Vehicle"("ownerId");
CREATE INDEX "BusConductor_conductorId_idx" ON "BusConductor"("conductorId");

ALTER TABLE "Bus"
  ADD CONSTRAINT "Bus_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Route"
  ADD CONSTRAINT "Route_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Vehicle"
  ADD CONSTRAINT "Vehicle_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BusConductor"
  ADD CONSTRAINT "BusConductor_busId_fkey" FOREIGN KEY ("busId") REFERENCES "Bus"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "BusConductor_conductorId_fkey" FOREIGN KEY ("conductorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "AuditLog" (
  "id" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "before" JSONB,
  "after" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AuditLog_actorId_createdAt_idx" ON "AuditLog"("actorId", "createdAt");
CREATE INDEX "AuditLog_action_createdAt_idx" ON "AuditLog"("action", "createdAt");
CREATE INDEX "AuditLog_targetId_createdAt_idx" ON "AuditLog"("targetId", "createdAt");
