CREATE TABLE "WebSession" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "deviceInfo" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WebSession_tokenHash_key" ON "WebSession"("tokenHash");
CREATE INDEX "WebSession_userId_revokedAt_expiresAt_idx" ON "WebSession"("userId", "revokedAt", "expiresAt");
CREATE INDEX "WebSession_expiresAt_idx" ON "WebSession"("expiresAt");
ALTER TABLE "WebSession" ADD CONSTRAINT "WebSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE FUNCTION revoke_web_sessions_after_auth_change() RETURNS trigger AS $$
BEGIN
    IF OLD."password" IS DISTINCT FROM NEW."password"
       OR OLD."role" IS DISTINCT FROM NEW."role"
       OR OLD."isActive" IS DISTINCT FROM NEW."isActive"
       OR OLD."bannedUntil" IS DISTINCT FROM NEW."bannedUntil" THEN
        UPDATE "WebSession"
        SET "revokedAt" = CURRENT_TIMESTAMP
        WHERE "userId" = NEW."id" AND "revokedAt" IS NULL;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "User_revoke_web_sessions_after_auth_change"
AFTER UPDATE OF "password", "role", "isActive", "bannedUntil" ON "User"
FOR EACH ROW EXECUTE FUNCTION revoke_web_sessions_after_auth_change();
