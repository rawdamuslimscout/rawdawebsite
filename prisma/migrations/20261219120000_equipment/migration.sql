-- =====================================================================
-- Increment 12d: equipment, أمانة التجهيزات
-- (docs/platform/12-offices.md §5, §8, §23; decisions D115 question 18, D124).
-- The troop, each unit and each group keep a store: its lines (سجلّ
-- الممتلكات), what leaves them, its loans (سجلّ الإعارة) and its stocktakes
-- (الجرد), the month's report.
-- ADDITIVE: 5 enums; 6 tables ("EquipmentItem", "EquipmentMovement",
-- "EquipmentLoan", "EquipmentLoanItem", "EquipmentStocktake",
-- "EquipmentStocktakeLine"), empty; their guards. Nothing that exists changes.
-- Data, written to the audit log: the new permissions "equipment.read" (the
-- store of one's own level), "equipment.oversee" (those of the levels below
-- too) and "equipment.manage" (keeping one's own level's store) for the roles
-- that have them, and those roles' descriptions where they still read as
-- shipped.
-- What the database holds to, whatever the code does:
--   - a store's lines and loans are numbered here, one after the other, under
--     a lock per store; only a store's first line may name its own number (a
--     paper register goes on), and correct it while it is the only one;
--   - what a line holds is computed: what it came with, less what left it,
--     what a loan didn't bring back and what a stocktake didn't find; nothing
--     leaves it, nor is lent from it, beyond what it holds and isn't lent;
--   - a line's day, quantity and condition never change: a change of
--     condition makes a new line of the same items, and so does a move to
--     another store, both with the original's details;
--   - nothing is deleted; a line, a movement or a loan is cancelled with a
--     reason, only while nothing depends on it and not if a stocktake saw it;
--     a line made by a movement is cancelled with it, and only so;
--   - a loan's lines are of its store; each is returned once, with how many
--     came back (the rest is lost) and in what condition;
--   - a stocktake is recorded on its day, one a day, never changed; it counts
--     every line the store holds, each against what the database counts; a
--     change of condition it finds is never cancelled;
--   - nothing is dated after today, nor before the store's last stocktake;
--   - an archived group's store takes nothing new.
-- Rollback (rehearsed), in one transaction, refused once a store has a line,
-- a loan or a stocktake: delete the three permissions, restore the
-- descriptions, drop the tables, the functions and the enums. Roll forward
-- instead once the stores are in use.
-- =====================================================================

-- ---------- tables ----------
CREATE TYPE "EquipmentCondition" AS ENUM ('EXCELLENT', 'VERY_GOOD', 'GOOD', 'POOR');

CREATE TYPE "EquipmentSource" AS ENUM ('PURCHASE', 'DONATION', 'TROOP', 'OTHER');

CREATE TYPE "EquipmentMovementKind" AS ENUM ('LEFT', 'MOVED', 'CONDITION');

CREATE TYPE "EquipmentLeaveReason" AS ENUM ('DAMAGED', 'LOST', 'GIVEN', 'OTHER');

CREATE TYPE "EquipmentBorrowerKind" AS ENUM ('MEMBER', 'PLACE', 'OUTSIDE');

CREATE TABLE "EquipmentItem" (
    "id" TEXT NOT NULL,
    "level" "PositionLevel" NOT NULL,
    "unitId" TEXT,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "groupId" TEXT,
    "serial" INTEGER NOT NULL DEFAULT 0,
    "date" DATE NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT '',
    "quantity" INTEGER NOT NULL,
    "condition" "EquipmentCondition" NOT NULL,
    "unitValue" DECIMAL(14,2),
    "currency" "FundCurrency",
    "source" "EquipmentSource" NOT NULL,
    "sourceNote" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "fromItemId" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EquipmentItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EquipmentMovement" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "kind" "EquipmentMovementKind" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "reason" "EquipmentLeaveReason",
    "toItemId" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "stocktakeLineId" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EquipmentMovement_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EquipmentLoan" (
    "id" TEXT NOT NULL,
    "level" "PositionLevel" NOT NULL,
    "unitId" TEXT,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "groupId" TEXT,
    "serial" INTEGER NOT NULL DEFAULT 0,
    "borrowerKind" "EquipmentBorrowerKind" NOT NULL,
    "memberId" TEXT,
    "borrowerLevel" "PositionLevel",
    "borrowerUnitId" TEXT,
    "borrowerUnitKind" TEXT NOT NULL DEFAULT 'unit',
    "borrowerGroupId" TEXT,
    "borrowerName" TEXT NOT NULL DEFAULT '',
    "lentOn" DATE NOT NULL,
    "dueOn" DATE NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EquipmentLoan_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EquipmentLoanItem" (
    "id" TEXT NOT NULL,
    "loanId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "condition" "EquipmentCondition" NOT NULL,
    "returnedOn" DATE,
    "returnedQuantity" INTEGER,
    "returnCondition" "EquipmentCondition",
    "returnNote" TEXT NOT NULL DEFAULT '',
    "returnedById" TEXT,
    "returnedAt" TIMESTAMP(3),

    CONSTRAINT "EquipmentLoanItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EquipmentStocktake" (
    "id" TEXT NOT NULL,
    "level" "PositionLevel" NOT NULL,
    "unitId" TEXT,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "groupId" TEXT,
    "date" DATE NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EquipmentStocktake_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EquipmentStocktakeLine" (
    "id" TEXT NOT NULL,
    "stocktakeId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "expected" INTEGER NOT NULL,
    "onLoan" INTEGER NOT NULL,
    "counted" INTEGER NOT NULL,
    "condition" "EquipmentCondition" NOT NULL,
    "conditionFound" "EquipmentCondition" NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "EquipmentStocktakeLine_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EquipmentItem_level_date_idx" ON "EquipmentItem"("level", "date");

CREATE INDEX "EquipmentItem_unitId_date_idx" ON "EquipmentItem"("unitId", "date");

CREATE INDEX "EquipmentItem_groupId_date_idx" ON "EquipmentItem"("groupId", "date");

CREATE INDEX "EquipmentItem_fromItemId_idx" ON "EquipmentItem"("fromItemId");

CREATE UNIQUE INDEX "EquipmentMovement_toItemId_key" ON "EquipmentMovement"("toItemId");

CREATE UNIQUE INDEX "EquipmentMovement_stocktakeLineId_key" ON "EquipmentMovement"("stocktakeLineId");

CREATE INDEX "EquipmentMovement_itemId_idx" ON "EquipmentMovement"("itemId");

CREATE INDEX "EquipmentLoan_level_lentOn_idx" ON "EquipmentLoan"("level", "lentOn");

CREATE INDEX "EquipmentLoan_unitId_lentOn_idx" ON "EquipmentLoan"("unitId", "lentOn");

CREATE INDEX "EquipmentLoan_groupId_lentOn_idx" ON "EquipmentLoan"("groupId", "lentOn");

CREATE INDEX "EquipmentLoan_memberId_idx" ON "EquipmentLoan"("memberId");

CREATE INDEX "EquipmentLoanItem_itemId_idx" ON "EquipmentLoanItem"("itemId");

CREATE UNIQUE INDEX "EquipmentLoanItem_loanId_itemId_key" ON "EquipmentLoanItem"("loanId", "itemId");

CREATE INDEX "EquipmentStocktake_unitId_date_idx" ON "EquipmentStocktake"("unitId", "date");

CREATE INDEX "EquipmentStocktake_groupId_date_idx" ON "EquipmentStocktake"("groupId", "date");

CREATE INDEX "EquipmentStocktakeLine_itemId_idx" ON "EquipmentStocktakeLine"("itemId");

CREATE UNIQUE INDEX "EquipmentStocktakeLine_stocktakeId_itemId_key" ON "EquipmentStocktakeLine"("stocktakeId", "itemId");

ALTER TABLE "EquipmentItem" ADD CONSTRAINT "EquipmentItem_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "EquipmentItem" ADD CONSTRAINT "EquipmentItem_groupId_unitId_fkey" FOREIGN KEY ("groupId", "unitId") REFERENCES "ScoutGroup"("id", "unitId") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "EquipmentItem" ADD CONSTRAINT "EquipmentItem_fromItemId_fkey" FOREIGN KEY ("fromItemId") REFERENCES "EquipmentItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EquipmentMovement" ADD CONSTRAINT "EquipmentMovement_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "EquipmentItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EquipmentMovement" ADD CONSTRAINT "EquipmentMovement_toItemId_fkey" FOREIGN KEY ("toItemId") REFERENCES "EquipmentItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EquipmentMovement" ADD CONSTRAINT "EquipmentMovement_stocktakeLineId_fkey" FOREIGN KEY ("stocktakeLineId") REFERENCES "EquipmentStocktakeLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EquipmentLoan" ADD CONSTRAINT "EquipmentLoan_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "EquipmentLoan" ADD CONSTRAINT "EquipmentLoan_groupId_unitId_fkey" FOREIGN KEY ("groupId", "unitId") REFERENCES "ScoutGroup"("id", "unitId") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "EquipmentLoan" ADD CONSTRAINT "EquipmentLoan_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EquipmentLoan" ADD CONSTRAINT "EquipmentLoan_borrowerUnitId_borrowerUnitKind_fkey" FOREIGN KEY ("borrowerUnitId", "borrowerUnitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "EquipmentLoan" ADD CONSTRAINT "EquipmentLoan_borrowerGroupId_borrowerUnitId_fkey" FOREIGN KEY ("borrowerGroupId", "borrowerUnitId") REFERENCES "ScoutGroup"("id", "unitId") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "EquipmentLoanItem" ADD CONSTRAINT "EquipmentLoanItem_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "EquipmentLoan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EquipmentLoanItem" ADD CONSTRAINT "EquipmentLoanItem_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "EquipmentItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EquipmentStocktake" ADD CONSTRAINT "EquipmentStocktake_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "EquipmentStocktake" ADD CONSTRAINT "EquipmentStocktake_groupId_unitId_fkey" FOREIGN KEY ("groupId", "unitId") REFERENCES "ScoutGroup"("id", "unitId") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "EquipmentStocktakeLine" ADD CONSTRAINT "EquipmentStocktakeLine_stocktakeId_fkey" FOREIGN KEY ("stocktakeId") REFERENCES "EquipmentStocktake"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EquipmentStocktakeLine" ADD CONSTRAINT "EquipmentStocktakeLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "EquipmentItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------- one register per store ----------
-- A store is its level: the troop's (''), a unit's (its id) or a group's (its id).
CREATE UNIQUE INDEX "EquipmentItem_serial_unique" ON "EquipmentItem" (COALESCE("groupId", "unitId", ''), "serial");
CREATE UNIQUE INDEX "EquipmentLoan_serial_unique" ON "EquipmentLoan" (COALESCE("groupId", "unitId", ''), "serial");
CREATE UNIQUE INDEX "EquipmentStocktake_day_unique" ON "EquipmentStocktake" (COALESCE("groupId", "unitId", ''), "date");

ALTER TABLE "EquipmentItem"
  ADD CONSTRAINT "EquipmentItem_unit_kind" CHECK ("unitKind" = 'unit'),
  ADD CONSTRAINT "EquipmentItem_place_shape" CHECK (
       ("level" = 'TROOP' AND "unitId" IS NULL     AND "groupId" IS NULL)
    OR ("level" = 'UNIT'  AND "unitId" IS NOT NULL AND "groupId" IS NULL)
    OR ("level" = 'GROUP' AND "unitId" IS NOT NULL AND "groupId" IS NOT NULL)),
  ADD CONSTRAINT "EquipmentItem_serial" CHECK ("serial" > 0),
  ADD CONSTRAINT "EquipmentItem_quantity" CHECK ("quantity" > 0),
  -- The value of one: both or neither, more than zero, whole pounds.
  ADD CONSTRAINT "EquipmentItem_value" CHECK (
       ("unitValue" IS NULL AND "currency" IS NULL)
    OR ("unitValue" > 0 AND "currency" IS NOT NULL AND ("currency" = 'USD' OR "unitValue" = trunc("unitValue")))),
  ADD CONSTRAINT "EquipmentItem_required" CHECK (btrim("name") <> ''),
  ADD CONSTRAINT "EquipmentItem_lengths" CHECK (
    char_length("name") <= 120 AND char_length("kind") <= 60 AND char_length("sourceNote") <= 200
    AND char_length("notes") <= 2000 AND char_length("cancelReason") <= 500),
  ADD CONSTRAINT "EquipmentItem_cancelled" CHECK (
       ("cancelledAt" IS NULL     AND "cancelledById" IS NULL AND "cancelReason" = '')
    OR ("cancelledAt" IS NOT NULL AND "cancelledById" IS NOT NULL AND btrim("cancelReason") <> ''));

ALTER TABLE "EquipmentMovement"
  ADD CONSTRAINT "EquipmentMovement_quantity" CHECK ("quantity" > 0),
  ADD CONSTRAINT "EquipmentMovement_shape" CHECK (
       ("kind" = 'LEFT'      AND "reason" IS NOT NULL AND "toItemId" IS NULL     AND "stocktakeLineId" IS NULL)
    OR ("kind" = 'MOVED'     AND "reason" IS NULL     AND "toItemId" IS NOT NULL AND "stocktakeLineId" IS NULL)
    OR ("kind" = 'CONDITION' AND "reason" IS NULL     AND "toItemId" IS NOT NULL)),
  -- «أخرى» says what.
  ADD CONSTRAINT "EquipmentMovement_note" CHECK ("reason" IS DISTINCT FROM 'OTHER' OR btrim("note") <> ''),
  ADD CONSTRAINT "EquipmentMovement_lengths" CHECK (char_length("note") <= 1000 AND char_length("cancelReason") <= 500),
  ADD CONSTRAINT "EquipmentMovement_cancelled" CHECK (
       ("cancelledAt" IS NULL     AND "cancelledById" IS NULL AND "cancelReason" = '')
    OR ("cancelledAt" IS NOT NULL AND "cancelledById" IS NOT NULL AND btrim("cancelReason") <> ''));

ALTER TABLE "EquipmentLoan"
  ADD CONSTRAINT "EquipmentLoan_unit_kind" CHECK ("unitKind" = 'unit' AND "borrowerUnitKind" = 'unit'),
  ADD CONSTRAINT "EquipmentLoan_place_shape" CHECK (
       ("level" = 'TROOP' AND "unitId" IS NULL     AND "groupId" IS NULL)
    OR ("level" = 'UNIT'  AND "unitId" IS NOT NULL AND "groupId" IS NULL)
    OR ("level" = 'GROUP' AND "unitId" IS NOT NULL AND "groupId" IS NOT NULL)),
  ADD CONSTRAINT "EquipmentLoan_serial" CHECK ("serial" > 0),
  -- A member; a level of the troop, not the lending store itself; or a name.
  ADD CONSTRAINT "EquipmentLoan_borrower" CHECK (
       ("borrowerKind" = 'MEMBER' AND "memberId" IS NOT NULL AND "borrowerLevel" IS NULL AND "borrowerUnitId" IS NULL
        AND "borrowerGroupId" IS NULL AND "borrowerName" = '')
    OR ("borrowerKind" = 'PLACE' AND "memberId" IS NULL AND "borrowerName" = '' AND (
             ("borrowerLevel" = 'TROOP' AND "borrowerUnitId" IS NULL     AND "borrowerGroupId" IS NULL)
          OR ("borrowerLevel" = 'UNIT'  AND "borrowerUnitId" IS NOT NULL AND "borrowerGroupId" IS NULL)
          OR ("borrowerLevel" = 'GROUP' AND "borrowerUnitId" IS NOT NULL AND "borrowerGroupId" IS NOT NULL))
        AND COALESCE("borrowerGroupId", "borrowerUnitId", '') <> COALESCE("groupId", "unitId", ''))
    OR ("borrowerKind" = 'OUTSIDE' AND "memberId" IS NULL AND "borrowerLevel" IS NULL AND "borrowerUnitId" IS NULL
        AND "borrowerGroupId" IS NULL AND btrim("borrowerName") <> '')),
  ADD CONSTRAINT "EquipmentLoan_due" CHECK ("dueOn" >= "lentOn"),
  ADD CONSTRAINT "EquipmentLoan_lengths" CHECK (
    char_length("borrowerName") <= 120 AND char_length("notes") <= 2000 AND char_length("cancelReason") <= 500),
  ADD CONSTRAINT "EquipmentLoan_cancelled" CHECK (
       ("cancelledAt" IS NULL     AND "cancelledById" IS NULL AND "cancelReason" = '')
    OR ("cancelledAt" IS NOT NULL AND "cancelledById" IS NOT NULL AND btrim("cancelReason") <> ''));

ALTER TABLE "EquipmentLoanItem"
  ADD CONSTRAINT "EquipmentLoanItem_quantity" CHECK ("quantity" > 0),
  -- Returned once: the day, how many came back (nothing up to all) and, if any, their condition.
  ADD CONSTRAINT "EquipmentLoanItem_return" CHECK (
       ("returnedOn" IS NULL AND "returnedQuantity" IS NULL AND "returnCondition" IS NULL AND "returnedById" IS NULL
        AND "returnedAt" IS NULL AND "returnNote" = '')
    OR ("returnedOn" IS NOT NULL AND "returnedQuantity" BETWEEN 0 AND "quantity" AND "returnedById" IS NOT NULL
        AND "returnedAt" IS NOT NULL AND ("returnCondition" IS NULL) = ("returnedQuantity" = 0))),
  ADD CONSTRAINT "EquipmentLoanItem_lengths" CHECK (char_length("returnNote") <= 1000);

ALTER TABLE "EquipmentStocktake"
  ADD CONSTRAINT "EquipmentStocktake_unit_kind" CHECK ("unitKind" = 'unit'),
  ADD CONSTRAINT "EquipmentStocktake_place_shape" CHECK (
       ("level" = 'TROOP' AND "unitId" IS NULL     AND "groupId" IS NULL)
    OR ("level" = 'UNIT'  AND "unitId" IS NOT NULL AND "groupId" IS NULL)
    OR ("level" = 'GROUP' AND "unitId" IS NOT NULL AND "groupId" IS NOT NULL)),
  ADD CONSTRAINT "EquipmentStocktake_lengths" CHECK (char_length("note") <= 2000);

ALTER TABLE "EquipmentStocktakeLine"
  ADD CONSTRAINT "EquipmentStocktakeLine_counts" CHECK ("expected" >= 0 AND "onLoan" >= 0 AND "counted" BETWEEN 0 AND "expected"),
  ADD CONSTRAINT "EquipmentStocktakeLine_lengths" CHECK (char_length("note") <= 500);

-- ---------- what a line holds ----------
-- Out on loan: the lines of loans standing, not yet returned.
CREATE FUNCTION rf_equipment_on_loan(item_id text) RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT COALESCE(sum(li."quantity"), 0)::integer
    FROM "EquipmentLoanItem" li JOIN "EquipmentLoan" l ON l."id" = li."loanId"
   WHERE li."itemId" = item_id AND li."returnedOn" IS NULL AND l."cancelledAt" IS NULL
$$;
ALTER FUNCTION rf_equipment_on_loan(text) SET search_path = public, pg_temp;

-- Held (in the store or lent): what it came with, less what left it, what a loan didn't bring back and what a
-- stocktake didn't find. Nothing for a cancelled line.
CREATE FUNCTION rf_equipment_held(item_id text) RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT COALESCE((
    SELECT i."quantity"
         - COALESCE((SELECT sum(m."quantity") FROM "EquipmentMovement" m WHERE m."itemId" = i."id" AND m."cancelledAt" IS NULL), 0)
         - COALESCE((SELECT sum(li."quantity" - li."returnedQuantity")
                       FROM "EquipmentLoanItem" li JOIN "EquipmentLoan" l ON l."id" = li."loanId"
                      WHERE li."itemId" = i."id" AND li."returnedOn" IS NOT NULL AND l."cancelledAt" IS NULL), 0)
         - COALESCE((SELECT sum(s."expected" - s."counted") FROM "EquipmentStocktakeLine" s WHERE s."itemId" = i."id"), 0)
      FROM "EquipmentItem" i WHERE i."id" = item_id AND i."cancelledAt" IS NULL), 0)::integer
$$;
ALTER FUNCTION rf_equipment_held(text) SET search_path = public, pg_temp;

-- Whether anything happened to a line: a movement out of it, a loan of it, a stocktake that counted it.
CREATE FUNCTION rf_equipment_used(item_id text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM "EquipmentMovement" WHERE "itemId" = item_id AND "cancelledAt" IS NULL)
      OR EXISTS (SELECT 1 FROM "EquipmentLoanItem" li JOIN "EquipmentLoan" l ON l."id" = li."loanId"
                  WHERE li."itemId" = item_id AND l."cancelledAt" IS NULL)
      OR EXISTS (SELECT 1 FROM "EquipmentStocktakeLine" WHERE "itemId" = item_id)
$$;
ALTER FUNCTION rf_equipment_used(text) SET search_path = public, pg_temp;

-- One store at a time: whatever changes what it holds waits for the others. Gives its last stocktake.
CREATE FUNCTION rf_equipment_lock(store text, OUT last_day date, OUT last_at timestamp(3)) LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('rf_equipment:' || store, 0));
  SELECT "date", "createdAt" INTO last_day, last_at
    FROM "EquipmentStocktake" WHERE COALESCE("groupId", "unitId", '') = store ORDER BY "date" DESC LIMIT 1;
END $$;
ALTER FUNCTION rf_equipment_lock(text) SET search_path = public, pg_temp;

-- ---------- the lines ----------
CREATE FUNCTION rf_equipment_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  store text;
  last RECORD;
  f RECORD;
  other RECORD;
  now_utc timestamp(3) := clock_timestamp() AT TIME ZONE 'UTC';
  renumbered boolean := false;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  store := COALESCE(NEW."groupId", NEW."unitId", '');
  SELECT * INTO last FROM rf_equipment_lock(store);

  IF TG_OP = 'INSERT' THEN
    IF NEW."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_INSERTED_CANCELLED' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM "ScoutGroup" WHERE id = NEW."groupId" AND NOT "isActive") THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_GROUP_ARCHIVED' USING ERRCODE = '23514';
    END IF;
    IF NEW."date" > (now() AT TIME ZONE 'Asia/Beirut')::date THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_FUTURE' USING ERRCODE = '23514';
    END IF;
    IF NEW."date" < last.last_day THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_STOCKTAKEN' USING ERRCODE = '23514';
    END IF;
    -- A line made by a movement holds the same items: their details are the original's.
    IF NEW."fromItemId" IS NOT NULL THEN
      SELECT * INTO f FROM "EquipmentItem" WHERE "id" = NEW."fromItemId";
      IF f."cancelledAt" IS NOT NULL THEN
        RAISE EXCEPTION 'RF_EQUIPMENT_ITEM_CANCELLED' USING ERRCODE = '23514';
      END IF;
      NEW."name" := f."name";
      NEW."kind" := f."kind";
      NEW."unitValue" := f."unitValue";
      NEW."currency" := f."currency";
      NEW."source" := f."source";
      NEW."sourceNote" := f."sourceNote";
    END IF;
    NEW."createdAt" := now_utc;
  ELSE
    IF OLD."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_ITEM_CANCELLED' USING ERRCODE = '23514';
    END IF;
    IF (NEW."id", NEW."level", NEW."unitId", NEW."groupId", NEW."fromItemId", NEW."createdById", NEW."createdAt")
       IS DISTINCT FROM
       (OLD."id", OLD."level", OLD."unitId", OLD."groupId", OLD."fromItemId", OLD."createdById", OLD."createdAt") THEN
      RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
    END IF;
    -- What a line came with, in what condition and when, stays: a change is a movement or a new line.
    IF (NEW."date", NEW."quantity", NEW."condition") IS DISTINCT FROM (OLD."date", OLD."quantity", OLD."condition") THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_QUANTITY_FIXED' USING ERRCODE = '23514';
    END IF;
    renumbered := NEW."serial" <> OLD."serial";
    IF NEW."cancelledAt" IS NOT NULL THEN
      -- Entered by mistake: while nothing happened to it, and no stocktake saw it.
      IF OLD."createdAt" < last.last_at THEN
        RAISE EXCEPTION 'RF_EQUIPMENT_STOCKTAKEN' USING ERRCODE = '23514';
      END IF;
      IF rf_equipment_used(OLD."id") THEN
        RAISE EXCEPTION 'RF_EQUIPMENT_ITEM_USED' USING ERRCODE = '23514';
      END IF;
      -- A line made by a movement goes with it: the movement is cancelled first.
      IF EXISTS (SELECT 1 FROM "EquipmentMovement" WHERE "toItemId" = OLD."id" AND "cancelledAt" IS NULL) THEN
        RAISE EXCEPTION 'RF_EQUIPMENT_ITEM_MADE' USING ERRCODE = '23514';
      END IF;
      NEW."cancelledAt" := now_utc;
    END IF;
  END IF;

  -- The serial, last: nothing but a line that is being saved takes one.
  IF TG_OP = 'INSERT' OR renumbered THEN
    SELECT count(*) AS lines, max("serial") AS serial INTO other
      FROM "EquipmentItem" WHERE COALESCE("groupId", "unitId", '') = store AND "id" <> NEW."id";
    IF TG_OP = 'UPDATE' THEN
      IF other.lines > 0 THEN
        RAISE EXCEPTION 'RF_EQUIPMENT_NUMBER_FIXED' USING ERRCODE = '23514';
      END IF;
    ELSIF other.lines = 0 THEN
      -- The store's first line: 1, or where the paper register stopped.
      NEW."serial" := CASE WHEN NEW."serial" = 0 THEN 1 ELSE NEW."serial" END;
    ELSE
      NEW."serial" := other.serial + 1;
    END IF;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_equipment_item_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_equipment_item_guard BEFORE INSERT OR UPDATE OR DELETE ON "EquipmentItem"
  FOR EACH ROW EXECUTE FUNCTION rf_equipment_item_guard();

-- ---------- what leaves a line ----------
CREATE FUNCTION rf_equipment_movement_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  i RECORD;
  t RECORD;
  s RECORD;
  last RECORD;
  there RECORD;
  store text;
  target text;
  now_utc timestamp(3) := clock_timestamp() AT TIME ZONE 'UTC';
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  SELECT * INTO i FROM "EquipmentItem" WHERE "id" = NEW."itemId";
  store := COALESCE(i."groupId", i."unitId", '');
  SELECT * INTO last FROM rf_equipment_lock(store);

  IF TG_OP = 'INSERT' THEN
    IF NEW."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_INSERTED_CANCELLED' USING ERRCODE = '23514';
    END IF;
    IF i."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_ITEM_CANCELLED' USING ERRCODE = '23514';
    END IF;
    IF NEW."date" > (now() AT TIME ZONE 'Asia/Beirut')::date THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_FUTURE' USING ERRCODE = '23514';
    END IF;
    IF NEW."date" < i."date" THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_BEFORE_ITEM' USING ERRCODE = '23514';
    END IF;
    IF NEW."date" < last.last_day THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_STOCKTAKEN' USING ERRCODE = '23514';
    END IF;
    -- Only what the line holds in the store: not what is lent.
    IF NEW."quantity" > rf_equipment_held(i."id") - rf_equipment_on_loan(i."id") THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_NOT_ENOUGH' USING ERRCODE = '23514';
    END IF;
    -- The line it makes: the same items, new, of that quantity and day; in another store, or of another condition here.
    IF NEW."toItemId" IS NOT NULL THEN
      SELECT * INTO t FROM "EquipmentItem" WHERE "id" = NEW."toItemId";
      target := COALESCE(t."groupId", t."unitId", '');
      IF t."cancelledAt" IS NOT NULL OR t."fromItemId" IS DISTINCT FROM NEW."itemId" OR t."quantity" <> NEW."quantity" OR t."date" <> NEW."date"
         OR (NEW."kind" = 'MOVED' AND (target = store OR t."condition" <> i."condition"))
         OR (NEW."kind" = 'CONDITION' AND (target <> store OR t."condition" = i."condition"))
         OR rf_equipment_used(t."id") THEN
        RAISE EXCEPTION 'RF_EQUIPMENT_MADE_LINE' USING ERRCODE = '23514';
      END IF;
    END IF;
    -- A change of condition a stocktake found: what it counted, on its day, in this transaction.
    IF NEW."stocktakeLineId" IS NOT NULL THEN
      SELECT sl."itemId", sl."counted", sl."conditionFound", st."date" AS day, st."createdAt" AS at INTO s
        FROM "EquipmentStocktakeLine" sl JOIN "EquipmentStocktake" st ON st."id" = sl."stocktakeId"
       WHERE sl."id" = NEW."stocktakeLineId";
      IF NEW."toItemId" IS NULL OR s."itemId" <> NEW."itemId" OR s."counted" <> NEW."quantity" OR s."conditionFound" <> t."condition" OR s.day <> NEW."date"
         OR s.at < date_trunc('milliseconds', now() AT TIME ZONE 'UTC') - interval '1 millisecond' THEN
        RAISE EXCEPTION 'RF_EQUIPMENT_MADE_LINE' USING ERRCODE = '23514';
      END IF;
    END IF;
    NEW."createdAt" := now_utc;
    RETURN NEW;
  END IF;

  -- Cancelling it, once, is the only change.
  IF OLD."cancelledAt" IS NOT NULL OR NEW."cancelledAt" IS NULL
     OR (NEW."id", NEW."itemId", NEW."kind", NEW."quantity", NEW."date", NEW."reason", NEW."toItemId", NEW."note", NEW."stocktakeLineId", NEW."createdById", NEW."createdAt")
        IS DISTINCT FROM
        (OLD."id", OLD."itemId", OLD."kind", OLD."quantity", OLD."date", OLD."reason", OLD."toItemId", OLD."note", OLD."stocktakeLineId", OLD."createdById", OLD."createdAt") THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_MOVEMENT_FIXED' USING ERRCODE = '23514';
  END IF;
  IF OLD."stocktakeLineId" IS NOT NULL THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_MOVEMENT_STOCKTAKE' USING ERRCODE = '23514';
  END IF;
  IF OLD."createdAt" < last.last_at THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_STOCKTAKEN' USING ERRCODE = '23514';
  END IF;
  -- The line it made goes with it (rf_equipment_made_check), while nothing happened to it there either.
  IF OLD."toItemId" IS NOT NULL THEN
    SELECT * INTO t FROM "EquipmentItem" WHERE "id" = OLD."toItemId";
    target := COALESCE(t."groupId", t."unitId", '');
    IF target <> store THEN
      SELECT * INTO there FROM rf_equipment_lock(target);
      IF OLD."createdAt" < there.last_at THEN
        RAISE EXCEPTION 'RF_EQUIPMENT_STOCKTAKEN' USING ERRCODE = '23514';
      END IF;
    END IF;
    IF rf_equipment_used(t."id") THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_ITEM_USED' USING ERRCODE = '23514';
    END IF;
  END IF;
  NEW."cancelledAt" := now_utc;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_equipment_movement_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_equipment_movement_guard BEFORE INSERT OR UPDATE OR DELETE ON "EquipmentMovement"
  FOR EACH ROW EXECUTE FUNCTION rf_equipment_movement_guard();

-- At commit: a line made by a movement stands, or is cancelled, with it.
CREATE FUNCTION rf_equipment_made_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  item_id text;
  line_cancelled boolean;
  movement_cancelled boolean;
BEGIN
  IF TG_TABLE_NAME = 'EquipmentItem' THEN
    item_id := NEW."id";
  ELSE
    item_id := NEW."toItemId";
  END IF;
  SELECT "cancelledAt" IS NOT NULL INTO line_cancelled FROM "EquipmentItem" WHERE "id" = item_id;
  SELECT "cancelledAt" IS NOT NULL INTO movement_cancelled FROM "EquipmentMovement" WHERE "toItemId" = item_id;
  IF movement_cancelled IS NULL OR line_cancelled IS DISTINCT FROM movement_cancelled THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_MADE_LINE' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
ALTER FUNCTION rf_equipment_made_check() SET search_path = public, pg_temp;
CREATE CONSTRAINT TRIGGER rf_equipment_made_line AFTER INSERT OR UPDATE ON "EquipmentItem"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW."fromItemId" IS NOT NULL)
  EXECUTE FUNCTION rf_equipment_made_check();
CREATE CONSTRAINT TRIGGER rf_equipment_made_by AFTER INSERT OR UPDATE ON "EquipmentMovement"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW."toItemId" IS NOT NULL)
  EXECUTE FUNCTION rf_equipment_made_check();

-- ---------- the loans ----------
CREATE FUNCTION rf_equipment_loan_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  store text;
  last RECORD;
  now_utc timestamp(3) := clock_timestamp() AT TIME ZONE 'UTC';
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  store := COALESCE(NEW."groupId", NEW."unitId", '');
  SELECT * INTO last FROM rf_equipment_lock(store);

  IF TG_OP = 'INSERT' THEN
    IF NEW."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_INSERTED_CANCELLED' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM "ScoutGroup" WHERE id = NEW."groupId" AND NOT "isActive") THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_GROUP_ARCHIVED' USING ERRCODE = '23514';
    END IF;
    IF NEW."lentOn" > (now() AT TIME ZONE 'Asia/Beirut')::date THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_FUTURE' USING ERRCODE = '23514';
    END IF;
    IF NEW."lentOn" < last.last_day THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_STOCKTAKEN' USING ERRCODE = '23514';
    END IF;
    NEW."serial" := COALESCE((SELECT max("serial") FROM "EquipmentLoan" WHERE COALESCE("groupId", "unitId", '') = store), 0) + 1;
    NEW."createdAt" := now_utc;
    RETURN NEW;
  END IF;

  IF OLD."cancelledAt" IS NOT NULL THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_LOAN_CANCELLED' USING ERRCODE = '23514';
  END IF;
  -- To whom and from when stays; when it should come back and the notes may change.
  IF (NEW."id", NEW."level", NEW."unitId", NEW."groupId", NEW."serial", NEW."borrowerKind", NEW."memberId", NEW."borrowerLevel",
      NEW."borrowerUnitId", NEW."borrowerGroupId", NEW."borrowerName", NEW."lentOn", NEW."createdById", NEW."createdAt")
     IS DISTINCT FROM
     (OLD."id", OLD."level", OLD."unitId", OLD."groupId", OLD."serial", OLD."borrowerKind", OLD."memberId", OLD."borrowerLevel",
      OLD."borrowerUnitId", OLD."borrowerGroupId", OLD."borrowerName", OLD."lentOn", OLD."createdById", OLD."createdAt") THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_LOAN_FIXED' USING ERRCODE = '23514';
  END IF;
  IF NEW."cancelledAt" IS NOT NULL THEN
    -- Recorded by mistake: while nothing came back, and no stocktake saw it.
    IF OLD."createdAt" < last.last_at THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_STOCKTAKEN' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM "EquipmentLoanItem" WHERE "loanId" = OLD."id" AND "returnedOn" IS NOT NULL) THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_LOAN_RETURNED' USING ERRCODE = '23514';
    END IF;
    NEW."cancelledAt" := now_utc;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_equipment_loan_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_equipment_loan_guard BEFORE INSERT OR UPDATE OR DELETE ON "EquipmentLoan"
  FOR EACH ROW EXECUTE FUNCTION rf_equipment_loan_guard();

CREATE FUNCTION rf_equipment_loan_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  l RECORD;
  i RECORD;
  last RECORD;
  store text;
  now_utc timestamp(3) := clock_timestamp() AT TIME ZONE 'UTC';
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  SELECT * INTO l FROM "EquipmentLoan" WHERE "id" = NEW."loanId";
  store := COALESCE(l."groupId", l."unitId", '');
  SELECT * INTO last FROM rf_equipment_lock(store);
  IF l."cancelledAt" IS NOT NULL THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_LOAN_CANCELLED' USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW."returnedOn" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_LOAN_ITEM_FIXED' USING ERRCODE = '23514';
    END IF;
    SELECT * INTO i FROM "EquipmentItem" WHERE "id" = NEW."itemId";
    IF i."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_ITEM_CANCELLED' USING ERRCODE = '23514';
    END IF;
    IF COALESCE(i."groupId", i."unitId", '') <> store THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_LOAN_STORE' USING ERRCODE = '23514';
    END IF;
    IF l."lentOn" < i."date" THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_BEFORE_ITEM' USING ERRCODE = '23514';
    END IF;
    IF l."lentOn" < last.last_day THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_STOCKTAKEN' USING ERRCODE = '23514';
    END IF;
    IF NEW."quantity" > rf_equipment_held(i."id") - rf_equipment_on_loan(i."id") THEN
      RAISE EXCEPTION 'RF_EQUIPMENT_NOT_ENOUGH' USING ERRCODE = '23514';
    END IF;
    -- Lent in the condition the line is in.
    NEW."condition" := i."condition";
    RETURN NEW;
  END IF;

  -- The return, once, is the only change.
  IF OLD."returnedOn" IS NOT NULL OR NEW."returnedOn" IS NULL
     OR (NEW."id", NEW."loanId", NEW."itemId", NEW."quantity", NEW."condition")
        IS DISTINCT FROM (OLD."id", OLD."loanId", OLD."itemId", OLD."quantity", OLD."condition") THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_LOAN_ITEM_FIXED' USING ERRCODE = '23514';
  END IF;
  IF NEW."returnedOn" < l."lentOn" THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_RETURN_EARLY' USING ERRCODE = '23514';
  END IF;
  IF NEW."returnedOn" > (now() AT TIME ZONE 'Asia/Beirut')::date THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_FUTURE' USING ERRCODE = '23514';
  END IF;
  IF NEW."returnedOn" < last.last_day THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_STOCKTAKEN' USING ERRCODE = '23514';
  END IF;
  NEW."returnedAt" := now_utc;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_equipment_loan_item_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_equipment_loan_item_guard BEFORE INSERT OR UPDATE OR DELETE ON "EquipmentLoanItem"
  FOR EACH ROW EXECUTE FUNCTION rf_equipment_loan_item_guard();

-- ---------- the stocktakes ----------
CREATE FUNCTION rf_equipment_stocktake_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  last RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_STOCKTAKE_FIXED' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM "ScoutGroup" WHERE id = NEW."groupId" AND NOT "isActive") THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_GROUP_ARCHIVED' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO last FROM rf_equipment_lock(COALESCE(NEW."groupId", NEW."unitId", ''));
  -- Recorded on its day, after the previous one.
  NEW."date" := (now() AT TIME ZONE 'Asia/Beirut')::date;
  IF NEW."date" <= last.last_day THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_STOCKTAKE_ORDER' USING ERRCODE = '23514';
  END IF;
  NEW."createdAt" := clock_timestamp() AT TIME ZONE 'UTC';
  RETURN NEW;
END $$;
ALTER FUNCTION rf_equipment_stocktake_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_equipment_stocktake_guard BEFORE INSERT OR UPDATE OR DELETE ON "EquipmentStocktake"
  FOR EACH ROW EXECUTE FUNCTION rf_equipment_stocktake_guard();

CREATE FUNCTION rf_equipment_stocktake_line_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  st RECORD;
  i RECORD;
  out_now integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_STOCKTAKE_FIXED' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO st FROM "EquipmentStocktake" WHERE "id" = NEW."stocktakeId";
  -- Counted with the stocktake, in its transaction: never added later.
  IF st."createdAt" < date_trunc('milliseconds', now() AT TIME ZONE 'UTC') - interval '1 millisecond' THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_STOCKTAKE_FIXED' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO i FROM "EquipmentItem" WHERE "id" = NEW."itemId";
  IF i."cancelledAt" IS NOT NULL OR COALESCE(i."groupId", i."unitId", '') <> COALESCE(st."groupId", st."unitId", '')
     OR i."createdAt" > st."createdAt" THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_STOCKTAKE_LINE' USING ERRCODE = '23514';
  END IF;
  PERFORM rf_equipment_lock(COALESCE(st."groupId", st."unitId", ''));
  -- Against what the database counts now: a count made on other figures is refused.
  out_now := rf_equipment_on_loan(i."id");
  IF NEW."expected" <> rf_equipment_held(i."id") - out_now OR NEW."onLoan" <> out_now OR NEW."condition" <> i."condition" THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_STOCKTAKE_CHANGED' USING ERRCODE = '23514';
  END IF;
  IF NEW."counted" = 0 THEN
    NEW."conditionFound" := NEW."condition";
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_equipment_stocktake_line_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_equipment_stocktake_line_guard BEFORE INSERT OR UPDATE OR DELETE ON "EquipmentStocktakeLine"
  FOR EACH ROW EXECUTE FUNCTION rf_equipment_stocktake_line_guard();

-- At commit: a stocktake counts every line its store held, and what it found in another condition is a line of its
-- own (a CONDITION movement from its line).
CREATE FUNCTION rf_equipment_stocktake_complete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "EquipmentItem" i
     WHERE COALESCE(i."groupId", i."unitId", '') = COALESCE(NEW."groupId", NEW."unitId", '')
       AND i."cancelledAt" IS NULL AND i."createdAt" < NEW."createdAt"
       AND NOT EXISTS (SELECT 1 FROM "EquipmentStocktakeLine" s WHERE s."stocktakeId" = NEW."id" AND s."itemId" = i."id")
       AND rf_equipment_held(i."id") > 0) THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_STOCKTAKE_INCOMPLETE' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "EquipmentStocktakeLine" s
     WHERE s."stocktakeId" = NEW."id" AND s."counted" > 0 AND s."conditionFound" <> s."condition"
       AND NOT EXISTS (SELECT 1 FROM "EquipmentMovement" m WHERE m."stocktakeLineId" = s."id")) THEN
    RAISE EXCEPTION 'RF_EQUIPMENT_STOCKTAKE_CONDITION' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
ALTER FUNCTION rf_equipment_stocktake_complete() SET search_path = public, pg_temp;
CREATE CONSTRAINT TRIGGER rf_equipment_stocktake_complete AFTER INSERT ON "EquipmentStocktake"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION rf_equipment_stocktake_complete();

-- ---------- who reads and keeps the stores (question 18, as the funds) ----------
-- A level's store is read by its leader and its equipment officer, and kept by
-- its equipment officer; every level's is read by the troop leader (and the
-- deputy, who reads what the leader reads) and by the troop's equipment
-- officer. No other office, and no council member.
WITH added AS (
  INSERT INTO "RolePermission" ("roleId", "permission") VALUES
    ('role_troop_leader',        'equipment.read'),
    ('role_troop_leader',        'equipment.oversee'),
    ('role_deputy_troop_leader', 'equipment.read'),
    ('role_deputy_troop_leader', 'equipment.oversee'),
    ('role_troop_quartermaster', 'equipment.read'),
    ('role_troop_quartermaster', 'equipment.oversee'),
    ('role_troop_quartermaster', 'equipment.manage'),
    ('role_unit_leader',         'equipment.read'),
    ('role_unit_quartermaster',  'equipment.read'),
    ('role_unit_quartermaster',  'equipment.manage'),
    ('role_group_leader',        'equipment.read'),
    ('role_group_quartermaster', 'equipment.read'),
    ('role_group_quartermaster', 'equipment.manage')
  ON CONFLICT DO NOTHING
  RETURNING "roleId", "permission"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d124_' || gen_random_uuid()::text, 'role.permissions', NULL, 'role', r."id",
       json_build_object('key', r."key", 'added', string_agg(a."permission", ',' ORDER BY a."permission"),
                         'by', 'migration 20261219120000_equipment')::text
  FROM added a JOIN "Role" r ON r."id" = a."roleId"
 GROUP BY r."id", r."key";

UPDATE "Role" r SET "description" = v.now
  FROM (VALUES
    ('role_troop_leader',
     'كلّ الصلاحيات ما عدا الصحية وعمل أمانة السرّ (السجلّ الكشفي، الأنشطة والحضور، شارات الأعضاء، معالجة طلبات الانتساب، تسجيل الصادر والوارد، كتابة المحاضر) وعمل أمانة الصندوق (قيود الصناديق وتدقيقها)، بما فيها الأعضاء السابقون والاطّلاع على طلبات الانتساب وعلى الصادر والوارد والمحاضر والصناديق في المستويات كلّها، وضبط صلاحيات مهامّ الفوج.',
     'كلّ الصلاحيات ما عدا الصحية وعمل أمانة السرّ (السجلّ الكشفي، الأنشطة والحضور، شارات الأعضاء، معالجة طلبات الانتساب، تسجيل الصادر والوارد، كتابة المحاضر) وعمل أمانة الصندوق (قيود الصناديق وتدقيقها) وعمل أمانة التجهيزات (المخازن والإعارة والجرد)، بما فيها الأعضاء السابقون والاطّلاع على طلبات الانتساب وعلى الصادر والوارد والمحاضر والصناديق والمخازن في المستويات كلّها، وضبط صلاحيات مهامّ الفوج.'),
    ('role_troop_quartermaster',
     'تجهيزات الفوج (تُضاف مع قسم التجهيزات)، والاطّلاع على صادر الفوج ووارده ومحاضر مجلسه. يضبطه عميد الفوج في «صلاحيات المهامّ».',
     'مخزن الفوج: أغراضه وإعارتها وجردها، والاطّلاع على مخازن الوحدات والمجموعات، والاطّلاع على صادر الفوج ووارده ومحاضر مجلسه. يضبطه عميد الفوج في «صلاحيات المهامّ».'),
    ('role_unit_leader',
     'لأعضاء وحدته: البيانات العامة والشخصية والصحية، مهامّ الوحدة، الانتساب والتكليفات داخل الوحدة، والاطّلاع على الصادر والوارد والمحاضر في الوحدة ومجموعاتها، وعلى صندوق الوحدة.',
     'لأعضاء وحدته: البيانات العامة والشخصية والصحية، مهامّ الوحدة، الانتساب والتكليفات داخل الوحدة، والاطّلاع على الصادر والوارد والمحاضر في الوحدة ومجموعاتها، وعلى صندوق الوحدة ومخزنها.'),
    ('role_unit_quartermaster',
     'تجهيزات الوحدة (تُضاف مع قسم التجهيزات)، والاطّلاع على صادر الوحدة وواردها ومحاضر مجلسها. يضبطه قائد الوحدة في «صلاحيات المهامّ».',
     'مخزن الوحدة: أغراضه وإعارتها وجردها، والاطّلاع على صادر الوحدة وواردها ومحاضر مجلسها. يضبطه قائد الوحدة في «صلاحيات المهامّ».'),
    ('role_group_leader',
     'لأعضاء مجموعته: البيانات العامة. ويطّلع على صادر المجموعة وواردها ومحاضر اجتماعاتها وصندوقها. الأنشطة والحضور والكتب والمحاضر يسجّلها أمناء السرّ، والصندوق أمينه.',
     'لأعضاء مجموعته: البيانات العامة. ويطّلع على صادر المجموعة وواردها ومحاضر اجتماعاتها وصندوقها ومخزنها. الأنشطة والحضور والكتب والمحاضر يسجّلها أمناء السرّ، والصندوق والمخزن أميناهما.'),
    ('role_group_quartermaster',
     'تجهيزات المجموعة (تُضاف مع قسم التجهيزات)، والاطّلاع على صادر المجموعة وواردها ومحاضر اجتماعاتها. يضبطه قائدها في «صلاحيات المهامّ».',
     'مخزن المجموعة: أغراضه وإعارتها وجردها، والاطّلاع على صادر المجموعة وواردها ومحاضر اجتماعاتها. يضبطه قائدها في «صلاحيات المهامّ».')
  ) AS v (role, shipped, now)
 WHERE r."id" = v.role AND r."description" = v.shipped;

-- ---------- no direct access through Supabase's API ----------
ALTER TABLE public."EquipmentItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."EquipmentMovement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."EquipmentLoan" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."EquipmentLoanItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."EquipmentStocktake" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."EquipmentStocktakeLine" ENABLE ROW LEVEL SECURITY;
