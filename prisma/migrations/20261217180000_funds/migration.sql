-- =====================================================================
-- Increment 12c1: the treasury's cash books, أمانة الصندوق
-- (docs/platform/12-offices.md §5, §7, §21; decisions D115 questions 13–17, D121).
-- The troop, each unit and each group keep a fund: its cash book in US
-- dollars and in Lebanese pounds, a balance for each, never converted, with
-- the invoices in the private bucket. The troop's treasurer audits the units'
-- and the groups' funds, and what they audited is locked.
-- ADDITIVE for the schema: 3 enums; 2 tables ("FundEntry", "FundAudit"),
-- empty; a column "fundEntryId" on "RegisterFile" and "RegisterUpload", empty,
-- with their owner and file CHECKs rewritten to allow it (every existing row
-- still meets them); 2 new trigger functions; the two file guards replaced by
-- versions that also guard an entry's invoices. Nothing that exists changes.
-- Data, written to the audit log: the new permissions "funds.read" (the fund
-- of one's own level), "funds.oversee" (those of the levels below too),
-- "funds.manage" (keeping one's own level's book) and "funds.audit" (the troop
-- treasurer's audit) for the roles that have them, and those roles'
-- descriptions where they still read as shipped.
-- What the database holds to, whatever the code does:
--   - the serial is given here, one after the other, under a lock per fund;
--     only a fund's first entry may name its own (a paper book goes on), and
--     correct it while it is the only one;
--   - an amount is more than zero, in whole pounds; an entry's fund, direction,
--     amount and currency never change; once cancelled nothing does; nothing
--     is deleted; no entry is dated after today (Beirut);
--   - one live opening balance per fund and currency, and only money in;
--   - the activity an entry names is of the same branch of the troop;
--   - an audit is never changed, comes after the fund's previous one and not
--     after today, and its balances are the database's own; the entries dated
--     up to it, and their invoices, no longer change, and none is added there;
--   - an archived group's fund takes no new entry.
-- Rollback (rehearsed), in one transaction, refused once a fund has an entry
-- or an audit: delete the four permissions, restore the descriptions, put back
-- 12b2's file guards and CHECKs, drop the column, the two tables, the
-- functions and the enums. Roll forward instead once the funds are in use.
-- =====================================================================

-- ---------- tables ----------
CREATE TYPE "FundDirection" AS ENUM ('IN', 'OUT');
CREATE TYPE "FundCurrency" AS ENUM ('USD', 'LBP');
CREATE TYPE "FundEntryKind" AS ENUM ('OPENING', 'DUES', 'ACTIVITY_FEE', 'DONATION', 'PURCHASE', 'TRANSPORT', 'FOOD', 'TRANSFER', 'OTHER');

ALTER TABLE "RegisterFile" ADD COLUMN "fundEntryId" TEXT;
ALTER TABLE "RegisterUpload" ADD COLUMN "fundEntryId" TEXT;

CREATE TABLE "FundEntry" (
    "id" TEXT NOT NULL,
    "level" "PositionLevel" NOT NULL,
    "unitId" TEXT,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "groupId" TEXT,
    "serial" INTEGER NOT NULL DEFAULT 0,
    "date" DATE NOT NULL,
    "direction" "FundDirection" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" "FundCurrency" NOT NULL,
    "kind" "FundEntryKind" NOT NULL,
    "description" TEXT NOT NULL,
    "activityId" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FundEntry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FundAudit" (
    "id" TEXT NOT NULL,
    "level" "PositionLevel" NOT NULL,
    "unitId" TEXT,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "groupId" TEXT,
    "throughDate" DATE NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "balanceUsd" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "balanceLbp" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "entries" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FundAudit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FundEntry_level_date_idx" ON "FundEntry"("level", "date");
CREATE INDEX "FundEntry_unitId_date_idx" ON "FundEntry"("unitId", "date");
CREATE INDEX "FundEntry_groupId_date_idx" ON "FundEntry"("groupId", "date");
CREATE INDEX "FundEntry_activityId_idx" ON "FundEntry"("activityId");
CREATE INDEX "FundAudit_unitId_throughDate_idx" ON "FundAudit"("unitId", "throughDate");
CREATE INDEX "FundAudit_groupId_throughDate_idx" ON "FundAudit"("groupId", "throughDate");
CREATE INDEX "RegisterFile_fundEntryId_idx" ON "RegisterFile"("fundEntryId");
CREATE INDEX "RegisterUpload_fundEntryId_idx" ON "RegisterUpload"("fundEntryId");

ALTER TABLE "RegisterFile" ADD CONSTRAINT "RegisterFile_fundEntryId_fkey" FOREIGN KEY ("fundEntryId") REFERENCES "FundEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RegisterUpload" ADD CONSTRAINT "RegisterUpload_fundEntryId_fkey" FOREIGN KEY ("fundEntryId") REFERENCES "FundEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FundEntry" ADD CONSTRAINT "FundEntry_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "FundEntry" ADD CONSTRAINT "FundEntry_groupId_unitId_fkey" FOREIGN KEY ("groupId", "unitId") REFERENCES "ScoutGroup"("id", "unitId") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "FundEntry" ADD CONSTRAINT "FundEntry_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "ScoutingActivity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FundAudit" ADD CONSTRAINT "FundAudit_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "FundAudit" ADD CONSTRAINT "FundAudit_groupId_unitId_fkey" FOREIGN KEY ("groupId", "unitId") REFERENCES "ScoutGroup"("id", "unitId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ---------- one cash book per fund ----------
-- A fund is its level: the troop's (''), a unit's (its id) or a group's (its id).
CREATE UNIQUE INDEX "FundEntry_serial_unique"
  ON "FundEntry" (COALESCE("groupId", "unitId", ''), "serial");
-- The balance carried over from the paper book: once per fund and currency, while it stands.
CREATE UNIQUE INDEX "FundEntry_opening_once"
  ON "FundEntry" (COALESCE("groupId", "unitId", ''), "currency") WHERE "kind" = 'OPENING' AND "cancelledAt" IS NULL;

ALTER TABLE "FundEntry"
  ADD CONSTRAINT "FundEntry_unit_kind" CHECK ("unitKind" = 'unit'),
  ADD CONSTRAINT "FundEntry_place_shape" CHECK (
       ("level" = 'TROOP' AND "unitId" IS NULL     AND "groupId" IS NULL)
    OR ("level" = 'UNIT'  AND "unitId" IS NOT NULL AND "groupId" IS NULL)
    OR ("level" = 'GROUP' AND "unitId" IS NOT NULL AND "groupId" IS NOT NULL)),
  ADD CONSTRAINT "FundEntry_serial" CHECK ("serial" > 0),
  -- More than zero; the pound has no piastres in use.
  ADD CONSTRAINT "FundEntry_amount" CHECK ("amount" > 0 AND ("currency" = 'USD' OR "amount" = trunc("amount"))),
  ADD CONSTRAINT "FundEntry_opening" CHECK ("kind" <> 'OPENING' OR "direction" = 'IN'),
  ADD CONSTRAINT "FundEntry_required" CHECK (btrim("description") <> ''),
  ADD CONSTRAINT "FundEntry_lengths" CHECK (
    char_length("description") <= 300 AND char_length("notes") <= 2000 AND char_length("cancelReason") <= 500),
  ADD CONSTRAINT "FundEntry_cancelled" CHECK (
       ("cancelledAt" IS NULL     AND "cancelledById" IS NULL AND "cancelReason" = '')
    OR ("cancelledAt" IS NOT NULL AND "cancelledById" IS NOT NULL AND btrim("cancelReason") <> ''));

ALTER TABLE "FundAudit"
  ADD CONSTRAINT "FundAudit_unit_kind" CHECK ("unitKind" = 'unit'),
  -- The troop's treasurer audits the units' and the groups' funds; the troop's own is not audited here.
  ADD CONSTRAINT "FundAudit_place_shape" CHECK (
       ("level" = 'UNIT'  AND "unitId" IS NOT NULL AND "groupId" IS NULL)
    OR ("level" = 'GROUP' AND "unitId" IS NOT NULL AND "groupId" IS NOT NULL)),
  ADD CONSTRAINT "FundAudit_lengths" CHECK (char_length("note") <= 1000),
  ADD CONSTRAINT "FundAudit_entries" CHECK ("entries" >= 0);

CREATE FUNCTION rf_fund_entry_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  fund text;
  audited date;
  act RECORD;
  other RECORD;
  now_utc timestamp(3) := clock_timestamp() AT TIME ZONE 'UTC';
  renumbered boolean := false;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_FUND_ENTRY_INSERTED_CANCELLED' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM "ScoutGroup" WHERE id = NEW."groupId" AND NOT "isActive") THEN
      RAISE EXCEPTION 'RF_FUND_GROUP_ARCHIVED' USING ERRCODE = '23514';
    END IF;
    NEW."createdAt" := now_utc;
  ELSE
    IF OLD."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_FUND_ENTRY_CANCELLED' USING ERRCODE = '23514';
    END IF;
    IF (NEW."id", NEW."level", NEW."unitId", NEW."groupId", NEW."createdById", NEW."createdAt")
       IS DISTINCT FROM
       (OLD."id", OLD."level", OLD."unitId", OLD."groupId", OLD."createdById", OLD."createdAt") THEN
      RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
    END IF;
    -- Money recorded is corrected by cancelling the entry and recording it again, both kept.
    IF (NEW."direction", NEW."amount", NEW."currency") IS DISTINCT FROM (OLD."direction", OLD."amount", OLD."currency") THEN
      RAISE EXCEPTION 'RF_FUND_AMOUNT_FIXED' USING ERRCODE = '23514';
    END IF;
    renumbered := NEW."serial" <> OLD."serial";
    IF NEW."cancelledAt" IS NOT NULL THEN
      NEW."cancelledAt" := now_utc;
    END IF;
  END IF;

  IF NEW."date" > (now() AT TIME ZONE 'Asia/Beirut')::date THEN
    RAISE EXCEPTION 'RF_FUND_FUTURE' USING ERRCODE = '23514';
  END IF;

  -- One fund at a time: an audit being recorded waits for this entry, or this entry for it.
  fund := COALESCE(NEW."groupId", NEW."unitId", '');
  PERFORM pg_advisory_xact_lock(hashtextextended('rf_funds:' || fund, 0));
  SELECT max("throughDate") INTO audited FROM "FundAudit" WHERE COALESCE("groupId", "unitId", '') = fund;
  IF audited IS NOT NULL AND (NEW."date" <= audited OR (TG_OP = 'UPDATE' AND OLD."date" <= audited)) THEN
    RAISE EXCEPTION 'RF_FUND_AUDITED' USING ERRCODE = '23514';
  END IF;

  -- Its activity: of the same branch of the troop (the troop's, the unit's, or the group's own).
  IF NEW."activityId" IS NOT NULL AND (TG_OP = 'INSERT' OR NEW."activityId" IS DISTINCT FROM OLD."activityId") THEN
    SELECT "level"::text AS level, "unitId", "groupId" INTO act FROM "ScoutingActivity" WHERE "id" = NEW."activityId";
    IF FOUND AND NOT (
         act.level = 'TROOP' OR NEW."level" = 'TROOP'
      OR (act."unitId" = NEW."unitId" AND (act.level = 'UNIT' OR NEW."level" = 'UNIT' OR act."groupId" = NEW."groupId"))) THEN
      RAISE EXCEPTION 'RF_FUND_ACTIVITY' USING ERRCODE = '23514';
    END IF;
  END IF;

  -- The serial, last: nothing but an entry that is being saved takes one.
  IF TG_OP = 'INSERT' OR renumbered THEN
    SELECT count(*) AS entries, max("serial") AS serial INTO other
      FROM "FundEntry"
     WHERE COALESCE("groupId", "unitId", '') = fund AND "id" <> NEW."id";
    IF TG_OP = 'UPDATE' THEN
      IF other.entries > 0 THEN
        RAISE EXCEPTION 'RF_FUND_NUMBER_FIXED' USING ERRCODE = '23514';
      END IF;
    ELSIF other.entries = 0 THEN
      -- The fund's first entry: 1, or where the paper book stopped.
      NEW."serial" := CASE WHEN NEW."serial" = 0 THEN 1 ELSE NEW."serial" END;
    ELSE
      NEW."serial" := other.serial + 1;
    END IF;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_fund_entry_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_fund_entry_guard BEFORE INSERT OR UPDATE OR DELETE ON "FundEntry"
  FOR EACH ROW EXECUTE FUNCTION rf_fund_entry_guard();

CREATE FUNCTION rf_fund_audit_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  fund text;
  previous date;
  totals RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'RF_FUND_AUDIT_FIXED' USING ERRCODE = '23514';
  END IF;
  IF NEW."throughDate" > (now() AT TIME ZONE 'Asia/Beirut')::date THEN
    RAISE EXCEPTION 'RF_FUND_FUTURE' USING ERRCODE = '23514';
  END IF;
  fund := COALESCE(NEW."groupId", NEW."unitId", '');
  PERFORM pg_advisory_xact_lock(hashtextextended('rf_funds:' || fund, 0));
  SELECT max("throughDate") INTO previous FROM "FundAudit" WHERE COALESCE("groupId", "unitId", '') = fund;
  IF previous IS NOT NULL AND NEW."throughDate" <= previous THEN
    RAISE EXCEPTION 'RF_FUND_AUDIT_ORDER' USING ERRCODE = '23514';
  END IF;
  -- What the fund held that day, as the database counts it: whatever the request said.
  SELECT COALESCE(sum(CASE WHEN "direction" = 'IN' THEN "amount" ELSE -"amount" END) FILTER (WHERE "currency" = 'USD'), 0) AS usd,
         COALESCE(sum(CASE WHEN "direction" = 'IN' THEN "amount" ELSE -"amount" END) FILTER (WHERE "currency" = 'LBP'), 0) AS lbp,
         count(*) AS entries
    INTO totals
    FROM "FundEntry"
   WHERE COALESCE("groupId", "unitId", '') = fund AND "cancelledAt" IS NULL AND "date" <= NEW."throughDate";
  NEW."balanceUsd" := totals.usd;
  NEW."balanceLbp" := totals.lbp;
  NEW."entries" := totals.entries;
  NEW."createdAt" := clock_timestamp() AT TIME ZONE 'UTC';
  RETURN NEW;
END $$;
ALTER FUNCTION rf_fund_audit_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_fund_audit_guard BEFORE INSERT OR UPDATE OR DELETE ON "FundAudit"
  FOR EACH ROW EXECUTE FUNCTION rf_fund_audit_guard();

-- ---------- the files: a letter's, a meeting's, or an entry's invoices ----------
CREATE UNIQUE INDEX "RegisterFile_once_in_fund_entry"
  ON "RegisterFile" ("fundEntryId", "sha256") WHERE "withdrawnAt" IS NULL;
ALTER TABLE "RegisterFile"
  DROP CONSTRAINT "RegisterFile_owner",
  DROP CONSTRAINT "RegisterFile_file",
  ADD CONSTRAINT "RegisterFile_owner" CHECK (num_nonnulls("letterId", "meetingId", "fundEntryId") = 1),
  ADD CONSTRAINT "RegisterFile_file" CHECK (
    "storageKey" LIKE CASE WHEN "letterId" IS NOT NULL THEN 'letters/%' WHEN "fundEntryId" IS NOT NULL THEN 'funds/%' ELSE 'meetings/%' END
    AND btrim("originalName") <> '' AND char_length("originalName") <= 255
    AND "mimeType" IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
    AND "sizeBytes" BETWEEN 1 AND 10485760 AND "sha256" ~ '^[0-9a-f]{64}$');
ALTER TABLE "RegisterUpload"
  DROP CONSTRAINT "RegisterUpload_owner",
  ADD CONSTRAINT "RegisterUpload_owner" CHECK (num_nonnulls("letterId", "meetingId", "fundEntryId") = 1);

-- As in 12b2, and an entry's invoices follow the entry. Replacing a function drops its settings: set again below.
CREATE OR REPLACE FUNCTION rf_register_file_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  l RECORD;
  m RECORD;
  e RECORD;
  now_utc timestamp(3) := clock_timestamp() AT TIME ZONE 'UTC';
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  -- Locked: a letter being cancelled, or received by another level, at the same moment waits, or is seen.
  SELECT "cancelledAt", "toLevel" INTO l FROM "Letter" WHERE "id" = NEW."letterId" FOR NO KEY UPDATE;
  -- A cancelled letter takes no file, but a file put there by mistake may still be withdrawn.
  IF FOUND AND l."cancelledAt" IS NOT NULL AND TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'RF_LETTER_CANCELLED' USING ERRCODE = '23514';
  END IF;
  IF FOUND AND l."cancelledAt" IS NULL AND l."toLevel" IS NOT NULL
     AND EXISTS (SELECT 1 FROM "Letter" WHERE "sourceId" = NEW."letterId" AND "cancelledAt" IS NULL) THEN
    RAISE EXCEPTION 'RF_LETTER_RECEIVED' USING ERRCODE = '23514';
  END IF;
  SELECT "state", "cancelledAt", "approvedAt" INTO m FROM "Meeting" WHERE "id" = NEW."meetingId" FOR NO KEY UPDATE;
  IF FOUND THEN
    IF TG_OP = 'INSERT' AND m."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_MEETING_CANCELLED' USING ERRCODE = '23514';
    ELSIF m."state" = 'PLANNED' THEN
      RAISE EXCEPTION 'RF_MEETING_NOT_HELD' USING ERRCODE = '23514';
    ELSIF m."state" = 'CLOSED' THEN
      RAISE EXCEPTION 'RF_MEETING_CLOSED' USING ERRCODE = '23514';
    ELSIF TG_OP = 'UPDATE' AND m."state" = 'APPROVED' AND OLD."uploadedAt" <= m."approvedAt" THEN
      -- The signed copy is added after the approval; what was approved stays.
      RAISE EXCEPTION 'RF_MEETING_APPROVED' USING ERRCODE = '23514';
    END IF;
  END IF;
  -- An entry's invoice: locked with the entry, then with its fund, as the entries are.
  SELECT "cancelledAt", "date", COALESCE("groupId", "unitId", '') AS fund INTO e FROM "FundEntry" WHERE "id" = NEW."fundEntryId" FOR NO KEY UPDATE;
  IF FOUND THEN
    IF TG_OP = 'INSERT' AND e."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_FUND_ENTRY_CANCELLED' USING ERRCODE = '23514';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('rf_funds:' || e.fund, 0));
    IF EXISTS (SELECT 1 FROM "FundAudit" WHERE COALESCE("groupId", "unitId", '') = e.fund AND "throughDate" >= e."date") THEN
      RAISE EXCEPTION 'RF_FUND_AUDITED' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."withdrawnAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_REGISTER_FILE_FIXED' USING ERRCODE = '23514';
    END IF;
    IF (SELECT count(*) FROM "RegisterFile"
         WHERE ("letterId" = NEW."letterId" OR "meetingId" = NEW."meetingId" OR "fundEntryId" = NEW."fundEntryId") AND "withdrawnAt" IS NULL) >= 10 THEN
      RAISE EXCEPTION 'RF_REGISTER_FILES_FULL' USING ERRCODE = '23514';
    END IF;
    NEW."uploadedAt" := now_utc;
    RETURN NEW;
  END IF;
  -- Withdrawing it, once, is the only change.
  IF OLD."withdrawnAt" IS NOT NULL OR NEW."withdrawnAt" IS NULL
     OR (NEW."id", NEW."letterId", NEW."meetingId", NEW."fundEntryId", NEW."storageKey", NEW."originalName", NEW."mimeType", NEW."sizeBytes", NEW."sha256", NEW."uploadedById", NEW."uploadedAt")
        IS DISTINCT FROM
        (OLD."id", OLD."letterId", OLD."meetingId", OLD."fundEntryId", OLD."storageKey", OLD."originalName", OLD."mimeType", OLD."sizeBytes", OLD."sha256", OLD."uploadedById", OLD."uploadedAt") THEN
    RAISE EXCEPTION 'RF_REGISTER_FILE_FIXED' USING ERRCODE = '23514';
  END IF;
  NEW."withdrawnAt" := now_utc;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_register_file_guard() SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION rf_register_upload_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  f RECORD;
  now_utc timestamp(3) := clock_timestamp() AT TIME ZONE 'UTC';
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."fileId" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_UPLOAD_USED' USING ERRCODE = '23514';
    END IF;
    NEW."createdAt" := now_utc;
    NEW."expiresAt" := now_utc + interval '30 minutes';
    RETURN NEW;
  END IF;
  IF (NEW."id", NEW."letterId", NEW."meetingId", NEW."fundEntryId", NEW."incomingKey", NEW."originalName", NEW."mimeType", NEW."sizeBytes", NEW."createdById", NEW."createdAt", NEW."expiresAt")
     IS DISTINCT FROM
     (OLD."id", OLD."letterId", OLD."meetingId", OLD."fundEntryId", OLD."incomingKey", OLD."originalName", OLD."mimeType", OLD."sizeBytes", OLD."createdById", OLD."createdAt", OLD."expiresAt") THEN
    RAISE EXCEPTION 'RF_UPLOAD_FIXED' USING ERRCODE = '23514';
  END IF;
  IF NEW."fileId" IS DISTINCT FROM OLD."fileId" THEN
    IF OLD."fileId" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_UPLOAD_USED' USING ERRCODE = '23514';
    END IF;
    IF now_utc > OLD."expiresAt" THEN
      RAISE EXCEPTION 'RF_UPLOAD_EXPIRED' USING ERRCODE = '23514';
    END IF;
    SELECT * INTO f FROM "RegisterFile" WHERE "id" = NEW."fileId";
    IF FOUND AND (f."letterId", f."meetingId", f."fundEntryId", f."originalName", f."mimeType", f."sizeBytes", f."uploadedById")
                 IS DISTINCT FROM (NEW."letterId", NEW."meetingId", NEW."fundEntryId", NEW."originalName", NEW."mimeType", NEW."sizeBytes", NEW."createdById") THEN
      RAISE EXCEPTION 'RF_UPLOAD_MISMATCH' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_register_upload_guard() SET search_path = public, pg_temp;

-- ---------- who reads, keeps and audits the funds (question 17) ----------
-- A level's fund is read by its leader and its treasurer, and kept by its
-- treasurer; every level's is read by the troop leader (and the deputy, who
-- reads what the leader reads) and by the troop's treasurer, who also audits
-- the units' and the groups'. No other office, and no council member.
WITH added AS (
  INSERT INTO "RolePermission" ("roleId", "permission") VALUES
    ('role_troop_leader',        'funds.read'),
    ('role_troop_leader',        'funds.oversee'),
    ('role_deputy_troop_leader', 'funds.read'),
    ('role_deputy_troop_leader', 'funds.oversee'),
    ('role_troop_treasurer',     'funds.read'),
    ('role_troop_treasurer',     'funds.oversee'),
    ('role_troop_treasurer',     'funds.manage'),
    ('role_troop_treasurer',     'funds.audit'),
    ('role_unit_leader',         'funds.read'),
    ('role_unit_treasurer',      'funds.read'),
    ('role_unit_treasurer',      'funds.manage'),
    ('role_group_leader',        'funds.read'),
    ('role_group_treasurer',     'funds.read'),
    ('role_group_treasurer',     'funds.manage')
  ON CONFLICT DO NOTHING
  RETURNING "roleId", "permission"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d121_' || gen_random_uuid()::text, 'role.permissions', NULL, 'role', r."id",
       json_build_object('key', r."key", 'added', string_agg(a."permission", ',' ORDER BY a."permission"),
                         'by', 'migration 20261217180000_funds')::text
  FROM added a JOIN "Role" r ON r."id" = a."roleId"
 GROUP BY r."id", r."key";

UPDATE "Role" r SET "description" = v.now
  FROM (VALUES
    ('role_troop_leader',
     'كلّ الصلاحيات ما عدا الصحية وعمل أمانة السرّ (السجلّ الكشفي، الأنشطة والحضور، شارات الأعضاء، معالجة طلبات الانتساب، تسجيل الصادر والوارد، كتابة المحاضر)، بما فيها الأعضاء السابقون والاطّلاع على طلبات الانتساب وعلى الصادر والوارد والمحاضر في المستويات كلّها، وضبط صلاحيات مهامّ الفوج.',
     'كلّ الصلاحيات ما عدا الصحية وعمل أمانة السرّ (السجلّ الكشفي، الأنشطة والحضور، شارات الأعضاء، معالجة طلبات الانتساب، تسجيل الصادر والوارد، كتابة المحاضر) وعمل أمانة الصندوق (قيود الصناديق وتدقيقها)، بما فيها الأعضاء السابقون والاطّلاع على طلبات الانتساب وعلى الصادر والوارد والمحاضر والصناديق في المستويات كلّها، وضبط صلاحيات مهامّ الفوج.'),
    ('role_troop_treasurer',
     'صندوق الفوج (يُضاف مع قسم الصندوق)، والاطّلاع على صادر الفوج ووارده ومحاضر مجلسه. يضبطه عميد الفوج في «صلاحيات المهامّ».',
     'صندوق الفوج: قيوده وفواتيره وتقاريره، والاطّلاع على صناديق الوحدات والمجموعات وتدقيقها، والاطّلاع على صادر الفوج ووارده ومحاضر مجلسه. يضبطه عميد الفوج في «صلاحيات المهامّ».'),
    ('role_unit_leader',
     'لأعضاء وحدته: البيانات العامة والشخصية والصحية، مهامّ الوحدة، الانتساب والتكليفات داخل الوحدة، والاطّلاع على الصادر والوارد والمحاضر في الوحدة ومجموعاتها.',
     'لأعضاء وحدته: البيانات العامة والشخصية والصحية، مهامّ الوحدة، الانتساب والتكليفات داخل الوحدة، والاطّلاع على الصادر والوارد والمحاضر في الوحدة ومجموعاتها، وعلى صندوق الوحدة.'),
    ('role_unit_treasurer',
     'صندوق الوحدة (يُضاف مع قسم الصندوق)، والاطّلاع على صادر الوحدة وواردها ومحاضر مجلسها. يضبطه قائد الوحدة في «صلاحيات المهامّ».',
     'صندوق الوحدة: قيوده وفواتيره وتقاريره، والاطّلاع على صادر الوحدة وواردها ومحاضر مجلسها. يضبطه قائد الوحدة في «صلاحيات المهامّ».'),
    ('role_group_leader',
     'لأعضاء مجموعته: البيانات العامة. ويطّلع على صادر المجموعة وواردها ومحاضر اجتماعاتها. الأنشطة والحضور والكتب والمحاضر يسجّلها أمناء السرّ.',
     'لأعضاء مجموعته: البيانات العامة. ويطّلع على صادر المجموعة وواردها ومحاضر اجتماعاتها وصندوقها. الأنشطة والحضور والكتب والمحاضر يسجّلها أمناء السرّ، والصندوق أمينه.'),
    ('role_group_treasurer',
     'صندوق المجموعة (يُضاف مع قسم الصندوق)، والاطّلاع على صادر المجموعة وواردها ومحاضر اجتماعاتها. يضبطه قائدها في «صلاحيات المهامّ».',
     'صندوق المجموعة: قيوده وفواتيره وتقاريره، والاطّلاع على صادر المجموعة وواردها ومحاضر اجتماعاتها. يضبطه قائدها في «صلاحيات المهامّ».')
  ) AS v (role, shipped, now)
 WHERE r."id" = v.role AND r."description" = v.shipped;

-- ---------- no direct access through Supabase's API ----------
ALTER TABLE public."FundEntry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."FundAudit" ENABLE ROW LEVEL SECURITY;
