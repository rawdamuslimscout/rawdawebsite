-- =====================================================================
-- Increment 9b: accepting a join application
-- (docs/platform/09-join-applications.md §3; decisions D109, D110).
-- An accepted application becomes a member in one transaction: the member
-- created («مسودّة», active) with the form's data, placed in the unit chosen
-- (suggested by the stage of their age on the joining day and the unit's
-- gender; the troop secretary may choose another) from the joining day; the
-- application «مقبول», linked to the member and to that placement. Then
-- «الاشتراك» is followed up (question 12 (أ)): not paid, or paid on a day,
-- with an optional note; no amount is held.
-- ADDITIVE: six columns on "JoinApplication" ("memberId",
-- "unitMembershipId", "feePaidOn", "feeNote", "feeUpdatedAt",
-- "feeUpdatedById"), their unique indexes and foreign keys (RESTRICT), two
-- CHECKs in place of 9a's «accepting comes with 9b», and the application's
-- row function replaced with the same rules plus these:
--   - «مقبول» if and only if a member is linked, with the placement made for
--     it: that member's, current, the member active; a member comes from one
--     application at most, and a placement too;
--   - accepting only from «قيد المتابعة» or «قائمة الانتظار» (taking a new
--     application comes first: someone answers for it);
--   - the member and the placement are set with the step, never changed
--     afterwards; an accepted application stays as sent (corrections go to
--     the member's file) and is never erased;
--   - the fee only on an accepted application, with its author, dated by the
--     database; the day paid neither in the future nor before 1900.
-- No permission changes: accepting needs applications.process, and
-- members.create, members.personal.write and placement.manage, all held by
-- the troop secretary (04 §6). No existing row changes.
-- Rollback (rehearsed), in one transaction, only while no application is
-- accepted (the CHECK then leaves no member linked and no fee): restore 9a's
-- rf_join_application_row() as written in 20261214220000_join_applications;
-- DROP the two CHECKs and the foreign keys, indexes and six columns; ADD
-- CONSTRAINT "JoinApplication_accepted_9b" CHECK ("status" <> 'ACCEPTED');
-- delete this migration's row from _prisma_migrations.
-- =====================================================================

ALTER TABLE "JoinApplication" ADD COLUMN "memberId" TEXT;
ALTER TABLE "JoinApplication" ADD COLUMN "unitMembershipId" TEXT;
ALTER TABLE "JoinApplication" ADD COLUMN "feePaidOn" DATE;
ALTER TABLE "JoinApplication" ADD COLUMN "feeNote" TEXT NOT NULL DEFAULT '';
ALTER TABLE "JoinApplication" ADD COLUMN "feeUpdatedAt" TIMESTAMP(3);
ALTER TABLE "JoinApplication" ADD COLUMN "feeUpdatedById" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "JoinApplication_memberId_key" ON "JoinApplication"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "JoinApplication_unitMembershipId_key" ON "JoinApplication"("unitMembershipId");

-- AddForeignKey
ALTER TABLE "JoinApplication" ADD CONSTRAINT "JoinApplication_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JoinApplication" ADD CONSTRAINT "JoinApplication_unitMembershipId_fkey" FOREIGN KEY ("unitMembershipId") REFERENCES "UnitMembership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =====================================================================
-- The rules (09 §5)
-- =====================================================================

ALTER TABLE "JoinApplication" DROP CONSTRAINT "JoinApplication_accepted_9b";
ALTER TABLE "JoinApplication" ADD CONSTRAINT "JoinApplication_accepted" CHECK (
  ("status" = 'ACCEPTED') = ("memberId" IS NOT NULL)
  AND ("memberId" IS NULL) = ("unitMembershipId" IS NULL));
ALTER TABLE "JoinApplication" ADD CONSTRAINT "JoinApplication_fee" CHECK (
  ("status" = 'ACCEPTED' OR ("feePaidOn" IS NULL AND "feeNote" = '' AND "feeUpdatedAt" IS NULL))
  AND ("feeUpdatedAt" IS NULL) = ("feeUpdatedById" IS NULL)
  AND char_length("feeNote") <= 300);

CREATE OR REPLACE FUNCTION rf_join_application_row() RETURNS trigger LANGUAGE plpgsql AS $$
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
       OR NEW."erasedAt" IS NOT NULL OR NEW."erasedById" IS NOT NULL
       OR NEW."memberId" IS NOT NULL OR NEW."unitMembershipId" IS NOT NULL
       OR NEW."feePaidOn" IS NOT NULL OR NEW."feeNote" <> '' OR NEW."feeUpdatedAt" IS NOT NULL
       OR NEW."feeUpdatedById" IS NOT NULL THEN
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
         (OLD."status" = 'NEW'
           AND NEW."status" IN ('IN_PROGRESS', 'WAITING', 'DECLINED', 'WITHDRAWN', 'DISCARDED'))
      OR (OLD."status" = 'IN_PROGRESS'
           AND NEW."status" IN ('WAITING', 'DECLINED', 'WITHDRAWN', 'DISCARDED', 'ACCEPTED'))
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
    -- Accepting: the member made for it, placed by this placement, both current.
    IF NEW."status" = 'ACCEPTED' AND NOT EXISTS (
         SELECT 1 FROM "UnitMembership" um JOIN "Member" m ON m."id" = um."memberId"
          WHERE um."id" = NEW."unitMembershipId" AND um."memberId" = NEW."memberId"
            AND um."endDate" IS NULL AND m."membershipStatus" = 'ACTIVE') THEN
      RAISE EXCEPTION 'RF_JOIN_ACCEPT_MEMBER' USING ERRCODE = '23514';
    END IF;
    NEW."statusChangedAt" := now() AT TIME ZONE 'UTC';
  ELSIF NEW."statusChangedAt" IS DISTINCT FROM OLD."statusChangedAt"
     OR NEW."statusChangedById" IS DISTINCT FROM OLD."statusChangedById"
     OR NEW."statusReason" <> OLD."statusReason" THEN
    -- The step's date, author and reason change with the step only.
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (JoinApplication)' USING ERRCODE = '23514';
  END IF;

  -- The member and the placement come with the step to «مقبول», and stay.
  IF (NEW."memberId" IS DISTINCT FROM OLD."memberId" OR NEW."unitMembershipId" IS DISTINCT FROM OLD."unitMembershipId")
     AND NOT (OLD."status" <> 'ACCEPTED' AND NEW."status" = 'ACCEPTED') THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (JoinApplication)' USING ERRCODE = '23514';
  END IF;

  -- «الاشتراك»: on an accepted application (the CHECK), with its author, dated by the database.
  IF ROW(NEW."feePaidOn", NEW."feeNote", NEW."feeUpdatedById") IS DISTINCT FROM ROW(OLD."feePaidOn", OLD."feeNote", OLD."feeUpdatedById")
     OR NEW."feeUpdatedAt" IS DISTINCT FROM OLD."feeUpdatedAt" THEN
    IF NEW."feeUpdatedById" IS NULL THEN
      RAISE EXCEPTION 'RF_JOIN_FEE_AUTHOR' USING ERRCODE = '23514';
    END IF;
    IF NEW."feePaidOn" IS NOT NULL AND (NEW."feePaidOn" > today OR NEW."feePaidOn" < DATE '1900-01-01') THEN
      RAISE EXCEPTION 'RF_JOIN_FEE_DATE' USING ERRCODE = '23514';
    END IF;
    NEW."feeUpdatedAt" := now() AT TIME ZONE 'UTC';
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
-- Replacing a function resets its settings: the search path again, as for every rf_ function.
ALTER FUNCTION rf_join_application_row() SET search_path = public, pg_temp;
