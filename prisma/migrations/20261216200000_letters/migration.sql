-- =====================================================================
-- Increment 12b1: the secretariat's letters, الصادر والوارد
-- (docs/platform/12-offices.md §5, §6; decisions D115 question 11, D118).
-- The troop, each unit and each group keep a register of the letters they
-- send and receive, with the letters' files in the private bucket. A letter
-- from one level to another waits in the receiver's incoming register until
-- its secretary gives it a number there.
-- ADDITIVE for the schema: 2 enums; 3 tables ("Letter", "RegisterFile",
-- "RegisterUpload"), empty; 3 trigger functions. Nothing that exists changes.
-- Data, written to the audit log: the new permissions "letters.read" (the
-- register of one's own level), "letters.oversee" (those of the levels below
-- too) and "letters.manage" (recording in one's own level) for the roles of
-- the offices that have them, and those roles' descriptions where they still
-- read as shipped.
-- What the database holds to, whatever the code does:
--   - the serial and the year's number are given here, one after the other,
--     under a lock per register and direction; only a register's first letter
--     may name its own (a paper register goes on), and correct it while it is
--     the only one;
--   - a letter's register, direction, year and addressee inside the troop
--     never change; once cancelled nothing does, its number stays taken, and
--     nothing is deleted;
--   - a letter from inside the troop is received once, by the level it was
--     sent to, with the sender's subject; once received, what the sender sent
--     stays as it is;
--   - a letter and the one it answers are of the same register.
-- Rollback (rehearsed), in one transaction: delete the three permissions,
-- restore the descriptions, drop the three tables, the trigger functions and
-- the enums. What the troop loses by it: the registers themselves, and the
-- link to their files (which stay in R2; the audit log keeps who and when).
-- Roll forward instead once the registers are in use.
-- =====================================================================

-- ---------- tables ----------
CREATE TYPE "LetterDirection" AS ENUM ('OUTGOING', 'INCOMING');
CREATE TYPE "LetterDecision" AS ENUM ('APPROVED', 'REJECTED', 'NOTED');

CREATE TABLE "Letter" (
    "id" TEXT NOT NULL,
    "level" "PositionLevel" NOT NULL,
    "unitId" TEXT,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "groupId" TEXT,
    "direction" "LetterDirection" NOT NULL,
    "serial" INTEGER NOT NULL DEFAULT 0,
    "year" INTEGER NOT NULL,
    "number" INTEGER NOT NULL DEFAULT 0,
    "date" DATE NOT NULL,
    "subject" TEXT NOT NULL,
    "party" TEXT NOT NULL,
    "senderNumber" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "toLevel" "PositionLevel",
    "toUnitId" TEXT,
    "toUnitKind" TEXT NOT NULL DEFAULT 'unit',
    "toGroupId" TEXT,
    "sourceId" TEXT,
    "replyToId" TEXT,
    "decision" "LetterDecision",
    "decisionNote" TEXT NOT NULL DEFAULT '',
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Letter_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RegisterFile" (
    "id" TEXT NOT NULL,
    "letterId" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMP(3),
    "withdrawnById" TEXT,
    "withdrawReason" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "RegisterFile_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RegisterUpload" (
    "id" TEXT NOT NULL,
    "letterId" TEXT NOT NULL,
    "incomingKey" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "fileId" TEXT,

    CONSTRAINT "RegisterUpload_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Letter_unitId_direction_year_idx" ON "Letter"("unitId", "direction", "year");
CREATE INDEX "Letter_groupId_direction_year_idx" ON "Letter"("groupId", "direction", "year");
CREATE INDEX "Letter_toUnitId_idx" ON "Letter"("toUnitId");
CREATE INDEX "Letter_toGroupId_idx" ON "Letter"("toGroupId");
CREATE INDEX "Letter_replyToId_idx" ON "Letter"("replyToId");
CREATE UNIQUE INDEX "RegisterFile_storageKey_key" ON "RegisterFile"("storageKey");
CREATE INDEX "RegisterFile_letterId_idx" ON "RegisterFile"("letterId");
CREATE UNIQUE INDEX "RegisterUpload_incomingKey_key" ON "RegisterUpload"("incomingKey");
CREATE UNIQUE INDEX "RegisterUpload_fileId_key" ON "RegisterUpload"("fileId");
CREATE INDEX "RegisterUpload_letterId_idx" ON "RegisterUpload"("letterId");

ALTER TABLE "Letter" ADD CONSTRAINT "Letter_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "Letter" ADD CONSTRAINT "Letter_groupId_unitId_fkey" FOREIGN KEY ("groupId", "unitId") REFERENCES "ScoutGroup"("id", "unitId") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "Letter" ADD CONSTRAINT "Letter_toUnitId_toUnitKind_fkey" FOREIGN KEY ("toUnitId", "toUnitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "Letter" ADD CONSTRAINT "Letter_toGroupId_toUnitId_fkey" FOREIGN KEY ("toGroupId", "toUnitId") REFERENCES "ScoutGroup"("id", "unitId") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "Letter" ADD CONSTRAINT "Letter_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Letter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Letter" ADD CONSTRAINT "Letter_replyToId_fkey" FOREIGN KEY ("replyToId") REFERENCES "Letter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RegisterFile" ADD CONSTRAINT "RegisterFile_letterId_fkey" FOREIGN KEY ("letterId") REFERENCES "Letter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RegisterUpload" ADD CONSTRAINT "RegisterUpload_letterId_fkey" FOREIGN KEY ("letterId") REFERENCES "Letter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RegisterUpload" ADD CONSTRAINT "RegisterUpload_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "RegisterFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------- one register per level and direction ----------
CREATE UNIQUE INDEX "Letter_serial_unique"
  ON "Letter" ("direction", COALESCE("groupId", "unitId", ''), "serial");
CREATE UNIQUE INDEX "Letter_number_unique"
  ON "Letter" ("direction", COALESCE("groupId", "unitId", ''), "year", "number");
-- A letter from inside the troop is received once (again only if its entry there was cancelled).
CREATE UNIQUE INDEX "Letter_received_once"
  ON "Letter" ("sourceId") WHERE "cancelledAt" IS NULL AND "sourceId" IS NOT NULL;

ALTER TABLE "Letter"
  ADD CONSTRAINT "Letter_unit_kind" CHECK ("unitKind" = 'unit' AND "toUnitKind" = 'unit'),
  ADD CONSTRAINT "Letter_place_shape" CHECK (
       ("level" = 'TROOP' AND "unitId" IS NULL     AND "groupId" IS NULL)
    OR ("level" = 'UNIT'  AND "unitId" IS NOT NULL AND "groupId" IS NULL)
    OR ("level" = 'GROUP' AND "unitId" IS NOT NULL AND "groupId" IS NOT NULL)),
  -- The addressee inside the troop: a whole place, another one, and of a letter sent.
  -- COALESCE: a CHECK that comes out NULL would let the row through.
  ADD CONSTRAINT "Letter_to_shape" CHECK (COALESCE(
       ("toLevel" IS NULL    AND "toUnitId" IS NULL     AND "toGroupId" IS NULL)
    OR ("toLevel" = 'TROOP'  AND "toUnitId" IS NULL     AND "toGroupId" IS NULL)
    OR ("toLevel" = 'UNIT'   AND "toUnitId" IS NOT NULL AND "toGroupId" IS NULL)
    OR ("toLevel" = 'GROUP'  AND "toUnitId" IS NOT NULL AND "toGroupId" IS NOT NULL), false)),
  ADD CONSTRAINT "Letter_to_itself" CHECK (
    "toLevel" IS NULL OR ("toLevel", "toUnitId", "toGroupId") IS DISTINCT FROM ("level", "unitId", "groupId")),
  ADD CONSTRAINT "Letter_direction" CHECK (
       ("direction" = 'OUTGOING' AND "sourceId" IS NULL AND "decision" IS NULL AND "senderNumber" = '')
    OR ("direction" = 'INCOMING' AND "toLevel" IS NULL)),
  ADD CONSTRAINT "Letter_numbers" CHECK ("serial" > 0 AND "number" > 0 AND "year" = EXTRACT(YEAR FROM "date")),
  ADD CONSTRAINT "Letter_required" CHECK (btrim("subject") <> '' AND btrim("party") <> ''),
  ADD CONSTRAINT "Letter_lengths" CHECK (
    char_length("subject") <= 300 AND char_length("party") <= 200 AND char_length("senderNumber") <= 60
    AND char_length("notes") <= 2000 AND char_length("decisionNote") <= 1000 AND char_length("cancelReason") <= 500),
  ADD CONSTRAINT "Letter_decision" CHECK (
       ("decision" IS NULL     AND "decisionNote" = '' AND "decidedAt" IS NULL AND "decidedById" IS NULL)
    OR ("decision" IS NOT NULL AND "decidedAt" IS NOT NULL AND "decidedById" IS NOT NULL)),
  ADD CONSTRAINT "Letter_cancelled" CHECK (
       ("cancelledAt" IS NULL     AND "cancelledById" IS NULL AND "cancelReason" = '')
    OR ("cancelledAt" IS NOT NULL AND "cancelledById" IS NOT NULL AND btrim("cancelReason") <> ''));

CREATE FUNCTION rf_letter_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  src RECORD;
  other RECORD;
  now_utc timestamp(3) := clock_timestamp() AT TIME ZONE 'UTC';
  renumbered boolean := false;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_LETTER_INSERTED_CANCELLED' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM "ScoutGroup" WHERE id IN (NEW."groupId", NEW."toGroupId") AND NOT "isActive") THEN
      RAISE EXCEPTION 'RF_LETTER_GROUP_ARCHIVED' USING ERRCODE = '23514';
    END IF;
    NEW."createdAt" := now_utc;
    NEW."year" := EXTRACT(YEAR FROM NEW."date");
  ELSE
    IF OLD."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_LETTER_CANCELLED' USING ERRCODE = '23514';
    END IF;
    IF (NEW."id", NEW."level", NEW."unitId", NEW."groupId", NEW."direction", NEW."year", NEW."toLevel", NEW."toUnitId", NEW."toGroupId",
        NEW."sourceId", NEW."createdById", NEW."createdAt")
       IS DISTINCT FROM
       (OLD."id", OLD."level", OLD."unitId", OLD."groupId", OLD."direction", OLD."year", OLD."toLevel", OLD."toUnitId", OLD."toGroupId",
        OLD."sourceId", OLD."createdById", OLD."createdAt") THEN
      RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
    END IF;
    -- Its number belongs to the year it was given in.
    IF EXTRACT(YEAR FROM NEW."date") <> OLD."year" THEN
      RAISE EXCEPTION 'RF_LETTER_YEAR_FIXED' USING ERRCODE = '23514';
    END IF;
    -- A letter inside the troop: the two names are the levels' own, and what was received stays as it was sent.
    IF (OLD."toLevel" IS NOT NULL AND NEW."party" <> OLD."party")
       OR (OLD."sourceId" IS NOT NULL AND (NEW."subject", NEW."party", NEW."senderNumber")
                                          IS DISTINCT FROM (OLD."subject", OLD."party", OLD."senderNumber")) THEN
      RAISE EXCEPTION 'RF_LETTER_FROM_INSIDE' USING ERRCODE = '23514';
    END IF;
    renumbered := (NEW."serial", NEW."number") IS DISTINCT FROM (OLD."serial", OLD."number");
    IF OLD."toLevel" IS NOT NULL
       AND (renumbered OR (NEW."subject", NEW."date") IS DISTINCT FROM (OLD."subject", OLD."date"))
       AND EXISTS (SELECT 1 FROM "Letter" WHERE "sourceId" = OLD."id" AND "cancelledAt" IS NULL) THEN
      RAISE EXCEPTION 'RF_LETTER_RECEIVED' USING ERRCODE = '23514';
    END IF;
    IF NEW."cancelledAt" IS NOT NULL THEN
      NEW."cancelledAt" := now_utc;
    END IF;
  END IF;

  IF NEW."date" > (now() AT TIME ZONE 'Asia/Beirut')::date THEN
    RAISE EXCEPTION 'RF_LETTER_FUTURE' USING ERRCODE = '23514';
  END IF;

  -- The letter it was sent as, locked so that the sender can't change it at the same moment.
  IF NEW."sourceId" IS NOT NULL AND (TG_OP = 'INSERT' OR NEW."date" <> OLD."date") THEN
    SELECT * INTO src FROM "Letter" WHERE "id" = NEW."sourceId" FOR NO KEY UPDATE;
    IF FOUND THEN
      IF src."toLevel" IS NULL
         OR (src."toLevel", src."toUnitId", src."toGroupId") IS DISTINCT FROM (NEW."level", NEW."unitId", NEW."groupId") THEN
        RAISE EXCEPTION 'RF_LETTER_NOT_SENT_HERE' USING ERRCODE = '23514';
      END IF;
      IF TG_OP = 'INSERT' AND src."cancelledAt" IS NOT NULL THEN
        RAISE EXCEPTION 'RF_LETTER_SOURCE_CANCELLED' USING ERRCODE = '23514';
      END IF;
      IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM "Letter" WHERE "sourceId" = NEW."sourceId" AND "cancelledAt" IS NULL) THEN
        RAISE EXCEPTION 'RF_LETTER_ALREADY_RECEIVED' USING ERRCODE = '23514';
      END IF;
      IF NEW."subject" <> src."subject" THEN
        RAISE EXCEPTION 'RF_LETTER_FROM_INSIDE' USING ERRCODE = '23514';
      END IF;
      IF NEW."date" < src."date" THEN
        RAISE EXCEPTION 'RF_LETTER_BEFORE_SENT' USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;

  IF NEW."replyToId" IS NOT NULL AND (TG_OP = 'INSERT' OR NEW."replyToId" IS DISTINCT FROM OLD."replyToId") THEN
    SELECT * INTO other FROM "Letter" WHERE "id" = NEW."replyToId";
    IF FOUND AND (other."direction" = NEW."direction" OR other."cancelledAt" IS NOT NULL
       OR (other."level", other."unitId", other."groupId") IS DISTINCT FROM (NEW."level", NEW."unitId", NEW."groupId")) THEN
      RAISE EXCEPTION 'RF_LETTER_REPLY' USING ERRCODE = '23514';
    END IF;
  END IF;

  -- The numbers, last: nothing but a letter that is being saved takes one.
  IF TG_OP = 'INSERT' OR renumbered THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('rf_letters:' || NEW."direction"::text || ':' || COALESCE(NEW."groupId", NEW."unitId", ''), 0));
    SELECT count(*) AS letters, max("serial") AS serial, max("number") FILTER (WHERE "year" = NEW."year") AS number INTO other
      FROM "Letter"
     WHERE "direction" = NEW."direction" AND COALESCE("groupId", "unitId", '') = COALESCE(NEW."groupId", NEW."unitId", '')
       AND "id" <> NEW."id";
    IF TG_OP = 'UPDATE' THEN
      IF other.letters > 0 THEN
        RAISE EXCEPTION 'RF_LETTER_NUMBER_FIXED' USING ERRCODE = '23514';
      END IF;
    ELSIF other.letters = 0 THEN
      -- The register's first letter: 1, or where the paper register stopped.
      NEW."serial" := CASE WHEN NEW."serial" = 0 THEN 1 ELSE NEW."serial" END;
      NEW."number" := CASE WHEN NEW."number" = 0 THEN 1 ELSE NEW."number" END;
    ELSE
      NEW."serial" := other.serial + 1;
      NEW."number" := COALESCE(other.number, 0) + 1;
    END IF;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_letter_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_letter_guard BEFORE INSERT OR UPDATE OR DELETE ON "Letter"
  FOR EACH ROW EXECUTE FUNCTION rf_letter_guard();

-- ---------- the files ----------
-- The same file once in an entry, while it is there.
CREATE UNIQUE INDEX "RegisterFile_once"
  ON "RegisterFile" ("letterId", "sha256") WHERE "withdrawnAt" IS NULL;
ALTER TABLE "RegisterFile"
  ADD CONSTRAINT "RegisterFile_file" CHECK (
    "storageKey" LIKE 'letters/%' AND btrim("originalName") <> '' AND char_length("originalName") <= 255
    AND "mimeType" IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
    AND "sizeBytes" BETWEEN 1 AND 10485760 AND "sha256" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "RegisterFile_withdrawn" CHECK (
       ("withdrawnAt" IS NULL     AND "withdrawnById" IS NULL AND "withdrawReason" = '')
    OR ("withdrawnAt" IS NOT NULL AND "withdrawnById" IS NOT NULL AND btrim("withdrawReason") <> '' AND char_length("withdrawReason") <= 500));
ALTER TABLE "RegisterUpload"
  ADD CONSTRAINT "RegisterUpload_file" CHECK (
    "incomingKey" LIKE 'incoming/%' AND btrim("originalName") <> '' AND char_length("originalName") <= 255
    AND "mimeType" IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
    AND "sizeBytes" BETWEEN 1 AND 10485760);

CREATE FUNCTION rf_register_file_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  l RECORD;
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
  IF TG_OP = 'INSERT' THEN
    IF NEW."withdrawnAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_REGISTER_FILE_FIXED' USING ERRCODE = '23514';
    END IF;
    IF (SELECT count(*) FROM "RegisterFile" WHERE "letterId" = NEW."letterId" AND "withdrawnAt" IS NULL) >= 10 THEN
      RAISE EXCEPTION 'RF_REGISTER_FILES_FULL' USING ERRCODE = '23514';
    END IF;
    NEW."uploadedAt" := now_utc;
    RETURN NEW;
  END IF;
  -- Withdrawing it, once, is the only change.
  IF OLD."withdrawnAt" IS NOT NULL OR NEW."withdrawnAt" IS NULL
     OR (NEW."id", NEW."letterId", NEW."storageKey", NEW."originalName", NEW."mimeType", NEW."sizeBytes", NEW."sha256", NEW."uploadedById", NEW."uploadedAt")
        IS DISTINCT FROM
        (OLD."id", OLD."letterId", OLD."storageKey", OLD."originalName", OLD."mimeType", OLD."sizeBytes", OLD."sha256", OLD."uploadedById", OLD."uploadedAt") THEN
    RAISE EXCEPTION 'RF_REGISTER_FILE_FIXED' USING ERRCODE = '23514';
  END IF;
  NEW."withdrawnAt" := now_utc;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_register_file_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_register_file_guard BEFORE INSERT OR UPDATE OR DELETE ON "RegisterFile"
  FOR EACH ROW EXECUTE FUNCTION rf_register_file_guard();

-- As rf_document_upload_guard(): 30 minutes, one file, the one that was allowed.
CREATE FUNCTION rf_register_upload_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
  IF (NEW."id", NEW."letterId", NEW."incomingKey", NEW."originalName", NEW."mimeType", NEW."sizeBytes", NEW."createdById", NEW."createdAt", NEW."expiresAt")
     IS DISTINCT FROM
     (OLD."id", OLD."letterId", OLD."incomingKey", OLD."originalName", OLD."mimeType", OLD."sizeBytes", OLD."createdById", OLD."createdAt", OLD."expiresAt") THEN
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
    IF FOUND AND (f."letterId", f."originalName", f."mimeType", f."sizeBytes", f."uploadedById")
                 IS DISTINCT FROM (NEW."letterId", NEW."originalName", NEW."mimeType", NEW."sizeBytes", NEW."createdById") THEN
      RAISE EXCEPTION 'RF_UPLOAD_MISMATCH' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_register_upload_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_register_upload_guard BEFORE INSERT OR UPDATE OR DELETE ON "RegisterUpload"
  FOR EACH ROW EXECUTE FUNCTION rf_register_upload_guard();

-- ---------- who reads and keeps the registers (question 11) ----------
-- A level's register is read by its leader and its secretary, treasurer and
-- quartermaster; every level's by the troop leader (and the deputy, who reads
-- what the leader reads) and the troop's secretary. A level's secretary keeps it.
WITH added AS (
  INSERT INTO "RolePermission" ("roleId", "permission") VALUES
    ('role_troop_leader',        'letters.read'),
    ('role_troop_leader',        'letters.oversee'),
    ('role_deputy_troop_leader', 'letters.read'),
    ('role_deputy_troop_leader', 'letters.oversee'),
    ('role_troop_secretary',     'letters.read'),
    ('role_troop_secretary',     'letters.oversee'),
    ('role_troop_secretary',     'letters.manage'),
    ('role_troop_treasurer',     'letters.read'),
    ('role_troop_quartermaster', 'letters.read'),
    ('role_unit_leader',         'letters.read'),
    ('role_unit_secretary',      'letters.read'),
    ('role_unit_secretary',      'letters.manage'),
    ('role_unit_treasurer',      'letters.read'),
    ('role_unit_quartermaster',  'letters.read'),
    ('role_group_leader',        'letters.read'),
    ('role_group_secretary',     'letters.read'),
    ('role_group_secretary',     'letters.manage'),
    ('role_group_treasurer',     'letters.read'),
    ('role_group_quartermaster', 'letters.read')
  ON CONFLICT DO NOTHING
  RETURNING "roleId", "permission"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d118_' || gen_random_uuid()::text, 'role.permissions', NULL, 'role', r."id",
       json_build_object('key', r."key", 'added', string_agg(a."permission", ',' ORDER BY a."permission"),
                         'by', 'migration 20261216200000_letters')::text
  FROM added a JOIN "Role" r ON r."id" = a."roleId"
 GROUP BY r."id", r."key";

UPDATE "Role" r SET "description" = v.now
  FROM (VALUES
    ('role_troop_leader',
     'كلّ الصلاحيات ما عدا الصحية وعمل أمانة السرّ (السجلّ الكشفي، الأنشطة والحضور، شارات الأعضاء، معالجة طلبات الانتساب)، بما فيها الأعضاء السابقون والاطّلاع على طلبات الانتساب، وضبط صلاحيات مهامّ الفوج.',
     'كلّ الصلاحيات ما عدا الصحية وعمل أمانة السرّ (السجلّ الكشفي، الأنشطة والحضور، شارات الأعضاء، معالجة طلبات الانتساب، تسجيل الصادر والوارد)، بما فيها الأعضاء السابقون والاطّلاع على طلبات الانتساب وعلى الصادر والوارد في المستويات كلّها، وضبط صلاحيات مهامّ الفوج.'),
    ('role_troop_secretary',
     'سجلّ الأعضاء كلّه، والبيانات الصحية اطّلاعًا وتعديلًا، وجهات الاتصال في الطوارئ للفوج كلّه، والأعضاء السابقون، وأنشطة الفوج، وشارات الأعضاء، وطلبات الانتساب، وتنزيل التقارير.',
     'سجلّ الأعضاء كلّه، والبيانات الصحية اطّلاعًا وتعديلًا، وجهات الاتصال في الطوارئ للفوج كلّه، والأعضاء السابقون، وأنشطة الفوج، وشارات الأعضاء، وطلبات الانتساب، وتنزيل التقارير، وصادر الفوج ووارده، والاطّلاع على الصادر والوارد في المستويات كلّها.'),
    ('role_troop_treasurer',
     'صندوق الفوج (يُضاف مع قسم الصندوق). يضبطه عميد الفوج في «صلاحيات المهامّ».',
     'صندوق الفوج (يُضاف مع قسم الصندوق)، والاطّلاع على صادر الفوج ووارده. يضبطه عميد الفوج في «صلاحيات المهامّ».'),
    ('role_troop_quartermaster',
     'تجهيزات الفوج (تُضاف مع قسم التجهيزات). يضبطه عميد الفوج في «صلاحيات المهامّ».',
     'تجهيزات الفوج (تُضاف مع قسم التجهيزات)، والاطّلاع على صادر الفوج ووارده. يضبطه عميد الفوج في «صلاحيات المهامّ».'),
    ('role_unit_leader',
     'لأعضاء وحدته: البيانات العامة والشخصية والصحية، مهامّ الوحدة، الانتساب والتكليفات داخل الوحدة.',
     'لأعضاء وحدته: البيانات العامة والشخصية والصحية، مهامّ الوحدة، الانتساب والتكليفات داخل الوحدة، والاطّلاع على صادر الوحدة وواردها.'),
    ('role_unit_secretary',
     'لوحدته ومجموعاتها: إنشاء الأنشطة وتعديلها وإلغاؤها، وتسجيل الحضور، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية. ويقترح تعديل بياناتهم الصحية حين يسمح بذلك أمين سرّ الفوج، ولا يسري التعديل إلّا بموافقته.',
     'لوحدته ومجموعاتها: إنشاء الأنشطة وتعديلها وإلغاؤها، وتسجيل الحضور، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية. ويقترح تعديل بياناتهم الصحية حين يسمح بذلك أمين سرّ الفوج، ولا يسري التعديل إلّا بموافقته. ويسجّل صادر الوحدة وواردها.'),
    ('role_unit_treasurer',
     'صندوق الوحدة (يُضاف مع قسم الصندوق). يضبطه قائد الوحدة في «صلاحيات المهامّ».',
     'صندوق الوحدة (يُضاف مع قسم الصندوق)، والاطّلاع على صادر الوحدة وواردها. يضبطه قائد الوحدة في «صلاحيات المهامّ».'),
    ('role_unit_quartermaster',
     'تجهيزات الوحدة (تُضاف مع قسم التجهيزات). يضبطه قائد الوحدة في «صلاحيات المهامّ».',
     'تجهيزات الوحدة (تُضاف مع قسم التجهيزات)، والاطّلاع على صادر الوحدة وواردها. يضبطه قائد الوحدة في «صلاحيات المهامّ».'),
    ('role_group_leader',
     'لأعضاء مجموعته: البيانات العامة. الأنشطة والحضور يسجّلهما أمناء السرّ.',
     'لأعضاء مجموعته: البيانات العامة. ويطّلع على صادر المجموعة وواردها. الأنشطة والحضور والكتب يسجّلها أمناء السرّ.'),
    ('role_group_secretary',
     'لمجموعته: إنشاء أنشطتها وتعديلها وإلغاؤها، وتسجيل الحضور، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية.',
     'لمجموعته: إنشاء أنشطتها وتعديلها وإلغاؤها، وتسجيل الحضور، وصادر المجموعة وواردها، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية.'),
    ('role_group_treasurer',
     'صندوق المجموعة (يُضاف مع قسم الصندوق). يضبطه قائدها في «صلاحيات المهامّ».',
     'صندوق المجموعة (يُضاف مع قسم الصندوق)، والاطّلاع على صادر المجموعة وواردها. يضبطه قائدها في «صلاحيات المهامّ».'),
    ('role_group_quartermaster',
     'تجهيزات المجموعة (تُضاف مع قسم التجهيزات). يضبطه قائدها في «صلاحيات المهامّ».',
     'تجهيزات المجموعة (تُضاف مع قسم التجهيزات)، والاطّلاع على صادر المجموعة وواردها. يضبطه قائدها في «صلاحيات المهامّ».')
  ) AS v (role, shipped, now)
 WHERE r."id" = v.role AND r."description" = v.shipped;

-- ---------- no direct access through Supabase's API ----------
ALTER TABLE public."Letter"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RegisterFile"   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RegisterUpload" ENABLE ROW LEVEL SECURITY;
