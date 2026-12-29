ALTER TABLE "Trip" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "Bus" ADD COLUMN "deletedAt" TIMESTAMP(3);

CREATE INDEX "Trip_deletedAt_idx" ON "Trip"("deletedAt");
CREATE INDEX "Bus_deletedAt_idx" ON "Bus"("deletedAt");
