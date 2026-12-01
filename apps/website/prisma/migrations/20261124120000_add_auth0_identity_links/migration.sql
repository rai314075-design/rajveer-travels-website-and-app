CREATE TABLE "Auth0Identity" (
  "id" TEXT NOT NULL,
  "auth0Id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Auth0Identity_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Auth0Identity_auth0Id_key" ON "Auth0Identity"("auth0Id");
CREATE INDEX "Auth0Identity_userId_idx" ON "Auth0Identity"("userId");

ALTER TABLE "Auth0Identity"
  ADD CONSTRAINT "Auth0Identity_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
