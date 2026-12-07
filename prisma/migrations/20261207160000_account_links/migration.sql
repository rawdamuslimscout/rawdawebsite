-- =====================================================================
-- Scouting registry, increment 3: one-time links to set a password.
--
-- ADDITIVE: one new table ("AccountLink") and one enum. No existing table or
-- row is changed.
--
-- An administrator issues a link for an account (an invitation when it has
-- no password yet, a reset otherwise); the person opens it and chooses a
-- password (docs/platform/04-authorization.md §7). Only the SHA-256 of the
-- token is stored. The rules below hold even if the application has a bug:
--   - valid at most 24 hours, usable once, never re-opened;
--   - at most one live (unused, not cancelled) link per account;
--   - a link can't be used after it expired or was cancelled;
--   - rows are never deleted (they are the history of who issued what).
--
-- Rollback (rehearsed): DROP TABLE "AccountLink"; DROP TYPE
-- "AccountLinkPurpose"; DROP FUNCTION rf_account_link_guard(); then delete
-- this migration's row from _prisma_migrations. Links issued meanwhile are
-- lost (they are short-lived); passwords already set stay set.
-- =====================================================================

-- CreateEnum
CREATE TYPE "AccountLinkPurpose" AS ENUM ('INVITE', 'RESET');

-- CreateTable
CREATE TABLE "AccountLink" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "purpose" "AccountLinkPurpose" NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "revokedById" TEXT,

    CONSTRAINT "AccountLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccountLink_tokenHash_key" ON "AccountLink"("tokenHash");

-- CreateIndex
CREATE INDEX "AccountLink_userId_idx" ON "AccountLink"("userId");

-- AddForeignKey
ALTER TABLE "AccountLink" ADD CONSTRAINT "AccountLink_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------- shape ----------
ALTER TABLE "AccountLink"
  ADD CONSTRAINT "AccountLink_token_hash_format" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "AccountLink_lifetime" CHECK ("expiresAt" > "createdAt" AND "expiresAt" <= "createdAt" + interval '24 hours'),
  ADD CONSTRAINT "AccountLink_used_or_revoked" CHECK ("usedAt" IS NULL OR "revokedAt" IS NULL),
  ADD CONSTRAINT "AccountLink_revoked_by" CHECK (("revokedAt" IS NULL) = ("revokedById" IS NULL));

-- At most one live link per account: issuing a new one cancels the previous
-- one in the same transaction.
CREATE UNIQUE INDEX "AccountLink_one_live_per_user" ON "AccountLink" ("userId")
  WHERE "usedAt" IS NULL AND "revokedAt" IS NULL;

-- ---------- history and single use ----------
CREATE FUNCTION rf_account_link_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."usedAt" IS NOT NULL OR NEW."revokedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_LINK_INSERTED_CLOSED' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW."userId" <> OLD."userId" OR NEW.purpose <> OLD.purpose
     OR NEW."tokenHash" <> OLD."tokenHash" OR NEW."expiresAt" <> OLD."expiresAt"
     OR NEW."createdById" <> OLD."createdById" OR NEW."createdAt" <> OLD."createdAt" THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF (OLD."usedAt" IS NOT NULL OR OLD."revokedAt" IS NOT NULL)
     AND (NEW."usedAt" IS DISTINCT FROM OLD."usedAt" OR NEW."revokedAt" IS DISTINCT FROM OLD."revokedAt"
          OR NEW."revokedById" IS DISTINCT FROM OLD."revokedById") THEN
    RAISE EXCEPTION 'RF_HISTORY_REOPEN_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF OLD."usedAt" IS NULL AND NEW."usedAt" IS NOT NULL AND OLD."expiresAt" <= statement_timestamp() THEN
    RAISE EXCEPTION 'RF_LINK_EXPIRED' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_account_link_guard BEFORE INSERT OR UPDATE OR DELETE ON "AccountLink"
  FOR EACH ROW EXECUTE FUNCTION rf_account_link_guard();

ALTER FUNCTION rf_account_link_guard() SET search_path = public, pg_temp;

-- ---------- no direct access through Supabase's API ----------
ALTER TABLE public."AccountLink" ENABLE ROW LEVEL SECURITY;
