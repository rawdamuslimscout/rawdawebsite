-- =====================================================================
-- Increment 9a: online join applications, received and followed up
-- (docs/platform/09-join-applications.md; decision D109 in 06-decisions.md).
-- ADDITIVE: 3 enums, 5 new tables (JoinSettings, JoinSubmission,
-- JoinApplication, JoinApplicationStatusChange, JoinApplicationNote), their
-- CHECKs, 5 functions and their triggers, and the settings' one row, closed
-- (the troop opens the form). Permissions (the user, 2026-12-14, question
-- 11 (أ)): the troop secretary gets applications.read and
-- applications.process; the troop leader keeps applications.read and loses
-- applications.process. Both written to the audit log like the same change
-- made in the application; the two roles' descriptions follow, where they
-- still read as shipped. No other existing row changes.
-- Rules that hold even if the application has a bug:
--   - nothing is deleted; a note is removed with a reason and kept;
--   - a form arrives with its children in one transaction, on the
--     database's clock; an application arrives as «جديد», with nobody
--     assigned, no reason and nothing erased;
--   - the steps of 09 §3 only, each dated by the database with its author
--     and written to the step history (append-only, without text); declining
--     and setting aside need a reason, and so does reopening; accepting comes
--     with increment 9b (refused until then);
--   - an application's data, and who took it, change only while it is open
--     (new, in progress, waiting); the family's part while one of its
--     children's is;
--   - «حذف بيانات الطلب» (question 14 (ج)): only for an application
--     declined, withdrawn or set aside; it erases the child's data, the
--     step's reason and its notes' text, keeping the step, the dates, the
--     gender, the year of birth and whether a pupil of the school, then the
--     family's part once no child in the form keeps data; afterwards nothing
--     changes;
--   - dates: born neither in the future nor before 1900; a note's day
--     neither in the future nor before the application arrived (Beirut).
-- Rollback (rehearsed), in one transaction, only while nothing would be
-- lost: no submission received and the settings never changed; afterwards:
-- roll forward. DROP TABLE "JoinApplicationNote",
-- "JoinApplicationStatusChange", "JoinApplication", "JoinSubmission",
-- "JoinSettings" (their triggers, constraints and indexes go with them);
-- DROP FUNCTION rf_join_submission_row(), rf_join_application_row(),
-- rf_join_application_step(), rf_join_step_row(), rf_join_note_row(); DROP
-- TYPE "JoinNoteKind", "JoinApplicationStatus", "JoinRelation"; take
-- applications.read and applications.process from the troop secretary and
-- give applications.process back to the troop leader, as this migration's
-- audit entries say; put back the two descriptions where they read as
-- written here (the audit entries stay: the log is append-only); then
-- delete this migration's row from _prisma_migrations.
-- =====================================================================

-- CreateEnum
CREATE TYPE "JoinRelation" AS ENUM ('FATHER', 'MOTHER', 'GUARDIAN', 'SELF', 'SIBLING', 'RELATIVE', 'FRIEND', 'OTHER');

-- CreateEnum
CREATE TYPE "JoinApplicationStatus" AS ENUM ('NEW', 'IN_PROGRESS', 'WAITING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN', 'DISCARDED');

-- CreateEnum
CREATE TYPE "JoinNoteKind" AS ENUM ('CONTACT', 'TRIAL', 'NOTE');

-- CreateTable
CREATE TABLE "JoinSettings" (
    "id" TEXT NOT NULL DEFAULT 'join',
    "isOpen" BOOLEAN NOT NULL DEFAULT false,
    "closedMessage" TEXT NOT NULL DEFAULT '',
    "replyDays" INTEGER NOT NULL DEFAULT 7,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JoinSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JoinSubmission" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fillerName" TEXT NOT NULL DEFAULT '',
    "fillerRelation" "JoinRelation" NOT NULL,
    "fillerRelationOther" TEXT NOT NULL DEFAULT '',
    "fillerPhone" TEXT,
    "fillerPhoneE164" TEXT,
    "fatherPhone" TEXT,
    "fatherPhoneE164" TEXT,
    "motherPhone" TEXT,
    "motherPhoneE164" TEXT,
    "governorateId" TEXT,
    "district" TEXT NOT NULL DEFAULT '',
    "heardFrom" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "declarationVersion" TEXT NOT NULL,
    "declaredAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "erasedAt" TIMESTAMP(3),
    "erasedById" TEXT,

    CONSTRAINT "JoinSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JoinApplication" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "fullName" TEXT NOT NULL DEFAULT '',
    "gender" "Gender" NOT NULL,
    "dateOfBirth" DATE,
    "birthYear" INTEGER NOT NULL,
    "isRawdaPupil" BOOLEAN NOT NULL,
    "school" TEXT NOT NULL DEFAULT '',
    "schoolClass" TEXT NOT NULL DEFAULT '',
    "previousTroopId" TEXT,
    "previousTroopOther" TEXT NOT NULL DEFAULT '',
    "scoutingSinceYear" INTEGER,
    "relativesInTroop" TEXT NOT NULL DEFAULT '',
    "status" "JoinApplicationStatus" NOT NULL DEFAULT 'NEW',
    "statusReason" TEXT NOT NULL DEFAULT '',
    "statusChangedAt" TIMESTAMP(3),
    "statusChangedById" TEXT,
    "assignedToId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "erasedAt" TIMESTAMP(3),
    "erasedById" TEXT,

    CONSTRAINT "JoinApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JoinApplicationStatusChange" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "fromStatus" "JoinApplicationStatus" NOT NULL,
    "toStatus" "JoinApplicationStatus" NOT NULL,
    "changedById" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JoinApplicationStatusChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JoinApplicationNote" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "kind" "JoinNoteKind" NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removeReason" TEXT,
    "erasedAt" TIMESTAMP(3),

    CONSTRAINT "JoinApplicationNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JoinSubmission_reference_key" ON "JoinSubmission"("reference");

-- CreateIndex
CREATE INDEX "JoinSubmission_receivedAt_idx" ON "JoinSubmission"("receivedAt");

-- CreateIndex
CREATE INDEX "JoinSubmission_fatherPhoneE164_idx" ON "JoinSubmission"("fatherPhoneE164");

-- CreateIndex
CREATE INDEX "JoinSubmission_motherPhoneE164_idx" ON "JoinSubmission"("motherPhoneE164");

-- CreateIndex
CREATE INDEX "JoinSubmission_fillerPhoneE164_idx" ON "JoinSubmission"("fillerPhoneE164");

-- CreateIndex
CREATE INDEX "JoinApplication_status_createdAt_idx" ON "JoinApplication"("status", "createdAt");

-- CreateIndex
CREATE INDEX "JoinApplication_assignedToId_idx" ON "JoinApplication"("assignedToId");

-- CreateIndex
CREATE UNIQUE INDEX "JoinApplication_submissionId_position_key" ON "JoinApplication"("submissionId", "position");

-- CreateIndex
CREATE INDEX "JoinApplicationStatusChange_applicationId_idx" ON "JoinApplicationStatusChange"("applicationId");

-- CreateIndex
CREATE INDEX "JoinApplicationNote_applicationId_idx" ON "JoinApplicationNote"("applicationId");

-- AddForeignKey
ALTER TABLE "JoinSubmission" ADD CONSTRAINT "JoinSubmission_governorateId_fkey" FOREIGN KEY ("governorateId") REFERENCES "Governorate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JoinApplication" ADD CONSTRAINT "JoinApplication_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "JoinSubmission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JoinApplication" ADD CONSTRAINT "JoinApplication_previousTroopId_fkey" FOREIGN KEY ("previousTroopId") REFERENCES "Troop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JoinApplication" ADD CONSTRAINT "JoinApplication_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JoinApplicationStatusChange" ADD CONSTRAINT "JoinApplicationStatusChange_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "JoinApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JoinApplicationNote" ADD CONSTRAINT "JoinApplicationNote_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "JoinApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =====================================================================
-- The rules (09 §5)
-- =====================================================================

-- ---------- the settings: one row, never deleted ----------
ALTER TABLE "JoinSettings" ADD CONSTRAINT "JoinSettings_one" CHECK ("id" = 'join');
ALTER TABLE "JoinSettings" ADD CONSTRAINT "JoinSettings_values"
  CHECK ("replyDays" BETWEEN 1 AND 60 AND char_length("closedMessage") <= 1000);
CREATE TRIGGER rf_append_only BEFORE DELETE ON "JoinSettings"
  FOR EACH ROW EXECUTE FUNCTION rf_append_only();

-- ---------- a form as sent: the family's part ----------
ALTER TABLE "JoinSubmission" ADD CONSTRAINT "JoinSubmission_reference_format"
  CHECK ("reference" ~ '^[1-9][0-9]{3}-[0-9]{4}$');
ALTER TABLE "JoinSubmission" ADD CONSTRAINT "JoinSubmission_required" CHECK (
  "erasedAt" IS NOT NULL OR (
    btrim("fillerName") <> ''
    AND ("fatherPhone" IS NOT NULL OR "motherPhone" IS NOT NULL)
    AND ("fillerRelation" <> 'OTHER' OR btrim("fillerRelationOther") <> '')
    AND btrim("declarationVersion") <> ''));
ALTER TABLE "JoinSubmission" ADD CONSTRAINT "JoinSubmission_phones" CHECK (
  ("fillerPhoneE164" IS NULL OR "fillerPhone" IS NOT NULL)
  AND ("fatherPhoneE164" IS NULL OR "fatherPhone" IS NOT NULL)
  AND ("motherPhoneE164" IS NULL OR "motherPhone" IS NOT NULL));
ALTER TABLE "JoinSubmission" ADD CONSTRAINT "JoinSubmission_erased" CHECK (
  ("erasedAt" IS NULL) = ("erasedById" IS NULL)
  AND ("erasedAt" IS NULL OR (
    "fillerName" = '' AND "fillerRelationOther" = '' AND "fillerPhone" IS NULL AND "fillerPhoneE164" IS NULL
    AND "fatherPhone" IS NULL AND "fatherPhoneE164" IS NULL AND "motherPhone" IS NULL AND "motherPhoneE164" IS NULL
    AND "governorateId" IS NULL AND "district" = '' AND "heardFrom" = '' AND "notes" = '')));
ALTER TABLE "JoinSubmission" ADD CONSTRAINT "JoinSubmission_lengths" CHECK (
  char_length("fillerName") <= 150 AND char_length("fillerRelationOther") <= 60
  AND char_length(coalesce("fillerPhone", '')) <= 40 AND char_length(coalesce("fatherPhone", '')) <= 40
  AND char_length(coalesce("motherPhone", '')) <= 40 AND char_length("district") <= 100
  AND char_length("heardFrom") <= 200 AND char_length("notes") <= 1000);

CREATE FUNCTION rf_join_submission_row() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (JoinSubmission)' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."erasedAt" IS NOT NULL OR NEW."erasedById" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_JOIN_INSERTED_DECIDED (JoinSubmission)' USING ERRCODE = '23514';
    END IF;
    -- The database's clock (UTC, as Prisma stores times), never one sent with the row.
    NEW."receivedAt" := now() AT TIME ZONE 'UTC';
    NEW."declaredAt" := NEW."receivedAt";
    RETURN NEW;
  END IF;
  IF OLD."erasedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'RF_JOIN_ERASED (JoinSubmission)' USING ERRCODE = '23514';
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."reference" <> OLD."reference" OR NEW."receivedAt" <> OLD."receivedAt"
     OR NEW."declarationVersion" <> OLD."declarationVersion" OR NEW."declaredAt" <> OLD."declaredAt" THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (JoinSubmission)' USING ERRCODE = '23514';
  END IF;
  IF NEW."erasedAt" IS NOT NULL THEN
    -- The family's part goes last: once no child in the form keeps their data.
    IF EXISTS (SELECT 1 FROM "JoinApplication" a WHERE a."submissionId" = NEW."id" AND a."erasedAt" IS NULL) THEN
      RAISE EXCEPTION 'RF_JOIN_ERASE_ORDER (JoinSubmission)' USING ERRCODE = '23514';
    END IF;
    NEW."erasedAt" := now() AT TIME ZONE 'UTC';
    RETURN NEW;
  END IF;
  -- A correction, while one of its children's applications is open.
  IF NOT EXISTS (SELECT 1 FROM "JoinApplication" a
                  WHERE a."submissionId" = NEW."id" AND a."status" IN ('NEW', 'IN_PROGRESS', 'WAITING')) THEN
    RAISE EXCEPTION 'RF_JOIN_CLOSED (JoinSubmission)' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_join_submission_row BEFORE INSERT OR UPDATE OR DELETE ON "JoinSubmission"
  FOR EACH ROW EXECUTE FUNCTION rf_join_submission_row();

-- ---------- one child's application ----------
ALTER TABLE "JoinApplication" ADD CONSTRAINT "JoinApplication_position" CHECK ("position" BETWEEN 1 AND 5);
ALTER TABLE "JoinApplication" ADD CONSTRAINT "JoinApplication_years" CHECK (
  "birthYear" BETWEEN 1900 AND 2200
  AND ("scoutingSinceYear" IS NULL OR "scoutingSinceYear" BETWEEN 1900 AND 2200));
ALTER TABLE "JoinApplication" ADD CONSTRAINT "JoinApplication_required" CHECK (
  "erasedAt" IS NOT NULL OR (btrim("fullName") <> '' AND "dateOfBirth" IS NOT NULL));
ALTER TABLE "JoinApplication" ADD CONSTRAINT "JoinApplication_erased" CHECK (
  ("erasedAt" IS NULL) = ("erasedById" IS NULL)
  AND ("erasedAt" IS NULL OR (
    "status" IN ('DECLINED', 'WITHDRAWN', 'DISCARDED')
    AND "fullName" = '' AND "dateOfBirth" IS NULL AND "school" = '' AND "schoolClass" = ''
    AND "previousTroopId" IS NULL AND "previousTroopOther" = '' AND "scoutingSinceYear" IS NULL
    AND "relativesInTroop" = '' AND "statusReason" = '')));
ALTER TABLE "JoinApplication" ADD CONSTRAINT "JoinApplication_reason" CHECK (
  "erasedAt" IS NOT NULL OR "status" NOT IN ('DECLINED', 'DISCARDED') OR btrim("statusReason") <> '');
ALTER TABLE "JoinApplication" ADD CONSTRAINT "JoinApplication_step" CHECK (
  ("status" = 'NEW') = ("statusChangedAt" IS NULL)
  AND ("statusChangedAt" IS NULL) = ("statusChangedById" IS NULL));
-- Accepting comes with increment 9b, with the member the application becomes.
ALTER TABLE "JoinApplication" ADD CONSTRAINT "JoinApplication_accepted_9b" CHECK ("status" <> 'ACCEPTED');
ALTER TABLE "JoinApplication" ADD CONSTRAINT "JoinApplication_lengths" CHECK (
  char_length("fullName") <= 150 AND char_length("school") <= 150 AND char_length("schoolClass") <= 60
  AND char_length("previousTroopOther") <= 150 AND char_length("relativesInTroop") <= 300
  AND char_length("statusReason") <= 500);

CREATE FUNCTION rf_join_application_row() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Asia/Beirut')::date;
  open_before boolean;
  open_after boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (JoinApplication)' USING ERRCODE = '23514';
  END IF;
  IF NEW."dateOfBirth" IS NOT NULL THEN
    IF NEW."dateOfBirth" > today OR NEW."dateOfBirth" < DATE '1900-01-01' THEN
      RAISE EXCEPTION 'RF_JOIN_BIRTH_DATE' USING ERRCODE = '23514';
    END IF;
    NEW."birthYear" := extract(year FROM NEW."dateOfBirth")::int;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'NEW' OR NEW."statusReason" <> '' OR NEW."statusChangedAt" IS NOT NULL
       OR NEW."statusChangedById" IS NOT NULL OR NEW."assignedToId" IS NOT NULL
       OR NEW."erasedAt" IS NOT NULL OR NEW."erasedById" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_JOIN_INSERTED_DECIDED (JoinApplication)' USING ERRCODE = '23514';
    END IF;
    -- A child arrives with the form, in the transaction that received it.
    IF NOT EXISTS (SELECT 1 FROM "JoinSubmission" s
                    WHERE s."id" = NEW."submissionId" AND s."erasedAt" IS NULL
                      AND s."receivedAt" = (now() AT TIME ZONE 'UTC')::timestamp(3)) THEN
      RAISE EXCEPTION 'RF_JOIN_LATE_CHILD' USING ERRCODE = '23514';
    END IF;
    NEW."createdAt" := now() AT TIME ZONE 'UTC';
    RETURN NEW;
  END IF;

  IF OLD."erasedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'RF_JOIN_ERASED (JoinApplication)' USING ERRCODE = '23514';
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."submissionId" <> OLD."submissionId" OR NEW."position" <> OLD."position"
     OR NEW."createdAt" <> OLD."createdAt" THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (JoinApplication)' USING ERRCODE = '23514';
  END IF;

  IF NEW."erasedAt" IS NOT NULL THEN
    -- «حذف بيانات الطلب»: a decided application not accepted; the line stays.
    IF OLD."status" NOT IN ('DECLINED', 'WITHDRAWN', 'DISCARDED') THEN
      RAISE EXCEPTION 'RF_JOIN_ERASE_NOT_DECIDED' USING ERRCODE = '23514';
    END IF;
    IF NEW."status" <> OLD."status" OR NEW."gender" <> OLD."gender" OR NEW."isRawdaPupil" <> OLD."isRawdaPupil"
       OR NEW."statusChangedAt" IS DISTINCT FROM OLD."statusChangedAt"
       OR NEW."statusChangedById" IS DISTINCT FROM OLD."statusChangedById"
       OR NEW."assignedToId" IS DISTINCT FROM OLD."assignedToId" THEN
      RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (JoinApplication)' USING ERRCODE = '23514';
    END IF;
    NEW."birthYear" := OLD."birthYear";
    NEW."erasedAt" := now() AT TIME ZONE 'UTC';
    RETURN NEW;
  END IF;

  -- A step: those of 09 §3 only, dated by the database, with its author.
  IF NEW."status" <> OLD."status" THEN
    IF NOT (
         (OLD."status" IN ('NEW', 'IN_PROGRESS')
           AND NEW."status" IN ('IN_PROGRESS', 'WAITING', 'DECLINED', 'WITHDRAWN', 'DISCARDED', 'ACCEPTED'))
      OR (OLD."status" = 'WAITING'
           AND NEW."status" IN ('IN_PROGRESS', 'DECLINED', 'WITHDRAWN', 'DISCARDED', 'ACCEPTED'))
      OR (OLD."status" IN ('DECLINED', 'WITHDRAWN') AND NEW."status" = 'IN_PROGRESS')
    ) THEN
      RAISE EXCEPTION 'RF_JOIN_STEP_NOT_ALLOWED' USING ERRCODE = '23514';
    END IF;
    IF OLD."status" IN ('DECLINED', 'WITHDRAWN') AND btrim(NEW."statusReason") = '' THEN
      RAISE EXCEPTION 'RF_JOIN_REASON_REQUIRED' USING ERRCODE = '23514';
    END IF;
    IF NEW."statusChangedById" IS NULL THEN
      RAISE EXCEPTION 'RF_JOIN_STEP_AUTHOR' USING ERRCODE = '23514';
    END IF;
    NEW."statusChangedAt" := now() AT TIME ZONE 'UTC';
  ELSIF NEW."statusChangedAt" IS DISTINCT FROM OLD."statusChangedAt"
     OR NEW."statusChangedById" IS DISTINCT FROM OLD."statusChangedById"
     OR NEW."statusReason" <> OLD."statusReason" THEN
    -- The step's date, author and reason change with the step only.
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (JoinApplication)' USING ERRCODE = '23514';
  END IF;

  -- The child's data, and who took it, change only while the application is open.
  open_before := OLD."status" IN ('NEW', 'IN_PROGRESS', 'WAITING');
  open_after := NEW."status" IN ('NEW', 'IN_PROGRESS', 'WAITING');
  IF (ROW(NEW."fullName", NEW."gender", NEW."dateOfBirth", NEW."isRawdaPupil", NEW."school", NEW."schoolClass",
          NEW."previousTroopId", NEW."previousTroopOther", NEW."scoutingSinceYear", NEW."relativesInTroop")
      IS DISTINCT FROM
      ROW(OLD."fullName", OLD."gender", OLD."dateOfBirth", OLD."isRawdaPupil", OLD."school", OLD."schoolClass",
          OLD."previousTroopId", OLD."previousTroopOther", OLD."scoutingSinceYear", OLD."relativesInTroop"))
     AND NOT (open_before AND open_after) THEN
    RAISE EXCEPTION 'RF_JOIN_CLOSED (JoinApplication)' USING ERRCODE = '23514';
  END IF;
  IF NEW."assignedToId" IS DISTINCT FROM OLD."assignedToId" AND NOT open_after THEN
    RAISE EXCEPTION 'RF_JOIN_CLOSED (JoinApplication)' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_join_application_row BEFORE INSERT OR UPDATE OR DELETE ON "JoinApplication"
  FOR EACH ROW EXECUTE FUNCTION rf_join_application_row();

-- ---------- the step history: written by the database, append-only ----------
CREATE FUNCTION rf_join_application_step() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "JoinApplicationStatusChange" ("id", "applicationId", "fromStatus", "toStatus", "changedById", "changedAt")
  VALUES ('jstep_' || gen_random_uuid()::text, NEW."id", OLD."status", NEW."status", NEW."statusChangedById", NEW."statusChangedAt");
  RETURN NULL;
END $$;
CREATE TRIGGER rf_join_application_step AFTER UPDATE OF "status" ON "JoinApplication"
  FOR EACH ROW WHEN (NEW."status" IS DISTINCT FROM OLD."status")
  EXECUTE FUNCTION rf_join_application_step();

-- A step row says what the application's step is: no row of a step it didn't take.
CREATE FUNCTION rf_join_step_row() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "JoinApplication" a
                  WHERE a."id" = NEW."applicationId" AND a."status" = NEW."toStatus"
                    AND a."statusChangedAt" = NEW."changedAt"
                    AND a."statusChangedById" IS NOT DISTINCT FROM NEW."changedById") THEN
    RAISE EXCEPTION 'RF_JOIN_STEP_FORGED' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_join_step_row BEFORE INSERT ON "JoinApplicationStatusChange"
  FOR EACH ROW EXECUTE FUNCTION rf_join_step_row();
CREATE TRIGGER rf_append_only BEFORE UPDATE OR DELETE ON "JoinApplicationStatusChange"
  FOR EACH ROW EXECUTE FUNCTION rf_append_only();

-- ---------- the follow-up notes ----------
ALTER TABLE "JoinApplicationNote" ADD CONSTRAINT "JoinApplicationNote_text" CHECK (
  ("erasedAt" IS NULL AND btrim("text") <> '' AND char_length("text") <= 1000)
  OR ("erasedAt" IS NOT NULL AND "text" = '' AND coalesce("removeReason", '') = ''));
ALTER TABLE "JoinApplicationNote" ADD CONSTRAINT "JoinApplicationNote_removal" CHECK (
  ("removedAt" IS NULL) = ("removedById" IS NULL)
  AND ("removedAt" IS NULL OR "erasedAt" IS NOT NULL OR btrim(coalesce("removeReason", '')) <> '')
  AND char_length(coalesce("removeReason", '')) <= 500);

CREATE FUNCTION rf_join_note_row() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  app_erased timestamp(3);
  app_created timestamp(3);
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (JoinApplicationNote)' USING ERRCODE = '23514';
  END IF;
  SELECT a."erasedAt", a."createdAt" INTO app_erased, app_created
    FROM "JoinApplication" a WHERE a."id" = NEW."applicationId";
  IF TG_OP = 'INSERT' THEN
    IF NEW."removedAt" IS NOT NULL OR NEW."erasedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_PROFILE_INSERTED_REMOVED (JoinApplicationNote)' USING ERRCODE = '23514';
    END IF;
    IF app_erased IS NOT NULL THEN
      RAISE EXCEPTION 'RF_JOIN_ERASED (JoinApplicationNote)' USING ERRCODE = '23514';
    END IF;
    IF NEW."day" > (now() AT TIME ZONE 'Asia/Beirut')::date THEN
      RAISE EXCEPTION 'RF_JOIN_NOTE_FUTURE' USING ERRCODE = '23514';
    END IF;
    IF NEW."day" < ((app_created AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Beirut')::date THEN
      RAISE EXCEPTION 'RF_JOIN_NOTE_BEFORE' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."erasedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'RF_JOIN_ERASED (JoinApplicationNote)' USING ERRCODE = '23514';
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."applicationId" <> OLD."applicationId" OR NEW."day" <> OLD."day"
     OR NEW."kind" <> OLD."kind" OR NEW."createdAt" <> OLD."createdAt"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById" THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (JoinApplicationNote)' USING ERRCODE = '23514';
  END IF;
  IF NEW."erasedAt" IS NOT NULL THEN
    -- With the application's data, never before it.
    IF app_erased IS NULL THEN
      RAISE EXCEPTION 'RF_JOIN_ERASE_ORDER (JoinApplicationNote)' USING ERRCODE = '23514';
    END IF;
    IF NEW."removedAt" IS DISTINCT FROM OLD."removedAt" OR NEW."removedById" IS DISTINCT FROM OLD."removedById" THEN
      RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (JoinApplicationNote)' USING ERRCODE = '23514';
    END IF;
    NEW."erasedAt" := now() AT TIME ZONE 'UTC';
    RETURN NEW;
  END IF;
  IF OLD."removedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'RF_HISTORY_REOPEN_FORBIDDEN (JoinApplicationNote)' USING ERRCODE = '23514';
  END IF;
  -- A note is removed, never rewritten.
  IF NEW."text" <> OLD."text" THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (JoinApplicationNote)' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_join_note_row BEFORE INSERT OR UPDATE OR DELETE ON "JoinApplicationNote"
  FOR EACH ROW EXECUTE FUNCTION rf_join_note_row();

ALTER FUNCTION rf_join_submission_row()   SET search_path = public, pg_temp;
ALTER FUNCTION rf_join_application_row()  SET search_path = public, pg_temp;
ALTER FUNCTION rf_join_application_step() SET search_path = public, pg_temp;
ALTER FUNCTION rf_join_step_row()         SET search_path = public, pg_temp;
ALTER FUNCTION rf_join_note_row()         SET search_path = public, pg_temp;

-- =====================================================================
-- The settings' one row: the form closed until the troop opens it (D109).
-- =====================================================================
INSERT INTO "JoinSettings" ("id", "isOpen", "closedMessage", "replyDays", "updatedAt")
VALUES ('join', false, '', 7, now() AT TIME ZONE 'UTC');

-- =====================================================================
-- Who processes applications (the user, 2026-12-14, question 11 (أ)): the
-- troop secretary; the troop leader reads them. Written to the audit log
-- like the same change made in the application.
-- =====================================================================
WITH added AS (
  INSERT INTO "RolePermission" ("roleId", "permission")
  VALUES ('role_troop_secretary', 'applications.read'), ('role_troop_secretary', 'applications.process')
  ON CONFLICT DO NOTHING
  RETURNING "roleId", "permission"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_9a_' || gen_random_uuid()::text, 'role.permissions', NULL, 'role', r."id",
       json_build_object('key', r."key", 'added', a."permission", 'by', 'migration 20261214220000_join_applications')::text
  FROM added a JOIN "Role" r ON r."id" = a."roleId";

WITH removed AS (
  DELETE FROM "RolePermission"
   WHERE "roleId" = 'role_troop_leader' AND "permission" = 'applications.process'
  RETURNING "roleId", "permission"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_9a_' || gen_random_uuid()::text, 'role.permissions', NULL, 'role', r."id",
       json_build_object('key', r."key", 'removed', d."permission", 'by', 'migration 20261214220000_join_applications')::text
  FROM removed d JOIN "Role" r ON r."id" = d."roleId";

-- Their descriptions, where they still read as shipped (8b, 7a).
UPDATE "Role" SET
  "description" = 'صلاحيات أمين السجلّ، والاطّلاع على البيانات الصحية وجهات الاتصال في الطوارئ للفوج كلّه، والأعضاء السابقون، وأنشطة الفوج، وشارات الأعضاء، وطلبات الانتساب.'
 WHERE "id" = 'role_troop_secretary'
   AND "description" = 'صلاحيات أمين السجلّ، والاطّلاع على البيانات الصحية وجهات الاتصال في الطوارئ للفوج كلّه، والأعضاء السابقون، وأنشطة الفوج، وشارات الأعضاء.';
UPDATE "Role" SET
  "description" = 'كلّ الصلاحيات ما عدا الصحية وعمل أمانة السرّ (السجلّ الكشفي، الأنشطة والحضور، شارات الأعضاء، معالجة طلبات الانتساب)، بما فيها الأعضاء السابقون والاطّلاع على طلبات الانتساب. دورٌ في النظام، مستقلّ عن مهمة «عميد الفوج».'
 WHERE "id" = 'role_troop_leader'
   AND "description" = 'كلّ الصلاحيات ما عدا الصحية وعمل أمانة السرّ (السجلّ الكشفي، الأنشطة والحضور)، بما فيها الأعضاء السابقون. دورٌ في النظام، مستقلّ عن مهمة «عميد الفوج».';

-- ---------- no direct access through Supabase's API ----------
ALTER TABLE public."JoinSettings"                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."JoinSubmission"              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."JoinApplication"             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."JoinApplicationStatusChange" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."JoinApplicationNote"         ENABLE ROW LEVEL SECURITY;
