ALTER TABLE "AuditLog" ADD COLUMN "sessionFingerprint" TEXT;

CREATE UNIQUE INDEX "AuditLog_sessionFingerprint_key" ON "AuditLog"("sessionFingerprint");
