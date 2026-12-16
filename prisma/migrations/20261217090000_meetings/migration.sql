-- =====================================================================
-- Increment 12b2: the councils' meetings and their minutes, محاضر الجلسات
-- (docs/platform/12-offices.md §6, §19; decisions D115 questions 10 and 12,
-- D119). The troop's council, each unit's and the groups' meetings: the
-- secretary plans one, writes its minutes (or uploads them as a file, or
-- both) and closes them; the level's leader approves them. Then they are
-- frozen, and only their follow-up goes on.
-- ADDITIVE: 3 enums; 4 tables ("Meeting", "MeetingAttendance",
-- "MeetingLetter", "MeetingItem"), empty; 3 trigger functions. The registers'
-- files ("RegisterFile", "RegisterUpload", increment 12b1) may now belong to
-- a meeting instead of a letter: a new column each, "letterId" no longer
-- required, and their two trigger functions and the file's CHECK know both.
-- The letters' files keep every rule they had, and the site as it runs
-- before this increment's code goes on working.
-- Data, written to the audit log: the new permissions "meetings.read" (the
-- minutes of one's own level), "meetings.oversee" (those of the levels below
-- too), "meetings.manage" (the secretary's work in one's own level) and
-- "meetings.approve" (the leader's approval) for the roles of the offices
-- that have them, and those roles' descriptions where they still read as
-- shipped.
-- What the database holds to, whatever the code does:
--   - planned, being written, closed, approved: one step at a time; only
--     minutes closed and not yet approved go back;
--   - a number per body and year, given here once the meeting was held, one
--     after the other under a lock; only a body's first minutes may name
--     theirs, and correct it while they are the only ones;
--   - minutes are closed with something in them: a file, or a line;
--   - what is written changes only while the minutes are open; approved or
--     cancelled, nothing does; no minutes are deleted;
--   - the letters read are of the same level's incoming register, and an
--     activity created from a line is of the same level;
--   - a file may still be added once the minutes are approved (the signed
--     copy); those that were approved stay.
-- Rollback (rehearsed), in one transaction: delete the four permissions,
-- restore the descriptions, delete the meetings' files and uploads, put the
-- two file tables and functions back, drop the four tables, the functions
-- and the enums. What the troop loses by it: the minutes themselves, and the
-- link to their files (which stay in R2). Roll forward instead once they are
-- in use.
-- =====================================================================

-- ---------- tables ----------
CREATE TYPE "MeetingState" AS ENUM ('PLANNED', 'DRAFT', 'CLOSED', 'APPROVED');
CREATE TYPE "MeetingItemKind" AS ENUM ('TOPIC', 'DECISION', 'TASK', 'ACTIVITY');
CREATE TYPE "MeetingPresence" AS ENUM ('PRESENT', 'EXCUSED', 'ABSENT');

CREATE TABLE "Meeting" (
    "id" TEXT NOT NULL,
    "level" "PositionLevel" NOT NULL,
    "unitId" TEXT,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "groupId" TEXT,
    "state" "MeetingState" NOT NULL DEFAULT 'PLANNED',
    "date" DATE NOT NULL,
    "year" INTEGER NOT NULL,
    "number" INTEGER,
    "hijriOffset" INTEGER NOT NULL DEFAULT 0,
    "startTime" TEXT NOT NULL DEFAULT '',
    "endTime" TEXT NOT NULL DEFAULT '',
    "location" TEXT NOT NULL DEFAULT '',
    "chair" TEXT NOT NULL DEFAULT '',
    "guests" TEXT NOT NULL DEFAULT '',
    "previousRead" BOOLEAN NOT NULL DEFAULT false,
    "previousRemarks" TEXT NOT NULL DEFAULT '',
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "returnedAt" TIMESTAMP(3),
    "returnedById" TEXT,
    "returnNote" TEXT NOT NULL DEFAULT '',
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Meeting_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MeetingAttendance" (
    "id" TEXT NOT NULL,
    "meetingId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "office" TEXT NOT NULL DEFAULT '',
    "order" INTEGER NOT NULL DEFAULT 0,
    "presence" "MeetingPresence" NOT NULL,

    CONSTRAINT "MeetingAttendance_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MeetingLetter" (
    "meetingId" TEXT NOT NULL,
    "letterId" TEXT NOT NULL,

    CONSTRAINT "MeetingLetter_pkey" PRIMARY KEY ("meetingId","letterId")
);

CREATE TABLE "MeetingItem" (
    "id" TEXT NOT NULL,
    "meetingId" TEXT NOT NULL,
    "kind" "MeetingItemKind" NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "text" TEXT NOT NULL,
    "assignee" TEXT NOT NULL DEFAULT '',
    "dueDate" DATE,
    "location" TEXT NOT NULL DEFAULT '',
    "followUp" BOOLEAN NOT NULL DEFAULT false,
    "doneOn" DATE,
    "doneNote" TEXT NOT NULL DEFAULT '',
    "doneAt" TIMESTAMP(3),
    "doneById" TEXT,
    "activityId" TEXT,

    CONSTRAINT "MeetingItem_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "RegisterFile"
  ADD COLUMN "meetingId" TEXT,
  ALTER COLUMN "letterId" DROP NOT NULL;
ALTER TABLE "RegisterUpload"
  ADD COLUMN "meetingId" TEXT,
  ALTER COLUMN "letterId" DROP NOT NULL;

CREATE INDEX "Meeting_unitId_year_idx" ON "Meeting"("unitId", "year");
CREATE INDEX "Meeting_groupId_year_idx" ON "Meeting"("groupId", "year");
CREATE INDEX "MeetingAttendance_memberId_idx" ON "MeetingAttendance"("memberId");
CREATE UNIQUE INDEX "MeetingAttendance_meetingId_memberId_key" ON "MeetingAttendance"("meetingId", "memberId");
CREATE INDEX "MeetingLetter_letterId_idx" ON "MeetingLetter"("letterId");
CREATE UNIQUE INDEX "MeetingItem_activityId_key" ON "MeetingItem"("activityId");
CREATE INDEX "MeetingItem_meetingId_order_idx" ON "MeetingItem"("meetingId", "order");
CREATE INDEX "RegisterFile_meetingId_idx" ON "RegisterFile"("meetingId");
CREATE INDEX "RegisterUpload_meetingId_idx" ON "RegisterUpload"("meetingId");

ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_groupId_unitId_fkey" FOREIGN KEY ("groupId", "unitId") REFERENCES "ScoutGroup"("id", "unitId") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "MeetingAttendance" ADD CONSTRAINT "MeetingAttendance_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MeetingAttendance" ADD CONSTRAINT "MeetingAttendance_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MeetingLetter" ADD CONSTRAINT "MeetingLetter_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MeetingLetter" ADD CONSTRAINT "MeetingLetter_letterId_fkey" FOREIGN KEY ("letterId") REFERENCES "Letter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MeetingItem" ADD CONSTRAINT "MeetingItem_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MeetingItem" ADD CONSTRAINT "MeetingItem_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "ScoutingActivity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RegisterFile" ADD CONSTRAINT "RegisterFile_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RegisterUpload" ADD CONSTRAINT "RegisterUpload_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------- the meetings ----------
-- A number once per body and year.
CREATE UNIQUE INDEX "Meeting_number_unique"
  ON "Meeting" (COALESCE("groupId", "unitId", ''), "year", "number") WHERE "number" IS NOT NULL;

ALTER TABLE "Meeting"
  ADD CONSTRAINT "Meeting_unit_kind" CHECK ("unitKind" = 'unit'),
  ADD CONSTRAINT "Meeting_place_shape" CHECK (
       ("level" = 'TROOP' AND "unitId" IS NULL     AND "groupId" IS NULL)
    OR ("level" = 'UNIT'  AND "unitId" IS NOT NULL AND "groupId" IS NULL)
    OR ("level" = 'GROUP' AND "unitId" IS NOT NULL AND "groupId" IS NOT NULL)),
  -- No number before the meeting was held. COALESCE: a CHECK that comes out NULL would let the row through.
  ADD CONSTRAINT "Meeting_numbers" CHECK (
    "year" = EXTRACT(YEAR FROM "date") AND (("state" = 'PLANNED') = ("number" IS NULL)) AND COALESCE("number" > 0, true)),
  ADD CONSTRAINT "Meeting_hijri" CHECK ("hijriOffset" BETWEEN -1 AND 1),
  ADD CONSTRAINT "Meeting_times" CHECK (
    "startTime" ~ '^(([01][0-9]|2[0-3]):[0-5][0-9])?$' AND "endTime" ~ '^(([01][0-9]|2[0-3]):[0-5][0-9])?$'),
  ADD CONSTRAINT "Meeting_lengths" CHECK (
    char_length("location") <= 200 AND char_length("chair") <= 200 AND char_length("guests") <= 1000
    AND char_length("previousRemarks") <= 2000 AND char_length("returnNote") <= 1000 AND char_length("cancelReason") <= 500),
  ADD CONSTRAINT "Meeting_previous" CHECK ("previousRead" OR "previousRemarks" = ''),
  ADD CONSTRAINT "Meeting_closed" CHECK (
    (("state" IN ('CLOSED', 'APPROVED')) = ("closedAt" IS NOT NULL)) AND (("closedAt" IS NULL) = ("closedById" IS NULL))),
  ADD CONSTRAINT "Meeting_approved" CHECK (
    (("state" = 'APPROVED') = ("approvedAt" IS NOT NULL)) AND (("approvedAt" IS NULL) = ("approvedById" IS NULL))),
  ADD CONSTRAINT "Meeting_returned" CHECK (
       ("returnedAt" IS NULL     AND "returnedById" IS NULL AND "returnNote" = '')
    OR ("returnedAt" IS NOT NULL AND "returnedById" IS NOT NULL AND btrim("returnNote") <> '' AND "state" = 'DRAFT')),
  ADD CONSTRAINT "Meeting_cancelled" CHECK (
       ("cancelledAt" IS NULL     AND "cancelledById" IS NULL AND "cancelReason" = '')
    OR ("cancelledAt" IS NOT NULL AND "cancelledById" IS NOT NULL AND btrim("cancelReason") <> '' AND "state" IN ('PLANNED', 'DRAFT')));

CREATE FUNCTION rf_meeting_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  others RECORD;
  now_utc timestamp(3) := clock_timestamp() AT TIME ZONE 'UTC';
  step text := '';
  numbered boolean := false;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW."state" NOT IN ('PLANNED', 'DRAFT') OR NEW."cancelledAt" IS NOT NULL OR NEW."returnedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_MEETING_STARTS_OPEN' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM "ScoutGroup" WHERE "id" = NEW."groupId" AND NOT "isActive") THEN
      RAISE EXCEPTION 'RF_MEETING_GROUP_ARCHIVED' USING ERRCODE = '23514';
    END IF;
    NEW."createdAt" := now_utc;
    numbered := NEW."state" = 'DRAFT';
  ELSE
    IF OLD."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_MEETING_CANCELLED' USING ERRCODE = '23514';
    END IF;
    IF OLD."state" = 'APPROVED' THEN
      RAISE EXCEPTION 'RF_MEETING_APPROVED' USING ERRCODE = '23514';
    END IF;
    IF (NEW."id", NEW."level", NEW."unitId", NEW."groupId", NEW."createdById", NEW."createdAt")
       IS DISTINCT FROM (OLD."id", OLD."level", OLD."unitId", OLD."groupId", OLD."createdById", OLD."createdAt") THEN
      RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
    END IF;
    -- One step at a time.
    IF NEW."state" <> OLD."state" THEN
      step := OLD."state"::text || '>' || NEW."state"::text;
      IF step NOT IN ('PLANNED>DRAFT', 'DRAFT>CLOSED', 'CLOSED>DRAFT', 'CLOSED>APPROVED') THEN
        RAISE EXCEPTION 'RF_MEETING_STEP (%)', step USING ERRCODE = '23514';
      END IF;
    ELSIF (NEW."closedAt", NEW."closedById", NEW."approvedAt", NEW."approvedById", NEW."returnedAt", NEW."returnedById", NEW."returnNote")
          IS DISTINCT FROM
          (OLD."closedAt", OLD."closedById", OLD."approvedAt", OLD."approvedById", OLD."returnedAt", OLD."returnedById", OLD."returnNote") THEN
      RAISE EXCEPTION 'RF_MEETING_STEP (%)', OLD."state" USING ERRCODE = '23514';
    END IF;
    -- Closed, they wait as they are: reopened first, or approved.
    IF OLD."state" = 'CLOSED'
       AND (NEW."cancelledAt" IS NOT NULL
            OR (NEW."date", NEW."number", NEW."hijriOffset", NEW."startTime", NEW."endTime", NEW."location", NEW."chair", NEW."guests",
                NEW."previousRead", NEW."previousRemarks")
               IS DISTINCT FROM
               (OLD."date", OLD."number", OLD."hijriOffset", OLD."startTime", OLD."endTime", OLD."location", OLD."chair", OLD."guests",
                OLD."previousRead", OLD."previousRemarks")) THEN
      RAISE EXCEPTION 'RF_MEETING_CLOSED' USING ERRCODE = '23514';
    END IF;
    -- Its number belongs to the year it was given in.
    IF OLD."number" IS NOT NULL AND EXTRACT(YEAR FROM NEW."date") <> OLD."year" THEN
      RAISE EXCEPTION 'RF_MEETING_YEAR_FIXED' USING ERRCODE = '23514';
    END IF;
    numbered := NEW."state" <> 'PLANNED' AND (step = 'PLANNED>DRAFT' OR NEW."number" IS DISTINCT FROM OLD."number");

    IF step = 'DRAFT>CLOSED' THEN
      IF NOT EXISTS (SELECT 1 FROM "MeetingItem" WHERE "meetingId" = OLD."id")
         AND NOT EXISTS (SELECT 1 FROM "RegisterFile" WHERE "meetingId" = OLD."id" AND "withdrawnAt" IS NULL) THEN
        RAISE EXCEPTION 'RF_MEETING_EMPTY' USING ERRCODE = '23514';
      END IF;
      NEW."closedAt" := now_utc;
      NEW."returnedAt" := NULL;
      NEW."returnedById" := NULL;
      NEW."returnNote" := '';
    ELSIF step = 'CLOSED>DRAFT' THEN
      NEW."closedAt" := NULL;
      NEW."closedById" := NULL;
      NEW."returnedAt" := CASE WHEN NEW."returnedById" IS NOT NULL THEN now_utc END;
    ELSIF step = 'CLOSED>APPROVED' THEN
      NEW."approvedAt" := now_utc;
      NEW."closedAt" := OLD."closedAt";
      NEW."closedById" := OLD."closedById";
    END IF;
    IF NEW."cancelledAt" IS NOT NULL THEN
      NEW."cancelledAt" := now_utc;
    END IF;
  END IF;

  NEW."year" := EXTRACT(YEAR FROM NEW."date");
  IF NEW."state" = 'PLANNED' THEN
    NEW."number" := NULL;
  ELSIF NEW."date" > (now() AT TIME ZONE 'Asia/Beirut')::date THEN
    RAISE EXCEPTION 'RF_MEETING_FUTURE' USING ERRCODE = '23514';
  END IF;

  -- The number, last: nothing but minutes that are being saved takes one.
  IF numbered THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('rf_meetings:' || COALESCE(NEW."groupId", NEW."unitId", ''), 0));
    SELECT count(*) AS meetings, max("number") FILTER (WHERE "year" = NEW."year") AS number INTO others
      FROM "Meeting"
     WHERE "number" IS NOT NULL AND COALESCE("groupId", "unitId", '') = COALESCE(NEW."groupId", NEW."unitId", '') AND "id" <> NEW."id";
    IF TG_OP = 'UPDATE' AND OLD."number" IS NOT NULL THEN
      IF others.meetings > 0 THEN
        RAISE EXCEPTION 'RF_MEETING_NUMBER_FIXED' USING ERRCODE = '23514';
      END IF;
    ELSIF others.meetings = 0 THEN
      -- The body's first minutes: 1, or where the paper register stopped.
      NEW."number" := COALESCE(NEW."number", 1);
    ELSE
      NEW."number" := COALESCE(others.number, 0) + 1;
    END IF;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_meeting_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_meeting_guard BEFORE INSERT OR UPDATE OR DELETE ON "Meeting"
  FOR EACH ROW EXECUTE FUNCTION rf_meeting_guard();

-- ---------- who was there, and the letters read ----------
ALTER TABLE "MeetingAttendance"
  ADD CONSTRAINT "MeetingAttendance_text" CHECK (btrim("name") <> '' AND char_length("name") <= 200 AND char_length("office") <= 300);

-- Changed only while the minutes are being written.
CREATE FUNCTION rf_meeting_part_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  m RECORD;
  l RECORD;
  of_meeting text;
BEGIN
  of_meeting := CASE WHEN TG_OP = 'DELETE' THEN OLD."meetingId" ELSE NEW."meetingId" END;
  -- Locked: minutes being closed at the same moment wait, or are seen.
  SELECT * INTO m FROM "Meeting" WHERE "id" = of_meeting FOR NO KEY UPDATE;
  IF FOUND THEN
    IF m."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_MEETING_CANCELLED' USING ERRCODE = '23514';
    ELSIF m."state" = 'PLANNED' THEN
      RAISE EXCEPTION 'RF_MEETING_NOT_HELD' USING ERRCODE = '23514';
    ELSIF m."state" = 'CLOSED' THEN
      RAISE EXCEPTION 'RF_MEETING_CLOSED' USING ERRCODE = '23514';
    ELSIF m."state" = 'APPROVED' THEN
      RAISE EXCEPTION 'RF_MEETING_APPROVED' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."meetingId" <> OLD."meetingId" THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_TABLE_NAME = 'MeetingLetter' THEN
    SELECT * INTO l FROM "Letter" WHERE "id" = NEW."letterId";
    IF FOUND AND (l."direction" <> 'INCOMING' OR l."cancelledAt" IS NOT NULL
       OR (l."level", l."unitId", l."groupId") IS DISTINCT FROM (m."level", m."unitId", m."groupId")) THEN
      RAISE EXCEPTION 'RF_MEETING_LETTER' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_meeting_part_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_meeting_part_guard BEFORE INSERT OR UPDATE OR DELETE ON "MeetingAttendance"
  FOR EACH ROW EXECUTE FUNCTION rf_meeting_part_guard();
CREATE TRIGGER rf_meeting_part_guard BEFORE INSERT OR UPDATE OR DELETE ON "MeetingLetter"
  FOR EACH ROW EXECUTE FUNCTION rf_meeting_part_guard();

-- ---------- the lines: topics, decisions, tasks, planned activities ----------
ALTER TABLE "MeetingItem"
  ADD CONSTRAINT "MeetingItem_text" CHECK (
    btrim("text") <> '' AND char_length("text") <= 2000 AND char_length("assignee") <= 200 AND char_length("location") <= 200
    AND char_length("doneNote") <= 1000),
  ADD CONSTRAINT "MeetingItem_shape" CHECK (COALESCE(CASE "kind"
    WHEN 'TOPIC'    THEN "assignee" = '' AND "dueDate" IS NULL AND "location" = '' AND NOT "followUp" AND "activityId" IS NULL
    WHEN 'DECISION' THEN "location" = '' AND "activityId" IS NULL
    WHEN 'TASK'     THEN "location" = '' AND "activityId" IS NULL AND "followUp"
    WHEN 'ACTIVITY' THEN "assignee" = '' AND NOT "followUp"
  END, false)),
  ADD CONSTRAINT "MeetingItem_done" CHECK (
       ("doneOn" IS NULL     AND "doneNote" = '' AND "doneAt" IS NULL AND "doneById" IS NULL)
    OR ("doneOn" IS NOT NULL AND "doneAt" IS NOT NULL AND "doneById" IS NOT NULL AND "followUp"));

-- What a line says changes while the minutes are open; what became of it, once they are closed.
CREATE FUNCTION rf_meeting_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  m RECORD;
  a RECORD;
  of_meeting text;
  written boolean := true;
  followed boolean := false;
BEGIN
  of_meeting := CASE WHEN TG_OP = 'DELETE' THEN OLD."meetingId" ELSE NEW."meetingId" END;
  -- Not found: the foreign key says so.
  SELECT * INTO m FROM "Meeting" WHERE "id" = of_meeting FOR NO KEY UPDATE;
  IF m."cancelledAt" IS NOT NULL THEN
    RAISE EXCEPTION 'RF_MEETING_CANCELLED' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW."id", NEW."meetingId", NEW."kind", NEW."order") IS DISTINCT FROM (OLD."id", OLD."meetingId", OLD."kind", OLD."order") THEN
      RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
    END IF;
    written := (NEW."text", NEW."assignee", NEW."dueDate", NEW."location", NEW."followUp")
               IS DISTINCT FROM (OLD."text", OLD."assignee", OLD."dueDate", OLD."location", OLD."followUp");
    followed := (NEW."doneOn", NEW."doneNote", NEW."doneAt", NEW."doneById", NEW."activityId")
                IS DISTINCT FROM (OLD."doneOn", OLD."doneNote", OLD."doneAt", OLD."doneById", OLD."activityId");
  END IF;

  IF written AND m."state" = 'CLOSED' THEN
    RAISE EXCEPTION 'RF_MEETING_CLOSED' USING ERRCODE = '23514';
  ELSIF written AND m."state" = 'APPROVED' THEN
    RAISE EXCEPTION 'RF_MEETING_APPROVED' USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'DELETE' THEN
    -- Minutes that were closed, then reopened: what was already followed up stays.
    IF OLD."doneOn" IS NOT NULL OR OLD."activityId" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_MEETING_ITEM_FOLLOWED' USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- Before the meeting, only what it is called for.
    IF m."state" = 'PLANNED' AND NEW."kind" <> 'TOPIC' THEN
      RAISE EXCEPTION 'RF_MEETING_NOT_HELD' USING ERRCODE = '23514';
    END IF;
    IF NEW."doneOn" IS NOT NULL OR NEW."activityId" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_MEETING_STILL_OPEN' USING ERRCODE = '23514';
    END IF;
    NEW."order" := COALESCE((SELECT max("order") FROM "MeetingItem" WHERE "meetingId" = NEW."meetingId"), 0) + 1;
    RETURN NEW;
  END IF;

  IF followed THEN
    IF m."state" NOT IN ('CLOSED', 'APPROVED') THEN
      RAISE EXCEPTION 'RF_MEETING_STILL_OPEN' USING ERRCODE = '23514';
    END IF;
    IF NEW."doneOn" IS NOT NULL THEN
      IF NEW."doneOn" < m."date" OR NEW."doneOn" > (now() AT TIME ZONE 'Asia/Beirut')::date THEN
        RAISE EXCEPTION 'RF_MEETING_DONE_DATE' USING ERRCODE = '23514';
      END IF;
      NEW."doneAt" := clock_timestamp() AT TIME ZONE 'UTC';
    END IF;
    IF NEW."activityId" IS DISTINCT FROM OLD."activityId" THEN
      IF OLD."activityId" IS NOT NULL THEN
        RAISE EXCEPTION 'RF_MEETING_ACTIVITY_CREATED' USING ERRCODE = '23514';
      END IF;
      SELECT * INTO a FROM "ScoutingActivity" WHERE "id" = NEW."activityId";
      IF FOUND AND (a."level"::text, a."unitId", a."groupId") IS DISTINCT FROM (m."level"::text, m."unitId", m."groupId") THEN
        RAISE EXCEPTION 'RF_MEETING_ACTIVITY_ELSEWHERE' USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_meeting_item_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_meeting_item_guard BEFORE INSERT OR UPDATE OR DELETE ON "MeetingItem"
  FOR EACH ROW EXECUTE FUNCTION rf_meeting_item_guard();

-- ---------- the files: a letter's, or a meeting's ----------
CREATE UNIQUE INDEX "RegisterFile_once_in_meeting"
  ON "RegisterFile" ("meetingId", "sha256") WHERE "withdrawnAt" IS NULL;
ALTER TABLE "RegisterFile"
  DROP CONSTRAINT "RegisterFile_file",
  ADD CONSTRAINT "RegisterFile_owner" CHECK (num_nonnulls("letterId", "meetingId") = 1),
  ADD CONSTRAINT "RegisterFile_file" CHECK (
    "storageKey" LIKE CASE WHEN "letterId" IS NOT NULL THEN 'letters/%' ELSE 'meetings/%' END
    AND btrim("originalName") <> '' AND char_length("originalName") <= 255
    AND "mimeType" IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
    AND "sizeBytes" BETWEEN 1 AND 10485760 AND "sha256" ~ '^[0-9a-f]{64}$');
ALTER TABLE "RegisterUpload"
  ADD CONSTRAINT "RegisterUpload_owner" CHECK (num_nonnulls("letterId", "meetingId") = 1);

-- As in 12b1, and a meeting's files follow its minutes. Replacing a function drops its settings: set again below.
CREATE OR REPLACE FUNCTION rf_register_file_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  l RECORD;
  m RECORD;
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
  IF TG_OP = 'INSERT' THEN
    IF NEW."withdrawnAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_REGISTER_FILE_FIXED' USING ERRCODE = '23514';
    END IF;
    IF (SELECT count(*) FROM "RegisterFile"
         WHERE ("letterId" = NEW."letterId" OR "meetingId" = NEW."meetingId") AND "withdrawnAt" IS NULL) >= 10 THEN
      RAISE EXCEPTION 'RF_REGISTER_FILES_FULL' USING ERRCODE = '23514';
    END IF;
    NEW."uploadedAt" := now_utc;
    RETURN NEW;
  END IF;
  -- Withdrawing it, once, is the only change.
  IF OLD."withdrawnAt" IS NOT NULL OR NEW."withdrawnAt" IS NULL
     OR (NEW."id", NEW."letterId", NEW."meetingId", NEW."storageKey", NEW."originalName", NEW."mimeType", NEW."sizeBytes", NEW."sha256", NEW."uploadedById", NEW."uploadedAt")
        IS DISTINCT FROM
        (OLD."id", OLD."letterId", OLD."meetingId", OLD."storageKey", OLD."originalName", OLD."mimeType", OLD."sizeBytes", OLD."sha256", OLD."uploadedById", OLD."uploadedAt") THEN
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
  IF (NEW."id", NEW."letterId", NEW."meetingId", NEW."incomingKey", NEW."originalName", NEW."mimeType", NEW."sizeBytes", NEW."createdById", NEW."createdAt", NEW."expiresAt")
     IS DISTINCT FROM
     (OLD."id", OLD."letterId", OLD."meetingId", OLD."incomingKey", OLD."originalName", OLD."mimeType", OLD."sizeBytes", OLD."createdById", OLD."createdAt", OLD."expiresAt") THEN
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
    IF FOUND AND (f."letterId", f."meetingId", f."originalName", f."mimeType", f."sizeBytes", f."uploadedById")
                 IS DISTINCT FROM (NEW."letterId", NEW."meetingId", NEW."originalName", NEW."mimeType", NEW."sizeBytes", NEW."createdById") THEN
      RAISE EXCEPTION 'RF_UPLOAD_MISMATCH' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_register_upload_guard() SET search_path = public, pg_temp;

-- ---------- who reads, writes and approves the minutes (questions 10 and 12) ----------
-- A body's minutes are read by those who sit in it: its leader, its offices
-- and its council members; every level's by the troop leader (and the deputy,
-- who reads what the leader reads) and the troop's secretary. A level's
-- secretary writes them; its leader approves them.
WITH added AS (
  INSERT INTO "RolePermission" ("roleId", "permission") VALUES
    ('role_troop_leader',         'meetings.read'),
    ('role_troop_leader',         'meetings.oversee'),
    ('role_troop_leader',         'meetings.approve'),
    ('role_deputy_troop_leader',  'meetings.read'),
    ('role_deputy_troop_leader',  'meetings.oversee'),
    ('role_troop_secretary',      'meetings.read'),
    ('role_troop_secretary',      'meetings.oversee'),
    ('role_troop_secretary',      'meetings.manage'),
    ('role_training_leader',      'meetings.read'),
    ('role_troop_treasurer',      'meetings.read'),
    ('role_troop_quartermaster',  'meetings.read'),
    ('role_troop_council_member', 'meetings.read'),
    ('role_unit_leader',          'meetings.read'),
    ('role_unit_leader',          'meetings.approve'),
    ('role_unit_secretary',       'meetings.read'),
    ('role_unit_secretary',       'meetings.manage'),
    ('role_unit_assistant',       'meetings.read'),
    ('role_unit_treasurer',       'meetings.read'),
    ('role_unit_quartermaster',   'meetings.read'),
    ('role_unit_council_member',  'meetings.read'),
    ('role_group_leader',         'meetings.read'),
    ('role_group_leader',         'meetings.approve'),
    ('role_group_secretary',      'meetings.read'),
    ('role_group_secretary',      'meetings.manage'),
    ('role_group_treasurer',      'meetings.read'),
    ('role_group_quartermaster',  'meetings.read')
  ON CONFLICT DO NOTHING
  RETURNING "roleId", "permission"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d119_' || gen_random_uuid()::text, 'role.permissions', NULL, 'role', r."id",
       json_build_object('key', r."key", 'added', string_agg(a."permission", ',' ORDER BY a."permission"),
                         'by', 'migration 20261217090000_meetings')::text
  FROM added a JOIN "Role" r ON r."id" = a."roleId"
 GROUP BY r."id", r."key";

UPDATE "Role" r SET "description" = v.now
  FROM (VALUES
    ('role_troop_leader',
     'كلّ الصلاحيات ما عدا الصحية وعمل أمانة السرّ (السجلّ الكشفي، الأنشطة والحضور، شارات الأعضاء، معالجة طلبات الانتساب، تسجيل الصادر والوارد)، بما فيها الأعضاء السابقون والاطّلاع على طلبات الانتساب وعلى الصادر والوارد في المستويات كلّها، وضبط صلاحيات مهامّ الفوج.',
     'كلّ الصلاحيات ما عدا الصحية وعمل أمانة السرّ (السجلّ الكشفي، الأنشطة والحضور، شارات الأعضاء، معالجة طلبات الانتساب، تسجيل الصادر والوارد، كتابة المحاضر)، بما فيها الأعضاء السابقون والاطّلاع على طلبات الانتساب وعلى الصادر والوارد والمحاضر في المستويات كلّها، واعتماد محاضر مجلس الفوج، وضبط صلاحيات مهامّ الفوج.'),
    ('role_troop_secretary',
     'سجلّ الأعضاء كلّه، والبيانات الصحية اطّلاعًا وتعديلًا، وجهات الاتصال في الطوارئ للفوج كلّه، والأعضاء السابقون، وأنشطة الفوج، وشارات الأعضاء، وطلبات الانتساب، وتنزيل التقارير، وصادر الفوج ووارده، والاطّلاع على الصادر والوارد في المستويات كلّها.',
     'سجلّ الأعضاء كلّه، والبيانات الصحية اطّلاعًا وتعديلًا، وجهات الاتصال في الطوارئ للفوج كلّه، والأعضاء السابقون، وأنشطة الفوج، وشارات الأعضاء، وطلبات الانتساب، وتنزيل التقارير، وصادر الفوج ووارده ومحاضر مجلسه، والاطّلاع على الصادر والوارد والمحاضر في المستويات كلّها.'),
    ('role_training_leader',
     'البيانات العامة لأعضاء الفوج، وتسجيل الدورات والدراسات ومن شارك فيها. يضبطه عميد الفوج في «صلاحيات المهامّ».',
     'البيانات العامة لأعضاء الفوج، وتسجيل الدورات والدراسات ومن شارك فيها، والاطّلاع على محاضر مجلس الفوج. يضبطه عميد الفوج في «صلاحيات المهامّ».'),
    ('role_troop_treasurer',
     'صندوق الفوج (يُضاف مع قسم الصندوق)، والاطّلاع على صادر الفوج ووارده. يضبطه عميد الفوج في «صلاحيات المهامّ».',
     'صندوق الفوج (يُضاف مع قسم الصندوق)، والاطّلاع على صادر الفوج ووارده ومحاضر مجلسه. يضبطه عميد الفوج في «صلاحيات المهامّ».'),
    ('role_troop_quartermaster',
     'تجهيزات الفوج (تُضاف مع قسم التجهيزات)، والاطّلاع على صادر الفوج ووارده. يضبطه عميد الفوج في «صلاحيات المهامّ».',
     'تجهيزات الفوج (تُضاف مع قسم التجهيزات)، والاطّلاع على صادر الفوج ووارده ومحاضر مجلسه. يضبطه عميد الفوج في «صلاحيات المهامّ».'),
    ('role_troop_council_member',
     'محاضر مجلس الفوج وحدها (تُضاف مع قسم المحاضر).',
     'الاطّلاع على محاضر مجلس الفوج وحدها.'),
    ('role_unit_leader',
     'لأعضاء وحدته: البيانات العامة والشخصية والصحية، مهامّ الوحدة، الانتساب والتكليفات داخل الوحدة، والاطّلاع على صادر الوحدة وواردها.',
     'لأعضاء وحدته: البيانات العامة والشخصية والصحية، مهامّ الوحدة، الانتساب والتكليفات داخل الوحدة، والاطّلاع على صادر الوحدة وواردها، واعتماد محاضر مجلسها.'),
    ('role_unit_secretary',
     'لوحدته ومجموعاتها: إنشاء الأنشطة وتعديلها وإلغاؤها، وتسجيل الحضور، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية. ويقترح تعديل بياناتهم الصحية حين يسمح بذلك أمين سرّ الفوج، ولا يسري التعديل إلّا بموافقته. ويسجّل صادر الوحدة وواردها.',
     'لوحدته ومجموعاتها: إنشاء الأنشطة وتعديلها وإلغاؤها، وتسجيل الحضور، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية. ويقترح تعديل بياناتهم الصحية حين يسمح بذلك أمين سرّ الفوج، ولا يسري التعديل إلّا بموافقته. ويسجّل صادر الوحدة وواردها ومحاضر مجلسها.'),
    ('role_unit_assistant',
     'المعاون والمساعد والعريف الأوّل: البيانات العامة والشخصية لأعضاء وحدتهم وحضورها. يضبطه قائد الوحدة في «صلاحيات المهامّ».',
     'المعاون والمساعد والعريف الأوّل: البيانات العامة والشخصية لأعضاء وحدتهم وحضورها، والاطّلاع على محاضر مجلسها. يضبطه قائد الوحدة في «صلاحيات المهامّ».'),
    ('role_unit_treasurer',
     'صندوق الوحدة (يُضاف مع قسم الصندوق)، والاطّلاع على صادر الوحدة وواردها. يضبطه قائد الوحدة في «صلاحيات المهامّ».',
     'صندوق الوحدة (يُضاف مع قسم الصندوق)، والاطّلاع على صادر الوحدة وواردها ومحاضر مجلسها. يضبطه قائد الوحدة في «صلاحيات المهامّ».'),
    ('role_unit_quartermaster',
     'تجهيزات الوحدة (تُضاف مع قسم التجهيزات)، والاطّلاع على صادر الوحدة وواردها. يضبطه قائد الوحدة في «صلاحيات المهامّ».',
     'تجهيزات الوحدة (تُضاف مع قسم التجهيزات)، والاطّلاع على صادر الوحدة وواردها ومحاضر مجلسها. يضبطه قائد الوحدة في «صلاحيات المهامّ».'),
    ('role_unit_council_member',
     'محاضر مجلس الوحدة وحدها (تُضاف مع قسم المحاضر).',
     'الاطّلاع على محاضر مجلس الوحدة وحدها.'),
    ('role_group_leader',
     'لأعضاء مجموعته: البيانات العامة. ويطّلع على صادر المجموعة وواردها. الأنشطة والحضور والكتب يسجّلها أمناء السرّ.',
     'لأعضاء مجموعته: البيانات العامة. ويطّلع على صادر المجموعة وواردها، ويعتمد محاضر اجتماعاتها. الأنشطة والحضور والكتب والمحاضر يسجّلها أمناء السرّ.'),
    ('role_group_secretary',
     'لمجموعته: إنشاء أنشطتها وتعديلها وإلغاؤها، وتسجيل الحضور، وصادر المجموعة وواردها، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية.',
     'لمجموعته: إنشاء أنشطتها وتعديلها وإلغاؤها، وتسجيل الحضور، وصادر المجموعة وواردها ومحاضر اجتماعاتها، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية.'),
    ('role_group_treasurer',
     'صندوق المجموعة (يُضاف مع قسم الصندوق)، والاطّلاع على صادر المجموعة وواردها. يضبطه قائدها في «صلاحيات المهامّ».',
     'صندوق المجموعة (يُضاف مع قسم الصندوق)، والاطّلاع على صادر المجموعة وواردها ومحاضر اجتماعاتها. يضبطه قائدها في «صلاحيات المهامّ».'),
    ('role_group_quartermaster',
     'تجهيزات المجموعة (تُضاف مع قسم التجهيزات)، والاطّلاع على صادر المجموعة وواردها. يضبطه قائدها في «صلاحيات المهامّ».',
     'تجهيزات المجموعة (تُضاف مع قسم التجهيزات)، والاطّلاع على صادر المجموعة وواردها ومحاضر اجتماعاتها. يضبطه قائدها في «صلاحيات المهامّ».')
  ) AS v (role, shipped, now)
 WHERE r."id" = v.role AND r."description" = v.shipped;

-- ---------- no direct access through Supabase's API ----------
ALTER TABLE public."Meeting"           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."MeetingAttendance" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."MeetingLetter"     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."MeetingItem"       ENABLE ROW LEVEL SECURITY;
