-- Add archivedAt to Stage (soft-archive without breaking deal FK)
ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3);

-- Create Settings table (key-value store for app configuration)
CREATE TABLE IF NOT EXISTS "Settings" (
  "id"        TEXT NOT NULL,
  "key"       TEXT NOT NULL,
  "value"     JSONB NOT NULL DEFAULT '{}',
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "Settings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "Settings_key_key" ON "Settings"("key");

-- Create ApiKey table
CREATE TABLE IF NOT EXISTS "ApiKey" (
  "id"          TEXT NOT NULL,
  "name"        TEXT NOT NULL,
  "keyPrefix"   TEXT NOT NULL,
  "keyHash"     TEXT NOT NULL,
  "userId"      TEXT NOT NULL,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastUsedAt"  TIMESTAMP(3),
  "revokedAt"   TIMESTAMP(3),

  CONSTRAINT "ApiKey_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ApiKey_userId_idx" ON "ApiKey"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "ApiKey_keyPrefix_key" ON "ApiKey"("keyPrefix");

ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
