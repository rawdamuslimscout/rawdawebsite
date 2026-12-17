-- =====================================================================
-- Increment 12c2: the dues, الاشتراكات, and handing money between funds
-- (docs/platform/12-offices.md §7, §12, §22; decisions D115 question 16, D122).
-- A dues plan says, from a date, how often a member pays (each week, each
-- month or each year), how much and in which currency, for which fund (the
-- troop's, a unit's or a group's), who collects it (that fund's treasurer,
-- each unit's, or each group's) and whom it concerns (units or groups). A
-- change of amount is a new rate from its date; what was paid stays. The
-- collector marks who paid; each collection is one entry in the collector's
-- cash book. A member may be exempted, wholly or in part. What a unit
-- collected for the troop is handed over: out of the unit's fund at once,
-- into the troop's when its treasurer receives it.
-- A rate may ask less of a member's brothers and sisters, and of the council
-- members, and exempt the fourth sibling on, or the third when the first
-- three sit in a council (the troop's circular 15/2026; the user,
-- 2026-12-17): whose brother or sister a member is is kept in the members'
-- files ("SiblingGroup", "SiblingLink"); who sits in a council, from the
-- appointments, as for the councils' minutes (D120).
-- ADDITIVE: 2 enums; 8 tables ("DuesPlan", "DuesRate", "DuesPlanPlace",
-- "DuesExemption", "DuesPayment", "FundTransfer", "SiblingGroup",
-- "SiblingLink"), empty; their guards; a check, at commit, that an entry
-- holding payments or a handover agrees with them. Nothing that exists
-- changes: no permission is added (the funds' four of 12c1 say who may, and
-- members.personal.write who links siblings), and the three treasurers'
-- role descriptions are rewritten where they still read as 12c1 shipped
-- them.
-- What the database holds to, whatever the code does:
--   - a plan, a rate, an exemption, a payment or a handover is never
--     deleted; a rate never changes, and goes only while no period from its
--     day on is paid; a new rate starts after every paid period, and after a
--     yearly rate where one of its years ends; a plan always has a rate; a
--     plan's collector is fixed
--     once a payment is recorded, and it stops only after its last period
--     paid;
--   - whom a plan concerns lies under its fund;
--   - a payment is for a period of the plan (of the rate in force on its
--     first day, and ending by the next rate's), not more than a year ahead,
--     once per member and period while it stands; its amount is the rate's
--     for the member (an element or a council member, and their place among
--     their siblings the plan concerns then: the council members first, then
--     the oldest), less the member's exemption, in the rate's currency, and
--     it says which; its member was,
--     during the period, in a place the plan concerns and, unless the fund's
--     own treasurer collects, in the collector's; it goes into an entry of
--     the collector's fund, money in, of the dues; a cancelled one changes in
--     nothing;
--   - at commit: an entry holding payments is the sum of those standing,
--     and is cancelled only with all of them; a handover's entries are out
--     of the giver's fund and into the receiver's, of its amount, the giver's
--     cancelled only with the handover, the receiver's never;
--   - a handover goes between two funds of the same branch, one above the
--     other; it is received or cancelled once, and then nothing changes.
--   - a sibling link is removed, never deleted, and then nothing changes; a
--     member stands in one group at a time.
-- Rollback (rehearsed), in one transaction, refused once a plan, a handover
-- or a sibling link exists: restore the descriptions, drop the triggers,
-- the functions, the eight tables and the two enums. Roll forward instead
-- once they are in use.
-- =====================================================================

-- ---------- tables ----------
CREATE TYPE "DuesFrequency" AS ENUM ('WEEKLY', 'MONTHLY', 'YEARLY');

CREATE TYPE "DuesCollector" AS ENUM ('FUND', 'UNIT', 'GROUP');

CREATE TABLE "DuesPlan" (
    "id" TEXT NOT NULL,
    "level" "PositionLevel" NOT NULL,
    "unitId" TEXT,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "groupId" TEXT,
    "name" TEXT NOT NULL,
    "collector" "DuesCollector" NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "endDate" DATE,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DuesPlan_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DuesRate" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "frequency" "DuesFrequency" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" "FundCurrency" NOT NULL,
    "siblingAmount" DECIMAL(14,2),
    "councilAmount" DECIMAL(14,2),
    "councilSiblingAmount" DECIMAL(14,2),
    "siblingsFreeFrom" INTEGER,
    "councilSiblingsFreeFrom" INTEGER,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DuesRate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DuesPlanPlace" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "groupId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DuesPlanPlace_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DuesExemption" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "fromDate" DATE NOT NULL,
    "untilDate" DATE,
    "percent" INTEGER NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "DuesExemption_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DuesPayment" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "periodStart" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" "FundCurrency" NOT NULL,
    "council" BOOLEAN NOT NULL DEFAULT false,
    "siblingRank" INTEGER NOT NULL DEFAULT 1,
    "level" "PositionLevel" NOT NULL,
    "unitId" TEXT,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "groupId" TEXT,
    "fundEntryId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "DuesPayment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FundTransfer" (
    "id" TEXT NOT NULL,
    "fromLevel" "PositionLevel" NOT NULL,
    "fromUnitId" TEXT,
    "fromUnitKind" TEXT NOT NULL DEFAULT 'unit',
    "fromGroupId" TEXT,
    "toLevel" "PositionLevel" NOT NULL,
    "toUnitId" TEXT,
    "toUnitKind" TEXT NOT NULL DEFAULT 'unit',
    "toGroupId" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" "FundCurrency" NOT NULL,
    "planId" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "outEntryId" TEXT NOT NULL,
    "inEntryId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "receivedById" TEXT,
    "receivedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "FundTransfer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SiblingGroup" (
    "id" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SiblingGroup_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SiblingLink" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,

    CONSTRAINT "SiblingLink_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DuesPlan_level_idx" ON "DuesPlan"("level");

CREATE INDEX "DuesPlan_unitId_idx" ON "DuesPlan"("unitId");

CREATE INDEX "DuesPlan_groupId_idx" ON "DuesPlan"("groupId");

CREATE UNIQUE INDEX "DuesRate_planId_startDate_key" ON "DuesRate"("planId", "startDate");

CREATE INDEX "DuesPlanPlace_planId_idx" ON "DuesPlanPlace"("planId");

CREATE INDEX "DuesPlanPlace_unitId_idx" ON "DuesPlanPlace"("unitId");

CREATE INDEX "DuesExemption_planId_memberId_idx" ON "DuesExemption"("planId", "memberId");

CREATE INDEX "DuesExemption_memberId_idx" ON "DuesExemption"("memberId");

CREATE INDEX "DuesPayment_planId_periodStart_idx" ON "DuesPayment"("planId", "periodStart");

CREATE INDEX "DuesPayment_memberId_idx" ON "DuesPayment"("memberId");

CREATE INDEX "DuesPayment_fundEntryId_idx" ON "DuesPayment"("fundEntryId");

CREATE INDEX "DuesPayment_unitId_idx" ON "DuesPayment"("unitId");

CREATE INDEX "DuesPayment_groupId_idx" ON "DuesPayment"("groupId");

CREATE UNIQUE INDEX "FundTransfer_outEntryId_key" ON "FundTransfer"("outEntryId");

CREATE UNIQUE INDEX "FundTransfer_inEntryId_key" ON "FundTransfer"("inEntryId");

CREATE INDEX "FundTransfer_fromUnitId_idx" ON "FundTransfer"("fromUnitId");

CREATE INDEX "FundTransfer_fromGroupId_idx" ON "FundTransfer"("fromGroupId");

CREATE INDEX "FundTransfer_toUnitId_idx" ON "FundTransfer"("toUnitId");

CREATE INDEX "FundTransfer_toGroupId_idx" ON "FundTransfer"("toGroupId");

CREATE INDEX "FundTransfer_planId_idx" ON "FundTransfer"("planId");

CREATE INDEX "SiblingLink_groupId_idx" ON "SiblingLink"("groupId");

CREATE INDEX "SiblingLink_memberId_idx" ON "SiblingLink"("memberId");

ALTER TABLE "DuesPlan" ADD CONSTRAINT "DuesPlan_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "DuesPlan" ADD CONSTRAINT "DuesPlan_groupId_unitId_fkey" FOREIGN KEY ("groupId", "unitId") REFERENCES "ScoutGroup"("id", "unitId") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "DuesRate" ADD CONSTRAINT "DuesRate_planId_fkey" FOREIGN KEY ("planId") REFERENCES "DuesPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DuesPlanPlace" ADD CONSTRAINT "DuesPlanPlace_planId_fkey" FOREIGN KEY ("planId") REFERENCES "DuesPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DuesPlanPlace" ADD CONSTRAINT "DuesPlanPlace_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "DuesPlanPlace" ADD CONSTRAINT "DuesPlanPlace_groupId_unitId_fkey" FOREIGN KEY ("groupId", "unitId") REFERENCES "ScoutGroup"("id", "unitId") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "DuesExemption" ADD CONSTRAINT "DuesExemption_planId_fkey" FOREIGN KEY ("planId") REFERENCES "DuesPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DuesExemption" ADD CONSTRAINT "DuesExemption_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DuesPayment" ADD CONSTRAINT "DuesPayment_planId_fkey" FOREIGN KEY ("planId") REFERENCES "DuesPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DuesPayment" ADD CONSTRAINT "DuesPayment_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DuesPayment" ADD CONSTRAINT "DuesPayment_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "DuesPayment" ADD CONSTRAINT "DuesPayment_groupId_unitId_fkey" FOREIGN KEY ("groupId", "unitId") REFERENCES "ScoutGroup"("id", "unitId") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "DuesPayment" ADD CONSTRAINT "DuesPayment_fundEntryId_fkey" FOREIGN KEY ("fundEntryId") REFERENCES "FundEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FundTransfer" ADD CONSTRAINT "FundTransfer_fromUnitId_fromUnitKind_fkey" FOREIGN KEY ("fromUnitId", "fromUnitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "FundTransfer" ADD CONSTRAINT "FundTransfer_fromGroupId_fromUnitId_fkey" FOREIGN KEY ("fromGroupId", "fromUnitId") REFERENCES "ScoutGroup"("id", "unitId") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "FundTransfer" ADD CONSTRAINT "FundTransfer_toUnitId_toUnitKind_fkey" FOREIGN KEY ("toUnitId", "toUnitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "FundTransfer" ADD CONSTRAINT "FundTransfer_toGroupId_toUnitId_fkey" FOREIGN KEY ("toGroupId", "toUnitId") REFERENCES "ScoutGroup"("id", "unitId") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "FundTransfer" ADD CONSTRAINT "FundTransfer_planId_fkey" FOREIGN KEY ("planId") REFERENCES "DuesPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FundTransfer" ADD CONSTRAINT "FundTransfer_outEntryId_fkey" FOREIGN KEY ("outEntryId") REFERENCES "FundEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FundTransfer" ADD CONSTRAINT "FundTransfer_inEntryId_fkey" FOREIGN KEY ("inEntryId") REFERENCES "FundEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SiblingLink" ADD CONSTRAINT "SiblingLink_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "SiblingGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SiblingLink" ADD CONSTRAINT "SiblingLink_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------- what a plan is ----------
-- A payment once per member and period, while it stands.
CREATE UNIQUE INDEX "DuesPayment_once"
  ON "DuesPayment" ("planId", "memberId", "periodStart") WHERE "cancelledAt" IS NULL;
-- A place once per plan.
CREATE UNIQUE INDEX "DuesPlanPlace_once"
  ON "DuesPlanPlace" ("planId", "unitId", COALESCE("groupId", ''));

ALTER TABLE "DuesPlan"
  ADD CONSTRAINT "DuesPlan_unit_kind" CHECK ("unitKind" = 'unit'),
  ADD CONSTRAINT "DuesPlan_place_shape" CHECK (
       ("level" = 'TROOP' AND "unitId" IS NULL     AND "groupId" IS NULL)
    OR ("level" = 'UNIT'  AND "unitId" IS NOT NULL AND "groupId" IS NULL)
    OR ("level" = 'GROUP' AND "unitId" IS NOT NULL AND "groupId" IS NOT NULL)),
  -- The units' treasurers collect a troop's plan; the groups' a troop's or a unit's.
  ADD CONSTRAINT "DuesPlan_collector" CHECK (
       "collector" = 'FUND'
    OR ("collector" = 'UNIT'  AND "level" = 'TROOP')
    OR ("collector" = 'GROUP' AND "level" IN ('TROOP', 'UNIT'))),
  ADD CONSTRAINT "DuesPlan_required" CHECK (btrim("name") <> ''),
  ADD CONSTRAINT "DuesPlan_lengths" CHECK (char_length("name") <= 120 AND char_length("notes") <= 1000);

ALTER TABLE "DuesRate"
  ADD CONSTRAINT "DuesRate_amount" CHECK ("amount" > 0 AND ("currency" = 'USD' OR "amount" = trunc("amount"))),
  -- The siblings' and the councils' amounts, as the first: above zero, whole pounds; a council member's from the
  -- second sibling on only beside the first's.
  ADD CONSTRAINT "DuesRate_options" CHECK (
        ("siblingAmount" IS NULL OR ("siblingAmount" > 0 AND ("currency" = 'USD' OR "siblingAmount" = trunc("siblingAmount"))))
    AND ("councilAmount" IS NULL OR ("councilAmount" > 0 AND ("currency" = 'USD' OR "councilAmount" = trunc("councilAmount"))))
    AND ("councilSiblingAmount" IS NULL OR ("councilAmount" IS NOT NULL AND "councilSiblingAmount" > 0
         AND ("currency" = 'USD' OR "councilSiblingAmount" = trunc("councilSiblingAmount"))))
    AND ("siblingsFreeFrom" IS NULL OR "siblingsFreeFrom" BETWEEN 2 AND 20)
    AND ("councilSiblingsFreeFrom" IS NULL OR "councilSiblingsFreeFrom" BETWEEN 2 AND 20)),
  -- A month's or a year's dues run from a month's first day.
  ADD CONSTRAINT "DuesRate_start" CHECK ("frequency" = 'WEEKLY' OR EXTRACT(DAY FROM "startDate") = 1);

ALTER TABLE "DuesPlanPlace"
  ADD CONSTRAINT "DuesPlanPlace_unit_kind" CHECK ("unitKind" = 'unit');

ALTER TABLE "DuesExemption"
  ADD CONSTRAINT "DuesExemption_percent" CHECK ("percent" BETWEEN 1 AND 100),
  ADD CONSTRAINT "DuesExemption_dates" CHECK ("untilDate" IS NULL OR "untilDate" >= "fromDate"),
  ADD CONSTRAINT "DuesExemption_lengths" CHECK (char_length("note") <= 500 AND char_length("cancelReason") <= 500),
  ADD CONSTRAINT "DuesExemption_cancelled" CHECK (
       ("cancelledAt" IS NULL     AND "cancelledById" IS NULL AND "cancelReason" = '')
    OR ("cancelledAt" IS NOT NULL AND "cancelledById" IS NOT NULL AND btrim("cancelReason") <> ''));

ALTER TABLE "DuesPayment"
  ADD CONSTRAINT "DuesPayment_unit_kind" CHECK ("unitKind" = 'unit'),
  ADD CONSTRAINT "DuesPayment_place_shape" CHECK (
       ("level" = 'TROOP' AND "unitId" IS NULL     AND "groupId" IS NULL)
    OR ("level" = 'UNIT'  AND "unitId" IS NOT NULL AND "groupId" IS NULL)
    OR ("level" = 'GROUP' AND "unitId" IS NOT NULL AND "groupId" IS NOT NULL)),
  ADD CONSTRAINT "DuesPayment_amount" CHECK ("amount" > 0 AND ("currency" = 'USD' OR "amount" = trunc("amount"))),
  ADD CONSTRAINT "DuesPayment_rank" CHECK ("siblingRank" >= 1),
  ADD CONSTRAINT "DuesPayment_lengths" CHECK (char_length("cancelReason") <= 500),
  ADD CONSTRAINT "DuesPayment_cancelled" CHECK (
       ("cancelledAt" IS NULL     AND "cancelledById" IS NULL AND "cancelReason" = '')
    OR ("cancelledAt" IS NOT NULL AND "cancelledById" IS NOT NULL AND btrim("cancelReason") <> ''));

ALTER TABLE "FundTransfer"
  ADD CONSTRAINT "FundTransfer_unit_kind" CHECK ("fromUnitKind" = 'unit' AND "toUnitKind" = 'unit'),
  ADD CONSTRAINT "FundTransfer_from_shape" CHECK (
       ("fromLevel" = 'TROOP' AND "fromUnitId" IS NULL     AND "fromGroupId" IS NULL)
    OR ("fromLevel" = 'UNIT'  AND "fromUnitId" IS NOT NULL AND "fromGroupId" IS NULL)
    OR ("fromLevel" = 'GROUP' AND "fromUnitId" IS NOT NULL AND "fromGroupId" IS NOT NULL)),
  ADD CONSTRAINT "FundTransfer_to_shape" CHECK (
       ("toLevel" = 'TROOP' AND "toUnitId" IS NULL     AND "toGroupId" IS NULL)
    OR ("toLevel" = 'UNIT'  AND "toUnitId" IS NOT NULL AND "toGroupId" IS NULL)
    OR ("toLevel" = 'GROUP' AND "toUnitId" IS NOT NULL AND "toGroupId" IS NOT NULL)),
  -- One above the other in the same branch: the troop and a unit or a group, or a unit and one of its groups.
  ADD CONSTRAINT "FundTransfer_branch" CHECK (
       ("fromLevel" = 'TROOP' AND "toLevel" <> 'TROOP')
    OR ("toLevel" = 'TROOP' AND "fromLevel" <> 'TROOP')
    OR ("fromLevel" <> "toLevel" AND "fromUnitId" = "toUnitId")),
  ADD CONSTRAINT "FundTransfer_amount" CHECK ("amount" > 0 AND ("currency" = 'USD' OR "amount" = trunc("amount"))),
  ADD CONSTRAINT "FundTransfer_lengths" CHECK (char_length("note") <= 500 AND char_length("cancelReason") <= 500),
  ADD CONSTRAINT "FundTransfer_received" CHECK (
    ("inEntryId" IS NULL) = ("receivedAt" IS NULL) AND ("receivedAt" IS NULL) = ("receivedById" IS NULL)),
  ADD CONSTRAINT "FundTransfer_cancelled" CHECK (
       ("cancelledAt" IS NULL     AND "cancelledById" IS NULL AND "cancelReason" = '')
    OR ("cancelledAt" IS NOT NULL AND "cancelledById" IS NOT NULL AND btrim("cancelReason") <> '' AND "receivedAt" IS NULL));

-- A member stands in one sibling group at a time; a link removed says who removed it.
CREATE UNIQUE INDEX "SiblingLink_standing"
  ON "SiblingLink" ("memberId") WHERE "removedAt" IS NULL;
ALTER TABLE "SiblingLink"
  ADD CONSTRAINT "SiblingLink_removed" CHECK (("removedAt" IS NULL) = ("removedById" IS NULL));

-- The day after a period's last: a week, a month or a year after its first.
CREATE FUNCTION rf_dues_period_end(start date, frequency "DuesFrequency") RETURNS date LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE frequency
           WHEN 'WEEKLY'  THEN start + 7
           WHEN 'MONTHLY' THEN (start + interval '1 month')::date
           ELSE (start + interval '1 year')::date
         END
$$;
ALTER FUNCTION rf_dues_period_end(date, "DuesFrequency") SET search_path = public, pg_temp;

-- After a yearly rate, the next starts where one of its years ends: no year is cut (dues-rules.ts rateFollows).
CREATE FUNCTION rf_dues_rate_follows(prev_start date, prev_frequency "DuesFrequency", next_start date) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT prev_frequency <> 'YEARLY'
      OR (EXTRACT(DAY FROM next_start) = 1
          AND ((EXTRACT(YEAR FROM next_start)::int * 12 + EXTRACT(MONTH FROM next_start)::int)
             - (EXTRACT(YEAR FROM prev_start)::int * 12 + EXTRACT(MONTH FROM prev_start)::int)) % 12 = 0)
$$;
ALTER FUNCTION rf_dues_rate_follows(date, "DuesFrequency", date) SET search_path = public, pg_temp;

-- Whether a member was, any day of [from_day, until_day), in a place the plan concerns: a whole unit, or one of its
-- groups (dues-rules.ts collectorsOf, not empty).
CREATE FUNCTION rf_dues_concerned(plan_id text, member_id text, from_day date, until_day date) RETURNS boolean
  LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1
      FROM "UnitMembership" um
      JOIN "DuesPlanPlace" pp ON pp."planId" = plan_id AND pp."unitId" = um."unitId"
     WHERE um."memberId" = member_id
       AND um."startDate" < until_day AND (um."endDate" IS NULL OR um."endDate" > from_day)
       AND (pp."groupId" IS NULL OR EXISTS (
             SELECT 1 FROM "GroupMembership" gm
              WHERE gm."unitMembershipId" = um."id" AND gm."groupId" = pp."groupId"
                AND gm."startDate" < until_day AND (gm."endDate" IS NULL OR gm."endDate" > from_day))))
$$;
ALTER FUNCTION rf_dues_concerned(text, text, date, date) SET search_path = public, pg_temp;

-- Whether a member sat in a council any day of [from_day, until_day): held a position of the troop or of a unit,
-- but, in a cubs' unit, not one of its leaders' below بالو; as the councils' minutes count them (D120,
-- meetings.ts bodyMembers; dues-rules.ts sitsInCouncil).
CREATE FUNCTION rf_dues_council(member_id text, from_day date, until_day date) RETURNS boolean
  LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1
      FROM "OfficialAssignment" a
      JOIN "Position" pos ON pos."id" = a."positionId"
      LEFT JOIN "UnitMembership" um ON um."id" = a."unitMembershipId"
      LEFT JOIN "OrgNode" n ON n."id" = um."unitId"
      LEFT JOIN "StageDefinition" sd ON sd."scoutStageId" = n."stageId"
     WHERE a."memberId" = member_id
       AND a."level" IN ('TROOP', 'UNIT')
       AND a."startDate" < until_day AND (a."endDate" IS NULL OR a."endDate" > from_day)
       AND NOT (a."level" = 'UNIT' AND sd."key" IS NOT DISTINCT FROM 'cubs' AND pos."category" = 'LEADERSHIP'
                AND pos."order" < COALESCE((SELECT p2."order" FROM "Position" p2 WHERE p2."key" = 'assistant_moaawen'), 0)))
$$;
ALTER FUNCTION rf_dues_council(text, date, date) SET search_path = public, pg_temp;

-- A member's standing for a period of a plan (dues-rules.ts siblingBasis): whether they sit in a council; their
-- place among their brothers and sisters the plan concerns then, the council members first, then the oldest
-- (no birth date: after), then by member code; and how many of those sit in a council, who come first.
-- A sibling exempted otherwise keeps their place (the user, 2026-12-17).
CREATE FUNCTION rf_dues_basis(plan_id text, member_id text, from_day date, until_day date,
                              OUT council boolean, OUT rank integer, OUT councils integer)
  LANGUAGE sql STABLE AS $$
  WITH family AS (
    SELECT l2."memberId"
      FROM "SiblingLink" l1
      JOIN "SiblingLink" l2 ON l2."groupId" = l1."groupId" AND l2."removedAt" IS NULL
     WHERE l1."memberId" = member_id AND l1."removedAt" IS NULL
    UNION
    SELECT member_id
  ), concerned AS (
    SELECT m."id", m."dateOfBirth", m."memberCode", rf_dues_council(m."id", from_day, until_day) AS council
      FROM "Member" m
      JOIN family f ON f."memberId" = m."id"
     WHERE m."id" = member_id OR rf_dues_concerned(plan_id, m."id", from_day, until_day)
  ), ordered AS (
    SELECT c."id", c.council,
           row_number() OVER (ORDER BY c.council DESC, c."dateOfBirth" ASC NULLS LAST,
                                       c."memberCode" COLLATE "C", c."id" COLLATE "C") AS n
      FROM concerned c
  )
  SELECT o.council, o.n::integer, (SELECT count(*) FROM ordered x WHERE x.council)::integer
    FROM ordered o WHERE o."id" = member_id
$$;
ALTER FUNCTION rf_dues_basis(text, text, date, date) SET search_path = public, pg_temp;

-- What a rate asks of a member for a period, before their own exemption (dues-rules.ts baseCents): nothing from the
-- sibling the rate exempts on; else a council member's amount, when the rate has one, or an element's; the first
-- sibling's, or from the second on the siblings'.
CREATE FUNCTION rf_dues_base(amount numeric, sibling_amount numeric, council_amount numeric, council_sibling_amount numeric,
                             free_from integer, council_free_from integer,
                             council boolean, rank integer, councils integer) RETURNS numeric
  LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
           WHEN free_from IS NOT NULL AND rank >= free_from THEN 0
           WHEN council_free_from IS NOT NULL AND rank >= council_free_from AND councils >= council_free_from THEN 0
           WHEN council AND council_amount IS NOT NULL THEN
             CASE WHEN rank > 1 THEN COALESCE(council_sibling_amount, council_amount) ELSE council_amount END
           WHEN rank > 1 THEN COALESCE(sibling_amount, amount)
           ELSE amount
         END
$$;
ALTER FUNCTION rf_dues_base(numeric, numeric, numeric, numeric, integer, integer, boolean, integer, integer) SET search_path = public, pg_temp;

-- ---------- a plan ----------
CREATE FUNCTION rf_dues_plan_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  now_utc timestamp(3) := clock_timestamp() AT TIME ZONE 'UTC';
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM "ScoutGroup" WHERE id = NEW."groupId" AND NOT "isActive") THEN
      RAISE EXCEPTION 'RF_FUND_GROUP_ARCHIVED' USING ERRCODE = '23514';
    END IF;
    NEW."createdAt" := now_utc;
    RETURN NEW;
  END IF;
  IF (NEW."id", NEW."level", NEW."unitId", NEW."groupId", NEW."createdById", NEW."createdAt")
     IS DISTINCT FROM
     (OLD."id", OLD."level", OLD."unitId", OLD."groupId", OLD."createdById", OLD."createdAt") THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  -- With its payments and its rates: one change of a plan at a time.
  PERFORM pg_advisory_xact_lock(hashtextextended('rf_dues:' || NEW."id", 0));
  IF NEW."collector" <> OLD."collector" AND EXISTS (SELECT 1 FROM "DuesPayment" WHERE "planId" = NEW."id") THEN
    RAISE EXCEPTION 'RF_DUES_COLLECTOR_FIXED' USING ERRCODE = '23514';
  END IF;
  IF NEW."endDate" IS NOT NULL AND NEW."endDate" IS DISTINCT FROM OLD."endDate" THEN
    IF NEW."endDate" <= (SELECT min("startDate") FROM "DuesRate" WHERE "planId" = NEW."id") THEN
      RAISE EXCEPTION 'RF_DUES_END' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM "DuesPayment" WHERE "planId" = NEW."id" AND "cancelledAt" IS NULL AND "periodStart" >= NEW."endDate") THEN
      RAISE EXCEPTION 'RF_DUES_END' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_dues_plan_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_dues_plan_guard BEFORE INSERT OR UPDATE OR DELETE ON "DuesPlan"
  FOR EACH ROW EXECUTE FUNCTION rf_dues_plan_guard();

-- A rate never changes. A new one starts after every period paid, and before the plan stops; one goes only
-- while no period from its day on is paid.
CREATE FUNCTION rf_dues_rate_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  plan_id text;
  start date;
  prev_start date;
  prev_frequency "DuesFrequency";
  next_start date;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'RF_DUES_RATE_FIXED' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN
    plan_id := OLD."planId";
    start := OLD."startDate";
  ELSE
    plan_id := NEW."planId";
    start := NEW."startDate";
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rf_dues:' || plan_id, 0));
  -- No period paid from its day on; a new one, after every paid period's end.
  IF EXISTS (SELECT 1 FROM "DuesPayment" d
              WHERE d."planId" = plan_id AND d."cancelledAt" IS NULL
                AND (d."periodStart" >= start
                     OR (TG_OP = 'INSERT' AND rf_dues_period_end(d."periodStart",
                           (SELECT x."frequency" FROM "DuesRate" x
                             WHERE x."planId" = plan_id AND x."startDate" <= d."periodStart"
                             ORDER BY x."startDate" DESC LIMIT 1)) > start))) THEN
    RAISE EXCEPTION 'RF_DUES_RATE_PAID' USING ERRCODE = '23514';
  END IF;
  -- No year cut short, before it or after it.
  SELECT "startDate", "frequency" INTO prev_start, prev_frequency
    FROM "DuesRate" WHERE "planId" = plan_id AND "startDate" < start ORDER BY "startDate" DESC LIMIT 1;
  SELECT "startDate" INTO next_start
    FROM "DuesRate" WHERE "planId" = plan_id AND "startDate" > start ORDER BY "startDate" LIMIT 1;
  IF TG_OP = 'DELETE' THEN
    IF prev_start IS NOT NULL AND next_start IS NOT NULL AND NOT rf_dues_rate_follows(prev_start, prev_frequency, next_start) THEN
      RAISE EXCEPTION 'RF_DUES_RATE_YEAR' USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
  END IF;
  IF (prev_start IS NOT NULL AND NOT rf_dues_rate_follows(prev_start, prev_frequency, start))
     OR (next_start IS NOT NULL AND NOT rf_dues_rate_follows(start, NEW."frequency", next_start)) THEN
    RAISE EXCEPTION 'RF_DUES_RATE_YEAR' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM "DuesPlan" WHERE "id" = plan_id AND "endDate" IS NOT NULL AND "endDate" <= start) THEN
    RAISE EXCEPTION 'RF_DUES_END' USING ERRCODE = '23514';
  END IF;
  NEW."createdAt" := clock_timestamp() AT TIME ZONE 'UTC';
  RETURN NEW;
END $$;
ALTER FUNCTION rf_dues_rate_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_dues_rate_guard BEFORE INSERT OR UPDATE OR DELETE ON "DuesRate"
  FOR EACH ROW EXECUTE FUNCTION rf_dues_rate_guard();

-- At commit: a plan has a rate.
CREATE FUNCTION rf_dues_plan_rated() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  plan_id text;
BEGIN
  IF TG_TABLE_NAME = 'DuesPlan' THEN
    plan_id := NEW."id";
  ELSE
    plan_id := OLD."planId";
  END IF;
  IF EXISTS (SELECT 1 FROM "DuesPlan" WHERE "id" = plan_id)
     AND NOT EXISTS (SELECT 1 FROM "DuesRate" WHERE "planId" = plan_id) THEN
    RAISE EXCEPTION 'RF_DUES_NO_RATE' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
ALTER FUNCTION rf_dues_plan_rated() SET search_path = public, pg_temp;
CREATE CONSTRAINT TRIGGER rf_dues_plan_rated AFTER INSERT ON "DuesPlan"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION rf_dues_plan_rated();
CREATE CONSTRAINT TRIGGER rf_dues_plan_rated AFTER DELETE ON "DuesRate"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION rf_dues_plan_rated();

-- Whom a plan concerns: under its fund. Added or removed, never changed.
CREATE FUNCTION rf_dues_place_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p RECORD;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'RF_DUES_PLACE_FIXED' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  SELECT "level"::text AS level, "unitId", "groupId" INTO p FROM "DuesPlan" WHERE "id" = NEW."planId";
  IF FOUND AND NOT (
       p.level = 'TROOP'
    OR (p.level = 'UNIT'  AND NEW."unitId" = p."unitId")
    OR (p.level = 'GROUP' AND NEW."unitId" = p."unitId" AND NEW."groupId" = p."groupId")) THEN
    RAISE EXCEPTION 'RF_DUES_PLACE' USING ERRCODE = '23514';
  END IF;
  NEW."createdAt" := clock_timestamp() AT TIME ZONE 'UTC';
  RETURN NEW;
END $$;
ALTER FUNCTION rf_dues_place_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_dues_place_guard BEFORE INSERT OR UPDATE OR DELETE ON "DuesPlanPlace"
  FOR EACH ROW EXECUTE FUNCTION rf_dues_place_guard();

-- ---------- an exemption ----------
-- One standing at a time for a member in a plan; cancelled, never deleted; then nothing changes.
CREATE FUNCTION rf_dues_exemption_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  now_utc timestamp(3) := clock_timestamp() AT TIME ZONE 'UTC';
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_DUES_INSERTED_CANCELLED' USING ERRCODE = '23514';
    END IF;
    NEW."createdAt" := now_utc;
  ELSE
    IF OLD."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_DUES_EXEMPTION_CANCELLED' USING ERRCODE = '23514';
    END IF;
    IF (NEW."id", NEW."planId", NEW."memberId", NEW."createdById", NEW."createdAt")
       IS DISTINCT FROM
       (OLD."id", OLD."planId", OLD."memberId", OLD."createdById", OLD."createdAt") THEN
      RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
    END IF;
    IF NEW."cancelledAt" IS NOT NULL THEN
      NEW."cancelledAt" := now_utc;
      RETURN NEW;
    END IF;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rf_dues:' || NEW."planId", 0));
  IF EXISTS (
    SELECT 1 FROM "DuesExemption"
     WHERE "planId" = NEW."planId" AND "memberId" = NEW."memberId" AND "id" <> NEW."id" AND "cancelledAt" IS NULL
       AND "fromDate" <= COALESCE(NEW."untilDate", 'infinity'::date)
       AND COALESCE("untilDate", 'infinity'::date) >= NEW."fromDate") THEN
    RAISE EXCEPTION 'RF_DUES_EXEMPTION_OVERLAP' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_dues_exemption_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_dues_exemption_guard BEFORE INSERT OR UPDATE OR DELETE ON "DuesExemption"
  FOR EACH ROW EXECUTE FUNCTION rf_dues_exemption_guard();

-- ---------- a payment ----------
CREATE FUNCTION rf_dues_payment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p RECORD;
  r RECORD;
  e RECORD;
  old_entry RECORD;
  share integer;
  expected numeric;
  period_end date;
  months integer;
  b RECORD;
  now_utc timestamp(3) := clock_timestamp() AT TIME ZONE 'UTC';
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_DUES_PAYMENT_CANCELLED' USING ERRCODE = '23514';
    END IF;
    IF (NEW."id", NEW."planId", NEW."memberId", NEW."periodStart", NEW."amount", NEW."currency", NEW."council",
        NEW."siblingRank", NEW."level", NEW."unitId", NEW."groupId", NEW."createdById", NEW."createdAt")
       IS DISTINCT FROM
       (OLD."id", OLD."planId", OLD."memberId", OLD."periodStart", OLD."amount", OLD."currency", OLD."council",
        OLD."siblingRank", OLD."level", OLD."unitId", OLD."groupId", OLD."createdById", OLD."createdAt") THEN
      RAISE EXCEPTION 'RF_DUES_PAYMENT_FIXED' USING ERRCODE = '23514';
    END IF;
    SELECT "date", "cancelledAt", "kind"::text AS kind, "direction"::text AS direction, "currency"::text AS currency,
           "level"::text AS level, "unitId", "groupId"
      INTO old_entry FROM "FundEntry" WHERE "id" = OLD."fundEntryId";
    IF NEW."fundEntryId" <> OLD."fundEntryId" THEN
      -- Re-recorded with the rest of its collection, when one of them was cancelled: its entry was cancelled,
      -- the new one is the same day's, in the same fund.
      SELECT "date", "cancelledAt", "kind"::text AS kind, "direction"::text AS direction, "currency"::text AS currency,
             "level"::text AS level, "unitId", "groupId"
        INTO e FROM "FundEntry" WHERE "id" = NEW."fundEntryId";
      IF NEW."cancelledAt" IS NOT NULL OR old_entry."cancelledAt" IS NULL OR NOT FOUND OR e."cancelledAt" IS NOT NULL
         OR e.kind <> 'DUES' OR e.direction <> 'IN' OR e.currency <> NEW."currency"::text OR e."date" <> old_entry."date"
         OR (e.level, e."unitId", e."groupId") IS DISTINCT FROM (NEW."level"::text, NEW."unitId", NEW."groupId") THEN
        RAISE EXCEPTION 'RF_DUES_PAYMENT_FIXED' USING ERRCODE = '23514';
      END IF;
    END IF;
    IF NEW."cancelledAt" IS NOT NULL THEN
      -- What the troop's treasurer audited stays: its entry's day.
      IF EXISTS (SELECT 1 FROM "FundAudit"
                  WHERE COALESCE("groupId", "unitId", '') = COALESCE(NEW."groupId", NEW."unitId", '')
                    AND "throughDate" >= old_entry."date") THEN
        RAISE EXCEPTION 'RF_FUND_AUDITED' USING ERRCODE = '23514';
      END IF;
      NEW."cancelledAt" := now_utc;
    END IF;
    RETURN NEW;
  END IF;

  -- A new payment.
  IF NEW."cancelledAt" IS NOT NULL THEN
    RAISE EXCEPTION 'RF_DUES_INSERTED_CANCELLED' USING ERRCODE = '23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rf_dues:' || NEW."planId", 0));
  SELECT "level"::text AS level, "unitId", "groupId", "collector"::text AS collector, "endDate"
    INTO p FROM "DuesPlan" WHERE "id" = NEW."planId";
  IF NOT FOUND THEN
    RETURN NEW; -- the foreign key refuses it
  END IF;

  -- A period of the plan: of the rate in force on its first day, counted from that rate's.
  SELECT "startDate", "frequency", "amount", "currency"::text AS currency, "siblingAmount", "councilAmount",
         "councilSiblingAmount", "siblingsFreeFrom", "councilSiblingsFreeFrom" INTO r
    FROM "DuesRate" WHERE "planId" = NEW."planId" AND "startDate" <= NEW."periodStart"
   ORDER BY "startDate" DESC LIMIT 1;
  IF NOT FOUND OR (p."endDate" IS NOT NULL AND NEW."periodStart" >= p."endDate") THEN
    RAISE EXCEPTION 'RF_DUES_PERIOD' USING ERRCODE = '23514';
  END IF;
  months := (EXTRACT(YEAR FROM NEW."periodStart")::int * 12 + EXTRACT(MONTH FROM NEW."periodStart")::int)
          - (EXTRACT(YEAR FROM r."startDate")::int * 12 + EXTRACT(MONTH FROM r."startDate")::int);
  IF (r."frequency" = 'WEEKLY' AND (NEW."periodStart" - r."startDate") % 7 <> 0)
     OR (r."frequency" <> 'WEEKLY' AND EXTRACT(DAY FROM NEW."periodStart") <> 1)
     OR (r."frequency" = 'YEARLY' AND months % 12 <> 0) THEN
    RAISE EXCEPTION 'RF_DUES_PERIOD' USING ERRCODE = '23514';
  END IF;
  -- Ending by the next rate's day: a week a change cuts is not owed.
  IF EXISTS (SELECT 1 FROM "DuesRate" WHERE "planId" = NEW."planId" AND "startDate" > NEW."periodStart"
                AND "startDate" < rf_dues_period_end(NEW."periodStart", r."frequency")) THEN
    RAISE EXCEPTION 'RF_DUES_PERIOD' USING ERRCODE = '23514';
  END IF;
  -- Paid ahead: a year at most.
  IF NEW."periodStart" > (now() AT TIME ZONE 'Asia/Beirut')::date + 366 THEN
    RAISE EXCEPTION 'RF_DUES_PERIOD_FAR' USING ERRCODE = '23514';
  END IF;

  -- Its amount: the rate's for the member then (a council member or not, their place among their siblings), less
  -- their exemption for that period; and it says which.
  period_end := rf_dues_period_end(NEW."periodStart", r."frequency");
  SELECT * INTO b FROM rf_dues_basis(NEW."planId", NEW."memberId", NEW."periodStart", period_end);
  SELECT "percent" INTO share FROM "DuesExemption"
   WHERE "planId" = NEW."planId" AND "memberId" = NEW."memberId" AND "cancelledAt" IS NULL
     AND "fromDate" <= NEW."periodStart" AND ("untilDate" IS NULL OR "untilDate" >= NEW."periodStart");
  expected := round(rf_dues_base(r."amount", r."siblingAmount", r."councilAmount", r."councilSiblingAmount",
                                 r."siblingsFreeFrom", r."councilSiblingsFreeFrom", b.council, b.rank, b.councils)
                    * (100 - COALESCE(share, 0)) / 100, CASE WHEN r.currency = 'USD' THEN 2 ELSE 0 END);
  IF expected <= 0 THEN
    RAISE EXCEPTION 'RF_DUES_EXEMPT' USING ERRCODE = '23514';
  END IF;
  IF NEW."currency"::text <> r.currency OR NEW."amount" <> expected
     OR NEW."council" <> b.council OR NEW."siblingRank" <> b.rank THEN
    RAISE EXCEPTION 'RF_DUES_AMOUNT' USING ERRCODE = '23514';
  END IF;

  -- Its collector: the fund's own treasurer, a unit's, or a group's (or the unit's).
  IF (p.collector = 'FUND'  AND (NEW."level"::text, NEW."unitId", NEW."groupId") IS DISTINCT FROM (p.level, p."unitId", p."groupId"))
     OR (p.collector = 'UNIT'  AND NEW."level" <> 'UNIT')
     OR (p.collector = 'GROUP' AND NEW."level" NOT IN ('UNIT', 'GROUP')) THEN
    RAISE EXCEPTION 'RF_DUES_COLLECTOR' USING ERRCODE = '23514';
  END IF;

  -- Its member, during the period: in a place the plan concerns and, unless the fund's treasurer collects, in
  -- the collector's.
  IF NOT EXISTS (
    SELECT 1
      FROM "UnitMembership" um
      JOIN "DuesPlanPlace" pp ON pp."planId" = NEW."planId" AND pp."unitId" = um."unitId"
     WHERE um."memberId" = NEW."memberId"
       AND um."startDate" < period_end AND (um."endDate" IS NULL OR um."endDate" > NEW."periodStart")
       AND (pp."groupId" IS NULL OR EXISTS (
             SELECT 1 FROM "GroupMembership" gm
              WHERE gm."unitMembershipId" = um."id" AND gm."groupId" = pp."groupId"
                AND gm."startDate" < period_end AND (gm."endDate" IS NULL OR gm."endDate" > NEW."periodStart")))
       AND (p.collector = 'FUND' OR (
             um."unitId" = NEW."unitId"
             AND (NEW."groupId" IS NULL OR EXISTS (
                   SELECT 1 FROM "GroupMembership" gc
                    WHERE gc."unitMembershipId" = um."id" AND gc."groupId" = NEW."groupId"
                      AND gc."startDate" < period_end AND (gc."endDate" IS NULL OR gc."endDate" > NEW."periodStart")))))) THEN
    RAISE EXCEPTION 'RF_DUES_NOT_CONCERNED' USING ERRCODE = '23514';
  END IF;

  -- Its collection: an entry of the collector's fund, money in, of the dues, standing and not audited.
  SELECT "date", "cancelledAt", "kind"::text AS kind, "direction"::text AS direction, "currency"::text AS currency,
         "level"::text AS level, "unitId", "groupId"
    INTO e FROM "FundEntry" WHERE "id" = NEW."fundEntryId";
  IF FOUND AND (e."cancelledAt" IS NOT NULL OR e.kind <> 'DUES' OR e.direction <> 'IN' OR e.currency <> NEW."currency"::text
                OR (e.level, e."unitId", e."groupId") IS DISTINCT FROM (NEW."level"::text, NEW."unitId", NEW."groupId")) THEN
    RAISE EXCEPTION 'RF_DUES_ENTRY' USING ERRCODE = '23514';
  END IF;
  IF FOUND AND EXISTS (SELECT 1 FROM "FundAudit"
                        WHERE COALESCE("groupId", "unitId", '') = COALESCE(NEW."groupId", NEW."unitId", '')
                          AND "throughDate" >= e."date") THEN
    RAISE EXCEPTION 'RF_FUND_AUDITED' USING ERRCODE = '23514';
  END IF;
  NEW."createdAt" := now_utc;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_dues_payment_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_dues_payment_guard BEFORE INSERT OR UPDATE OR DELETE ON "DuesPayment"
  FOR EACH ROW EXECUTE FUNCTION rf_dues_payment_guard();

-- ---------- a handover ----------
CREATE FUNCTION rf_fund_transfer_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  e RECORD;
  o RECORD;
  p RECORD;
  now_utc timestamp(3) := clock_timestamp() AT TIME ZONE 'UTC';
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."inEntryId" IS NOT NULL OR NEW."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_FUND_TRANSFER_INSERTED' USING ERRCODE = '23514';
    END IF;
    -- An archived group's fund takes nothing.
    IF EXISTS (SELECT 1 FROM "ScoutGroup" WHERE id = NEW."toGroupId" AND NOT "isActive") THEN
      RAISE EXCEPTION 'RF_FUND_GROUP_ARCHIVED' USING ERRCODE = '23514';
    END IF;
    -- The giver's entry: out of its fund, a handover, of this amount, standing.
    SELECT "cancelledAt", "kind"::text AS kind, "direction"::text AS direction, "amount", "currency"::text AS currency,
           "level"::text AS level, "unitId", "groupId"
      INTO e FROM "FundEntry" WHERE "id" = NEW."outEntryId";
    IF FOUND AND (e."cancelledAt" IS NOT NULL OR e.kind <> 'TRANSFER' OR e.direction <> 'OUT'
                  OR e."amount" <> NEW."amount" OR e.currency <> NEW."currency"::text
                  OR (e.level, e."unitId", e."groupId") IS DISTINCT FROM (NEW."fromLevel"::text, NEW."fromUnitId", NEW."fromGroupId")) THEN
      RAISE EXCEPTION 'RF_FUND_TRANSFER_ENTRY' USING ERRCODE = '23514';
    END IF;
    -- The dues it hands over: a plan of the receiving fund.
    IF NEW."planId" IS NOT NULL THEN
      SELECT "level"::text AS level, "unitId", "groupId" INTO p FROM "DuesPlan" WHERE "id" = NEW."planId";
      IF FOUND AND (p.level, p."unitId", p."groupId") IS DISTINCT FROM (NEW."toLevel"::text, NEW."toUnitId", NEW."toGroupId") THEN
        RAISE EXCEPTION 'RF_FUND_TRANSFER_PLAN' USING ERRCODE = '23514';
      END IF;
    END IF;
    NEW."createdAt" := now_utc;
    RETURN NEW;
  END IF;

  -- Received or cancelled once; then nothing changes.
  IF OLD."cancelledAt" IS NOT NULL OR OLD."receivedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'RF_FUND_TRANSFER_FIXED' USING ERRCODE = '23514';
  END IF;
  IF (NEW."id", NEW."fromLevel", NEW."fromUnitId", NEW."fromGroupId", NEW."toLevel", NEW."toUnitId", NEW."toGroupId",
      NEW."amount", NEW."currency", NEW."planId", NEW."note", NEW."outEntryId", NEW."createdById", NEW."createdAt")
     IS DISTINCT FROM
     (OLD."id", OLD."fromLevel", OLD."fromUnitId", OLD."fromGroupId", OLD."toLevel", OLD."toUnitId", OLD."toGroupId",
      OLD."amount", OLD."currency", OLD."planId", OLD."note", OLD."outEntryId", OLD."createdById", OLD."createdAt") THEN
    RAISE EXCEPTION 'RF_FUND_TRANSFER_FIXED' USING ERRCODE = '23514';
  END IF;
  IF NEW."inEntryId" IS NOT NULL THEN
    -- The receiver's entry: into its fund, a handover, of this amount, on the day it was given or later.
    SELECT "date" INTO o FROM "FundEntry" WHERE "id" = NEW."outEntryId";
    SELECT "date", "cancelledAt", "kind"::text AS kind, "direction"::text AS direction, "amount", "currency"::text AS currency,
           "level"::text AS level, "unitId", "groupId"
      INTO e FROM "FundEntry" WHERE "id" = NEW."inEntryId";
    IF FOUND AND (e."cancelledAt" IS NOT NULL OR e.kind <> 'TRANSFER' OR e.direction <> 'IN'
                  OR e."amount" <> NEW."amount" OR e.currency <> NEW."currency"::text OR e."date" < o."date"
                  OR (e.level, e."unitId", e."groupId") IS DISTINCT FROM (NEW."toLevel"::text, NEW."toUnitId", NEW."toGroupId")) THEN
      RAISE EXCEPTION 'RF_FUND_TRANSFER_ENTRY' USING ERRCODE = '23514';
    END IF;
    NEW."receivedAt" := now_utc;
  END IF;
  IF NEW."cancelledAt" IS NOT NULL THEN
    NEW."cancelledAt" := now_utc;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_fund_transfer_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_fund_transfer_guard BEFORE INSERT OR UPDATE OR DELETE ON "FundTransfer"
  FOR EACH ROW EXECUTE FUNCTION rf_fund_transfer_guard();

-- ---------- at commit: an entry agrees with its payments or its handover ----------
-- A collection's entry is the sum of its payments standing, and is cancelled only with all of them. A handover's
-- giver's entry stands while it does, and is cancelled with it; the receiver's always stands; each of the
-- handover's amount, the receiver's on the giver's day or later. Neither changes its kind.
CREATE FUNCTION rf_fund_entry_agrees(entry_id text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  e RECORD;
  pay RECORD;
  t RECORD;
  other date;
BEGIN
  SELECT * INTO e FROM "FundEntry" WHERE "id" = entry_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  SELECT count(*) AS total, count(*) FILTER (WHERE "cancelledAt" IS NULL) AS live,
         COALESCE(sum("amount") FILTER (WHERE "cancelledAt" IS NULL), 0) AS amount
    INTO pay FROM "DuesPayment" WHERE "fundEntryId" = entry_id;
  IF pay.total > 0 AND (
       (e."cancelledAt" IS NULL AND (pay.live = 0 OR pay.amount <> e."amount" OR e."kind" <> 'DUES' OR e."direction" <> 'IN'))
    OR (e."cancelledAt" IS NOT NULL AND pay.live > 0)) THEN
    RAISE EXCEPTION 'RF_DUES_ENTRY_TOTAL' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO t FROM "FundTransfer" WHERE "outEntryId" = entry_id;
  IF FOUND THEN
    IF (t."cancelledAt" IS NULL) <> (e."cancelledAt" IS NULL) OR e."kind" <> 'TRANSFER' OR e."direction" <> 'OUT'
       OR e."amount" <> t."amount" OR e."currency" <> t."currency" THEN
      RAISE EXCEPTION 'RF_FUND_TRANSFER_ENTRY' USING ERRCODE = '23514';
    END IF;
    IF t."inEntryId" IS NOT NULL THEN
      SELECT "date" INTO other FROM "FundEntry" WHERE "id" = t."inEntryId";
      IF other < e."date" THEN
        RAISE EXCEPTION 'RF_FUND_TRANSFER_ENTRY' USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;
  SELECT * INTO t FROM "FundTransfer" WHERE "inEntryId" = entry_id;
  IF FOUND THEN
    SELECT "date" INTO other FROM "FundEntry" WHERE "id" = t."outEntryId";
    IF e."cancelledAt" IS NOT NULL OR e."kind" <> 'TRANSFER' OR e."direction" <> 'IN'
       OR e."amount" <> t."amount" OR e."currency" <> t."currency" OR e."date" < other THEN
      RAISE EXCEPTION 'RF_FUND_TRANSFER_ENTRY' USING ERRCODE = '23514';
    END IF;
  END IF;
END $$;
ALTER FUNCTION rf_fund_entry_agrees(text) SET search_path = public, pg_temp;

CREATE FUNCTION rf_fund_entry_links() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'FundEntry' THEN
    PERFORM rf_fund_entry_agrees(NEW."id");
  ELSIF TG_TABLE_NAME = 'DuesPayment' THEN
    PERFORM rf_fund_entry_agrees(NEW."fundEntryId");
    IF TG_OP = 'UPDATE' AND OLD."fundEntryId" <> NEW."fundEntryId" THEN
      PERFORM rf_fund_entry_agrees(OLD."fundEntryId");
    END IF;
  ELSE
    PERFORM rf_fund_entry_agrees(NEW."outEntryId");
    IF NEW."inEntryId" IS NOT NULL THEN
      PERFORM rf_fund_entry_agrees(NEW."inEntryId");
    END IF;
  END IF;
  RETURN NULL;
END $$;
ALTER FUNCTION rf_fund_entry_links() SET search_path = public, pg_temp;
CREATE CONSTRAINT TRIGGER rf_fund_entry_links AFTER UPDATE ON "FundEntry"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION rf_fund_entry_links();
CREATE CONSTRAINT TRIGGER rf_fund_entry_links AFTER INSERT OR UPDATE ON "DuesPayment"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION rf_fund_entry_links();
CREATE CONSTRAINT TRIGGER rf_fund_entry_links AFTER INSERT OR UPDATE ON "FundTransfer"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION rf_fund_entry_links();

-- ---------- siblings ----------
-- A sibling group is never changed or deleted; a link is removed once, and then nothing changes.
CREATE FUNCTION rf_sibling_group_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  NEW."createdAt" := clock_timestamp() AT TIME ZONE 'UTC';
  RETURN NEW;
END $$;
ALTER FUNCTION rf_sibling_group_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_sibling_group_guard BEFORE INSERT OR UPDATE OR DELETE ON "SiblingGroup"
  FOR EACH ROW EXECUTE FUNCTION rf_sibling_group_guard();

CREATE FUNCTION rf_sibling_link_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  now_utc timestamp(3) := clock_timestamp() AT TIME ZONE 'UTC';
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."removedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_SIBLING_INSERTED_REMOVED' USING ERRCODE = '23514';
    END IF;
    NEW."createdAt" := now_utc;
    RETURN NEW;
  END IF;
  IF OLD."removedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'RF_SIBLING_REMOVED' USING ERRCODE = '23514';
  END IF;
  IF (NEW."id", NEW."groupId", NEW."memberId", NEW."createdById", NEW."createdAt")
     IS DISTINCT FROM
     (OLD."id", OLD."groupId", OLD."memberId", OLD."createdById", OLD."createdAt") THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF NEW."removedAt" IS NOT NULL THEN
    NEW."removedAt" := now_utc;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_sibling_link_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_sibling_link_guard BEFORE INSERT OR UPDATE OR DELETE ON "SiblingLink"
  FOR EACH ROW EXECUTE FUNCTION rf_sibling_link_guard();

-- ---------- the treasurers' roles, as they now read ----------
UPDATE "Role" r SET "description" = v.now
  FROM (VALUES
    ('role_troop_treasurer',
     'صندوق الفوج: قيوده وفواتيره وتقاريره، والاطّلاع على صناديق الوحدات والمجموعات وتدقيقها، والاطّلاع على صادر الفوج ووارده ومحاضر مجلسه. يضبطه عميد الفوج في «صلاحيات المهامّ».',
     'صندوق الفوج: قيوده وفواتيره وتقاريره واشتراكاته، واستلام ما تسلّمه الوحدات والمجموعات، والاطّلاع على صناديق الوحدات والمجموعات واشتراكاتها وتدقيقها، والاطّلاع على صادر الفوج ووارده ومحاضر مجلسه. يضبطه عميد الفوج في «صلاحيات المهامّ».'),
    ('role_unit_treasurer',
     'صندوق الوحدة: قيوده وفواتيره وتقاريره، والاطّلاع على صادر الوحدة وواردها ومحاضر مجلسها. يضبطه قائد الوحدة في «صلاحيات المهامّ».',
     'صندوق الوحدة: قيوده وفواتيره وتقاريره واشتراكاته، وجمع ما يجمعه من اشتراكات وتسليمه، والاطّلاع على صادر الوحدة وواردها ومحاضر مجلسها. يضبطه قائد الوحدة في «صلاحيات المهامّ».'),
    ('role_group_treasurer',
     'صندوق المجموعة: قيوده وفواتيره وتقاريره، والاطّلاع على صادر المجموعة وواردها ومحاضر اجتماعاتها. يضبطه قائدها في «صلاحيات المهامّ».',
     'صندوق المجموعة: قيوده وفواتيره وتقاريره واشتراكاته، وجمع ما يجمعه من اشتراكات وتسليمه، والاطّلاع على صادر المجموعة وواردها ومحاضر اجتماعاتها. يضبطه قائدها في «صلاحيات المهامّ».')
  ) AS v (role, shipped, now)
 WHERE r."id" = v.role AND r."description" = v.shipped;

-- ---------- no direct access through Supabase's API ----------
ALTER TABLE public."DuesPlan" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."DuesRate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."DuesPlanPlace" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."DuesExemption" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."DuesPayment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."FundTransfer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."SiblingGroup" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."SiblingLink" ENABLE ROW LEVEL SECURITY;
