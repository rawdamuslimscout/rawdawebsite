-- =====================================================================
-- Scouting registry, increment 4a: profile sections 1–5 (personal, education,
-- address, employment, health and emergency contacts).
-- docs/platform/02-member-registry.md §4–§8; decisions in 06-decisions.md.
--
-- ADDITIVE: 11 new tables, 6 enums, and new NULLABLE columns on "Member"
-- (plus "isEmployed", NOT NULL with the default 'NOT_PROVIDED', which every
-- existing row gets). No existing column, row or rule changes.
--
-- Rules that hold even if the application has a bug:
--   - a row of a multi-row section (address, education, job, emergency
--     contact) is never deleted and never moves to another member; a wrong
--     row is marked removed, with who and why, and can't change afterwards;
--   - one current address per member; a current address or job has no end
--     date; periods end on or after they start;
--   - a health "details" text exists only while its question is answered YES;
--   - normalized phone numbers are E.164; schedule times are HH:MM;
--   - the family and health rows of a member are never deleted;
--   - the keys of the reference lists never change.
--
-- Rollback (rehearsed), in one transaction and in this order: DROP the 11
-- new "Member" columns first (placeOfBirth, maritalStatus, personalPhone,
-- personalPhoneE164, personalPhoneSource, email, nationalityId,
-- nationalityOther, civilRegistryNumber, civilRegistryPlace, isEmployed:
-- nationalityId references Nationality); then the 11 tables (MemberFamily,
-- EmergencyContact, MemberHealthProfile, MemberAddress, MemberEducation,
-- MemberEmployment, Nationality, Governorate, InstitutionType,
-- QualificationType, JobTitle); the 6 enums (MaritalStatus, PhoneSource,
-- Answer, BloodType, GraduationStatus, Weekday); the functions
-- rf_profile_row_guard(), rf_profile_one_guard(), rf_reference_key_guard();
-- then delete this migration's row from _prisma_migrations. Data entered in
-- these sections meanwhile is lost: roll forward instead once it holds data.
-- =====================================================================

-- CreateEnum
CREATE TYPE "MaritalStatus" AS ENUM ('SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED');

-- CreateEnum
CREATE TYPE "PhoneSource" AS ENUM ('OWN', 'FATHER', 'MOTHER', 'NONE');

-- CreateEnum
CREATE TYPE "Answer" AS ENUM ('YES', 'NO', 'UNKNOWN', 'NOT_PROVIDED');

-- CreateEnum
CREATE TYPE "BloodType" AS ENUM ('A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "GraduationStatus" AS ENUM ('STUDYING', 'GRADUATED', 'DISCONTINUED');

-- CreateEnum
CREATE TYPE "Weekday" AS ENUM ('MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN');

-- AlterTable
ALTER TABLE "Member" ADD COLUMN     "civilRegistryNumber" TEXT,
ADD COLUMN     "civilRegistryPlace" TEXT,
ADD COLUMN     "email" TEXT,
ADD COLUMN     "isEmployed" "Answer" NOT NULL DEFAULT 'NOT_PROVIDED',
ADD COLUMN     "maritalStatus" "MaritalStatus",
ADD COLUMN     "nationalityId" TEXT,
ADD COLUMN     "nationalityOther" TEXT,
ADD COLUMN     "personalPhone" TEXT,
ADD COLUMN     "personalPhoneE164" TEXT,
ADD COLUMN     "personalPhoneSource" "PhoneSource",
ADD COLUMN     "placeOfBirth" TEXT;

-- CreateTable
CREATE TABLE "Nationality" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL,
    "labelEn" TEXT,
    "isOther" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Nationality_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Governorate" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL,
    "labelEn" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Governorate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstitutionType" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL,
    "labelEn" TEXT,
    "isOther" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "InstitutionType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QualificationType" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL,
    "labelEn" TEXT,
    "isOther" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "QualificationType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobTitle" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL,
    "labelEn" TEXT,
    "isOther" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "JobTitle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberFamily" (
    "memberId" TEXT NOT NULL,
    "motherMaidenName" TEXT,
    "fatherPhone" TEXT,
    "fatherPhoneE164" TEXT,
    "motherPhone" TEXT,
    "motherPhoneE164" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MemberFamily_pkey" PRIMARY KEY ("memberId")
);

-- CreateTable
CREATE TABLE "EmergencyContact" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "relationship" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "phoneE164" TEXT,
    "altPhone" TEXT,
    "altPhoneE164" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removeReason" TEXT,

    CONSTRAINT "EmergencyContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberHealthProfile" (
    "memberId" TEXT NOT NULL,
    "bloodType" "BloodType",
    "tripleVaccine" "Answer" NOT NULL DEFAULT 'NOT_PROVIDED',
    "polioVaccine" "Answer" NOT NULL DEFAULT 'NOT_PROVIDED',
    "otherVaccines" "Answer" NOT NULL DEFAULT 'NOT_PROVIDED',
    "chronicDiseases" "Answer" NOT NULL DEFAULT 'NOT_PROVIDED',
    "chronicDiseasesDetails" TEXT,
    "medicalGlasses" "Answer" NOT NULL DEFAULT 'NOT_PROVIDED',
    "medicalGlassesDetails" TEXT,
    "surgery" "Answer" NOT NULL DEFAULT 'NOT_PROVIDED',
    "surgeryDetails" TEXT,
    "regularMedication" "Answer" NOT NULL DEFAULT 'NOT_PROVIDED',
    "regularMedicationDetails" TEXT,
    "medicationAllergies" "Answer" NOT NULL DEFAULT 'NOT_PROVIDED',
    "medicationAllergiesDetails" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MemberHealthProfile_pkey" PRIMARY KEY ("memberId")
);

-- CreateTable
CREATE TABLE "MemberAddress" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "addressType" TEXT,
    "governorateId" TEXT,
    "district" TEXT,
    "neighborhood" TEXT,
    "street" TEXT,
    "building" TEXT,
    "floor" TEXT,
    "landline" TEXT,
    "landlineE164" TEXT,
    "isCurrent" BOOLEAN NOT NULL DEFAULT true,
    "startDate" DATE,
    "endDate" DATE,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removeReason" TEXT,

    CONSTRAINT "MemberAddress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberEducation" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "institutionName" TEXT NOT NULL,
    "institutionTypeId" TEXT,
    "currentLevel" TEXT,
    "specialization" TEXT,
    "qualificationTypeId" TEXT,
    "graduationStatus" "GraduationStatus",
    "startDate" DATE,
    "graduationDate" DATE,
    "isCurrent" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removeReason" TEXT,

    CONSTRAINT "MemberEducation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberEmployment" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "isCurrent" BOOLEAN NOT NULL DEFAULT true,
    "employerName" TEXT NOT NULL,
    "employerAddress" TEXT,
    "employerPhone" TEXT,
    "jobTitleId" TEXT,
    "jobTitleOther" TEXT,
    "jobCategory" TEXT,
    "employmentType" TEXT,
    "startDate" DATE,
    "endDate" DATE,
    "scheduleStart" TEXT,
    "scheduleEnd" TEXT,
    "scheduleNote" TEXT,
    "workdays" "Weekday"[],
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removeReason" TEXT,

    CONSTRAINT "MemberEmployment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Nationality_key_key" ON "Nationality"("key");

-- CreateIndex
CREATE UNIQUE INDEX "Governorate_key_key" ON "Governorate"("key");

-- CreateIndex
CREATE UNIQUE INDEX "InstitutionType_key_key" ON "InstitutionType"("key");

-- CreateIndex
CREATE UNIQUE INDEX "QualificationType_key_key" ON "QualificationType"("key");

-- CreateIndex
CREATE UNIQUE INDEX "JobTitle_key_key" ON "JobTitle"("key");

-- CreateIndex
CREATE INDEX "EmergencyContact_memberId_idx" ON "EmergencyContact"("memberId");

-- CreateIndex
CREATE INDEX "MemberAddress_memberId_idx" ON "MemberAddress"("memberId");

-- CreateIndex
CREATE INDEX "MemberAddress_governorateId_idx" ON "MemberAddress"("governorateId");

-- CreateIndex
CREATE INDEX "MemberEducation_memberId_idx" ON "MemberEducation"("memberId");

-- CreateIndex
CREATE INDEX "MemberEmployment_memberId_idx" ON "MemberEmployment"("memberId");

-- CreateIndex
CREATE INDEX "Member_civilRegistryNumber_civilRegistryPlace_idx" ON "Member"("civilRegistryNumber", "civilRegistryPlace");

-- CreateIndex
CREATE INDEX "Member_personalPhoneE164_idx" ON "Member"("personalPhoneE164");

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_nationalityId_fkey" FOREIGN KEY ("nationalityId") REFERENCES "Nationality"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberFamily" ADD CONSTRAINT "MemberFamily_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmergencyContact" ADD CONSTRAINT "EmergencyContact_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberHealthProfile" ADD CONSTRAINT "MemberHealthProfile_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberAddress" ADD CONSTRAINT "MemberAddress_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberAddress" ADD CONSTRAINT "MemberAddress_governorateId_fkey" FOREIGN KEY ("governorateId") REFERENCES "Governorate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberEducation" ADD CONSTRAINT "MemberEducation_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberEducation" ADD CONSTRAINT "MemberEducation_institutionTypeId_fkey" FOREIGN KEY ("institutionTypeId") REFERENCES "InstitutionType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberEducation" ADD CONSTRAINT "MemberEducation_qualificationTypeId_fkey" FOREIGN KEY ("qualificationTypeId") REFERENCES "QualificationType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberEmployment" ADD CONSTRAINT "MemberEmployment_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberEmployment" ADD CONSTRAINT "MemberEmployment_jobTitleId_fkey" FOREIGN KEY ("jobTitleId") REFERENCES "JobTitle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =====================================================================
-- Database rules
-- =====================================================================

-- ---------- formats ----------
ALTER TABLE "Member" ADD CONSTRAINT "Member_phone_e164" CHECK ("personalPhoneE164" IS NULL OR "personalPhoneE164" ~ '^\+[1-9][0-9]{6,14}$');
ALTER TABLE "MemberFamily"
  ADD CONSTRAINT "MemberFamily_father_e164" CHECK ("fatherPhoneE164" IS NULL OR "fatherPhoneE164" ~ '^\+[1-9][0-9]{6,14}$'),
  ADD CONSTRAINT "MemberFamily_mother_e164" CHECK ("motherPhoneE164" IS NULL OR "motherPhoneE164" ~ '^\+[1-9][0-9]{6,14}$');
ALTER TABLE "EmergencyContact"
  ADD CONSTRAINT "EmergencyContact_phone_e164" CHECK ("phoneE164" IS NULL OR "phoneE164" ~ '^\+[1-9][0-9]{6,14}$'),
  ADD CONSTRAINT "EmergencyContact_alt_e164" CHECK ("altPhoneE164" IS NULL OR "altPhoneE164" ~ '^\+[1-9][0-9]{6,14}$'),
  ADD CONSTRAINT "EmergencyContact_required" CHECK (btrim("fullName") <> '' AND btrim("relationship") <> '' AND btrim("phone") <> '');
ALTER TABLE "MemberAddress"
  ADD CONSTRAINT "MemberAddress_landline_e164" CHECK ("landlineE164" IS NULL OR "landlineE164" ~ '^\+[1-9][0-9]{6,14}$'),
  ADD CONSTRAINT "MemberAddress_period" CHECK ("endDate" IS NULL OR "startDate" IS NULL OR "endDate" >= "startDate"),
  ADD CONSTRAINT "MemberAddress_current_open" CHECK (NOT "isCurrent" OR "endDate" IS NULL);
ALTER TABLE "MemberEducation"
  ADD CONSTRAINT "MemberEducation_required" CHECK (btrim("institutionName") <> ''),
  ADD CONSTRAINT "MemberEducation_period" CHECK ("graduationDate" IS NULL OR "startDate" IS NULL OR "graduationDate" >= "startDate");
ALTER TABLE "MemberEmployment"
  ADD CONSTRAINT "MemberEmployment_required" CHECK (btrim("employerName") <> ''),
  ADD CONSTRAINT "MemberEmployment_period" CHECK ("endDate" IS NULL OR "startDate" IS NULL OR "endDate" >= "startDate"),
  ADD CONSTRAINT "MemberEmployment_current_open" CHECK (NOT "isCurrent" OR "endDate" IS NULL),
  ADD CONSTRAINT "MemberEmployment_times" CHECK (
        ("scheduleStart" IS NULL OR "scheduleStart" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
    AND ("scheduleEnd"   IS NULL OR "scheduleEnd"   ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'));

-- ---------- health: details only with a YES ----------
ALTER TABLE "MemberHealthProfile" ADD CONSTRAINT "MemberHealthProfile_details_need_yes" CHECK (
      ("chronicDiseasesDetails"     IS NULL OR "chronicDiseases"     = 'YES')
  AND ("medicalGlassesDetails"      IS NULL OR "medicalGlasses"      = 'YES')
  AND ("surgeryDetails"             IS NULL OR "surgery"             = 'YES')
  AND ("regularMedicationDetails"   IS NULL OR "regularMedication"   = 'YES')
  AND ("medicationAllergiesDetails" IS NULL OR "medicationAllergies" = 'YES'));

-- ---------- removal: recorded, with a reason ----------
ALTER TABLE "EmergencyContact" ADD CONSTRAINT "EmergencyContact_removal" CHECK (
  ("removedAt" IS NULL) = ("removedById" IS NULL) AND ("removedAt" IS NULL) = ("removeReason" IS NULL)
  AND ("removeReason" IS NULL OR btrim("removeReason") <> ''));
ALTER TABLE "MemberAddress" ADD CONSTRAINT "MemberAddress_removal" CHECK (
  ("removedAt" IS NULL) = ("removedById" IS NULL) AND ("removedAt" IS NULL) = ("removeReason" IS NULL)
  AND ("removeReason" IS NULL OR btrim("removeReason") <> ''));
ALTER TABLE "MemberEducation" ADD CONSTRAINT "MemberEducation_removal" CHECK (
  ("removedAt" IS NULL) = ("removedById" IS NULL) AND ("removedAt" IS NULL) = ("removeReason" IS NULL)
  AND ("removeReason" IS NULL OR btrim("removeReason") <> ''));
ALTER TABLE "MemberEmployment" ADD CONSTRAINT "MemberEmployment_removal" CHECK (
  ("removedAt" IS NULL) = ("removedById" IS NULL) AND ("removedAt" IS NULL) = ("removeReason" IS NULL)
  AND ("removeReason" IS NULL OR btrim("removeReason") <> ''));

-- One current (not removed) address per member.
CREATE UNIQUE INDEX "MemberAddress_one_current" ON "MemberAddress" ("memberId") WHERE "isCurrent" AND "removedAt" IS NULL;

-- ---------- rows of multi-row sections: never deleted, never moved, frozen once removed ----------
CREATE FUNCTION rf_profile_row_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."removedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_PROFILE_INSERTED_REMOVED (%)', TG_TABLE_NAME USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."memberId" <> OLD."memberId" OR NEW."createdAt" <> OLD."createdAt"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById" THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF OLD."removedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'RF_HISTORY_REOPEN_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_profile_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "EmergencyContact"
  FOR EACH ROW EXECUTE FUNCTION rf_profile_row_guard();
CREATE TRIGGER rf_profile_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "MemberAddress"
  FOR EACH ROW EXECUTE FUNCTION rf_profile_row_guard();
CREATE TRIGGER rf_profile_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "MemberEducation"
  FOR EACH ROW EXECUTE FUNCTION rf_profile_row_guard();
CREATE TRIGGER rf_profile_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "MemberEmployment"
  FOR EACH ROW EXECUTE FUNCTION rf_profile_row_guard();

-- ---------- one-per-member rows (family, health): never deleted, never moved ----------
CREATE FUNCTION rf_profile_one_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF NEW."memberId" <> OLD."memberId" OR NEW."createdAt" <> OLD."createdAt" THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_profile_one_guard BEFORE UPDATE OR DELETE ON "MemberFamily"
  FOR EACH ROW EXECUTE FUNCTION rf_profile_one_guard();
CREATE TRIGGER rf_profile_one_guard BEFORE UPDATE OR DELETE ON "MemberHealthProfile"
  FOR EACH ROW EXECUTE FUNCTION rf_profile_one_guard();

-- ---------- reference lists: keys are stable (imports and reports use them) ----------
CREATE FUNCTION rf_reference_key_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."key" <> OLD."key" OR NEW."id" <> OLD."id" THEN
    RAISE EXCEPTION 'RF_REFERENCE_KEY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_reference_key_guard BEFORE UPDATE ON "Nationality"
  FOR EACH ROW EXECUTE FUNCTION rf_reference_key_guard();
CREATE TRIGGER rf_reference_key_guard BEFORE UPDATE ON "Governorate"
  FOR EACH ROW EXECUTE FUNCTION rf_reference_key_guard();
CREATE TRIGGER rf_reference_key_guard BEFORE UPDATE ON "InstitutionType"
  FOR EACH ROW EXECUTE FUNCTION rf_reference_key_guard();
CREATE TRIGGER rf_reference_key_guard BEFORE UPDATE ON "QualificationType"
  FOR EACH ROW EXECUTE FUNCTION rf_reference_key_guard();
CREATE TRIGGER rf_reference_key_guard BEFORE UPDATE ON "JobTitle"
  FOR EACH ROW EXECUTE FUNCTION rf_reference_key_guard();

ALTER TABLE "Nationality"       ADD CONSTRAINT "Nationality_key_format"       CHECK ("key" ~ '^[a-z][a-z0-9_]{1,62}$' AND btrim("labelAr") <> '');
ALTER TABLE "Governorate"       ADD CONSTRAINT "Governorate_key_format"       CHECK ("key" ~ '^[a-z][a-z0-9_]{1,62}$' AND btrim("labelAr") <> '');
ALTER TABLE "InstitutionType"   ADD CONSTRAINT "InstitutionType_key_format"   CHECK ("key" ~ '^[a-z][a-z0-9_]{1,62}$' AND btrim("labelAr") <> '');
ALTER TABLE "QualificationType" ADD CONSTRAINT "QualificationType_key_format" CHECK ("key" ~ '^[a-z][a-z0-9_]{1,62}$' AND btrim("labelAr") <> '');
ALTER TABLE "JobTitle"          ADD CONSTRAINT "JobTitle_key_format"          CHECK ("key" ~ '^[a-z][a-z0-9_]{1,62}$' AND btrim("labelAr") <> '');

ALTER FUNCTION rf_profile_row_guard()   SET search_path = public, pg_temp;
ALTER FUNCTION rf_profile_one_guard()   SET search_path = public, pg_temp;
ALTER FUNCTION rf_reference_key_guard() SET search_path = public, pg_temp;

-- =====================================================================
-- Reference lists, as on the official form (02-member-registry.md §4)
-- =====================================================================

INSERT INTO "Nationality" ("id", "key", "labelAr", "labelEn", "isOther", "order") VALUES
  ('nat_lebanese',    'lebanese',    'لبناني',  'Lebanese',    false, 10),
  ('nat_syrian',      'syrian',      'سوري',    'Syrian',      false, 20),
  ('nat_palestinian', 'palestinian', 'فلسطيني', 'Palestinian', false, 30),
  ('nat_other',       'other',       'أخرى',    'Other',       true,  90);

-- Lebanon's governorates (to confirm against the form's list).
INSERT INTO "Governorate" ("id", "key", "labelAr", "labelEn", "order") VALUES
  ('gov_beirut',         'beirut',         'بيروت',         'Beirut',          10),
  ('gov_mount_lebanon',  'mount_lebanon',  'جبل لبنان',     'Mount Lebanon',   20),
  ('gov_north',          'north',          'الشمال',        'North',           30),
  ('gov_akkar',          'akkar',          'عكار',          'Akkar',           40),
  ('gov_bekaa',          'bekaa',          'البقاع',        'Beqaa',           50),
  ('gov_baalbek_hermel', 'baalbek_hermel', 'بعلبك الهرمل',  'Baalbek-Hermel',  60),
  ('gov_south',          'south',          'الجنوب',        'South',           70),
  ('gov_nabatieh',       'nabatieh',       'النبطية',       'Nabatieh',        80);

INSERT INTO "InstitutionType" ("id", "key", "labelAr", "labelEn", "isOther", "order") VALUES
  ('inst_school',     'school',     'مدرسة',       'School',            false, 10),
  ('inst_secondary',  'secondary',  'ثانوية',      'Secondary school',  false, 20),
  ('inst_university', 'university', 'جامعة',       'University',        false, 30),
  ('inst_vocational', 'vocational', 'معهد مهني',   'Vocational institute', false, 40),
  ('inst_other',      'other',      'أخرى',        'Other',             true,  90);

INSERT INTO "QualificationType" ("id", "key", "labelAr", "labelEn", "isOther", "order") VALUES
  ('qual_secondary',  'secondary',  'ثانوية عامة',  'Baccalaureate',         false, 10),
  ('qual_technical',  'technical',  'شهادة فنية',   'Technical certificate', false, 20),
  ('qual_bachelor',   'bachelor',   'إجازة جامعية', 'Bachelor''s degree',    false, 30),
  ('qual_diploma',    'diploma',    'دبلوم',        'Diploma',               false, 40),
  ('qual_master',     'master',     'ماستر',        'Master''s degree',      false, 50),
  ('qual_other',      'other',      'أخرى',         'Other',                 true,  90);

INSERT INTO "JobTitle" ("id", "key", "labelAr", "labelEn", "isOther", "order") VALUES
  ('job_administrative', 'administrative', 'إداري',   'Administrative', false, 10),
  ('job_accountant',     'accountant',     'محاسب',   'Accountant',     false, 20),
  ('job_secretary',      'secretary',      'سكرتير',  'Secretary',      false, 30),
  ('job_technician',     'technician',     'فني',     'Technician',     false, 40),
  ('job_it',             'it',             'IT',      'IT',             false, 50),
  ('job_worker',         'worker',         'عامل',    'Worker',         false, 60),
  ('job_supervisor',     'supervisor',     'مشرف',    'Supervisor',     false, 70),
  ('job_trainer',        'trainer',        'مدرب',    'Trainer',        false, 80),
  ('job_sales',          'sales',          'مبيعات',  'Sales',          false, 90),
  ('job_guard',          'guard',          'حارس',    'Guard',          false, 100),
  ('job_driver',         'driver',         'سائق',    'Driver',         false, 110),
  ('job_nanny',          'nanny',          'مربية',   'Nanny',          false, 120),
  ('job_teacher',        'teacher',        'معلم',    'Teacher',        false, 130),
  ('job_other',          'other',          'أخرى',    'Other',          true,  190);

-- ---------- no direct access through Supabase's API ----------
ALTER TABLE public."Nationality"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Governorate"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."InstitutionType"     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."QualificationType"   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."JobTitle"            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."MemberFamily"        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."EmergencyContact"    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."MemberHealthProfile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."MemberAddress"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."MemberEducation"     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."MemberEmployment"    ENABLE ROW LEVEL SECURITY;
