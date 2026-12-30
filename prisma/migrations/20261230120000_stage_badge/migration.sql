-- =====================================================================
-- A short label on a stage's card on the home page («قريبًا», …),
-- edited from «المراحل الكشفية» in the admin. Empty = no label.
-- ADDITIVE: one column with a default; one row's label set
-- (الجوّالة والدليلات, at the troop's request, only if still empty).
-- Rollback: ALTER TABLE "ScoutStage" DROP COLUMN "badge";
-- =====================================================================

-- AlterTable
ALTER TABLE "ScoutStage" ADD COLUMN     "badge" TEXT NOT NULL DEFAULT '';

UPDATE "ScoutStage" SET "badge" = 'قريبًا' WHERE "slug" = 'jawwala-dalilat' AND "badge" = '';
