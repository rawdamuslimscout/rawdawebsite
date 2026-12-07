-- Align the migration history with production.
--
-- "JoinSchedule"."leaders" was created by the first migration and removed from
-- the schema and the code on 2026-10-08 (commit 6326eab). Production no longer
-- has the column (verified in the 2026-12-06 backup), so on production this
-- statement does nothing. On databases built from the migration history it
-- removes that unused legacy column (an integer, default 1, never read since
-- 2026-10-08). No other table or column is touched.
ALTER TABLE "JoinSchedule" DROP COLUMN IF EXISTS "leaders";
