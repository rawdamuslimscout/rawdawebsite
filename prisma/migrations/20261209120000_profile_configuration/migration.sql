-- =====================================================================
-- Scouting registry, increment 4d: the configurable profile (form builder).
-- docs/platform/03-form-builder.md; decisions in 06-decisions.md.
--
-- ADDITIVE for the data: 11 new tables (the versioned configuration and the
-- custom fields' values), 6 enums, 1 nullable column on "SectionReview"
-- (schemaVersionId). No member data changes. Seeded: version 1, PUBLISHED,
-- with the nine sections of increment 4c and 38 core fields carrying exactly
-- increment 4c's required fields and explicit answers, so nothing changes in
-- completion or verification at deploy.
-- TWO RULE CHANGES of increment 4c, made stricter or equivalent: the section
-- keys of "SectionState" and "SectionReview" and the field keys of
-- "MemberFieldResponse" become foreign keys to the configuration (instead
-- of a fixed list or a format), and rf_member_verified_guard() checks the
-- enabled sections of the published configuration (instead of a fixed
-- list of nine; version 1 has exactly those nine).
--
-- Rules that hold even if the application has a bug:
--   - one DRAFT and one PUBLISHED configuration at most; a published or
--     superseded configuration is frozen and never deleted;
--   - keys of sections, fields and options never change and are never
--     reused; nothing of them is ever deleted;
--   - a field's type, section and sensitivity floor never change; a field
--     is never less sensitive than its floor; health fields are HEALTH and
--     stay in the health section; a field required by the domain stays
--     required; a core field stays enabled at its floor (version 1 of the
--     builder);
--   - a custom value uses the one column its field's type uses; a selected
--     option belongs to the value's field; a single select holds one
--     option; values are never deleted (cleared instead).
--
-- Rollback (rehearsed), in one transaction and in this order: DROP the
-- foreign keys "MemberFieldResponse_fieldKey_fkey",
-- "SectionState_sectionKey_fkey", "SectionReview_sectionKey_fkey" and
-- "SectionReview_schemaVersionId_fkey" and the column
-- "SectionReview"."schemaVersionId"; put back the CHECK constraints
-- "SectionState_key" and "SectionReview_key" and the previous body of
-- rf_member_verified_guard() (increment 4c's text, with its fixed
-- search_path set again); DROP the 11 tables
-- (CustomFieldValueOption, CustomFieldValue, FieldAccessRule,
-- FieldCondition, OptionVersion, FieldOption, FieldVersion,
-- FieldDefinition, SectionVersion, ProfileSection, ProfileSchemaVersion),
-- then the functions of this migration (rf_sensitivity_rank,
-- rf_section_floor, rf_config_version_guard, rf_config_row_guard,
-- rf_profile_section_guard, rf_field_definition_guard,
-- rf_field_option_guard, rf_field_version_guard, rf_custom_value_guard,
-- rf_custom_value_option_guard: two of them use the enums), then the 6
-- enums (SchemaVersionStatus, FieldSource, FieldDataType, Sensitivity,
-- ConditionOperator, FieldAccess); then delete this migration's row from
-- _prisma_migrations. Possible only while no section of the troop's own
-- exists and no review or answer refers to one; custom values and
-- configuration versions are lost: roll forward instead once they exist.
-- =====================================================================

-- CreateEnum
CREATE TYPE "SchemaVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "FieldSource" AS ENUM ('CORE', 'CUSTOM');

-- CreateEnum
CREATE TYPE "FieldDataType" AS ENUM ('TEXT', 'LONG_TEXT', 'INTEGER', 'DECIMAL', 'DATE', 'DATETIME', 'PHONE', 'EMAIL', 'URL', 'ANSWER', 'SINGLE_SELECT', 'MULTI_SELECT', 'RECORDS');

-- CreateEnum
CREATE TYPE "Sensitivity" AS ENUM ('GENERAL', 'PERSONAL', 'RESTRICTED', 'HEALTH');

-- CreateEnum
CREATE TYPE "ConditionOperator" AS ENUM ('EQUALS', 'NOT_EQUALS', 'IN', 'IS_ANSWERED', 'IS_YES', 'IS_NO');

-- CreateEnum
CREATE TYPE "FieldAccess" AS ENUM ('VIEW', 'EDIT');

-- AlterTable
ALTER TABLE "SectionReview" ADD COLUMN     "schemaVersionId" TEXT;

-- CreateTable
CREATE TABLE "ProfileSchemaVersion" (
    "id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "status" "SchemaVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedById" TEXT,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "ProfileSchemaVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProfileSection" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "isCore" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProfileSection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SectionVersion" (
    "id" TEXT NOT NULL,
    "schemaVersionId" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL,
    "labelEn" TEXT,
    "descriptionAr" TEXT NOT NULL DEFAULT '',
    "order" INTEGER NOT NULL DEFAULT 0,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "SectionVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FieldDefinition" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "source" "FieldSource" NOT NULL,
    "dataType" "FieldDataType" NOT NULL,
    "sectionId" TEXT NOT NULL,
    "sensitivityFloor" "Sensitivity" NOT NULL,
    "lockedRequired" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FieldDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FieldVersion" (
    "id" TEXT NOT NULL,
    "schemaVersionId" TEXT NOT NULL,
    "fieldId" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL,
    "labelEn" TEXT,
    "helpAr" TEXT NOT NULL DEFAULT '',
    "order" INTEGER NOT NULL DEFAULT 0,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "isRequired" BOOLEAN NOT NULL DEFAULT false,
    "allowUnknown" BOOLEAN NOT NULL DEFAULT false,
    "allowNotApplicable" BOOLEAN NOT NULL DEFAULT false,
    "displayAs" TEXT,
    "minNumber" DECIMAL(65,30),
    "maxNumber" DECIMAL(65,30),
    "minLength" INTEGER,
    "maxLength" INTEGER,
    "sensitivity" "Sensitivity" NOT NULL,
    "isExportable" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "FieldVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FieldOption" (
    "id" TEXT NOT NULL,
    "fieldId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FieldOption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OptionVersion" (
    "id" TEXT NOT NULL,
    "schemaVersionId" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL,
    "labelEn" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "OptionVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FieldCondition" (
    "id" TEXT NOT NULL,
    "schemaVersionId" TEXT NOT NULL,
    "fieldId" TEXT NOT NULL,
    "dependsOnFieldId" TEXT NOT NULL,
    "operator" "ConditionOperator" NOT NULL,
    "values" TEXT[],

    CONSTRAINT "FieldCondition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FieldAccessRule" (
    "id" TEXT NOT NULL,
    "schemaVersionId" TEXT NOT NULL,
    "fieldId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "access" "FieldAccess" NOT NULL,

    CONSTRAINT "FieldAccessRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomFieldValue" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "fieldId" TEXT NOT NULL,
    "fieldSource" "FieldSource" NOT NULL DEFAULT 'CUSTOM',
    "valueText" TEXT,
    "valueNumber" DECIMAL(65,30),
    "valueDate" DATE,
    "valueDateTime" TIMESTAMP(3),
    "valueAnswer" "Answer",
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomFieldValue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomFieldValueOption" (
    "valueId" TEXT NOT NULL,
    "fieldId" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,

    CONSTRAINT "CustomFieldValueOption_pkey" PRIMARY KEY ("valueId","optionId")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProfileSchemaVersion_number_key" ON "ProfileSchemaVersion"("number");

-- CreateIndex
CREATE UNIQUE INDEX "ProfileSection_key_key" ON "ProfileSection"("key");

-- CreateIndex
CREATE UNIQUE INDEX "SectionVersion_schemaVersionId_sectionId_key" ON "SectionVersion"("schemaVersionId", "sectionId");

-- CreateIndex
CREATE UNIQUE INDEX "FieldDefinition_key_key" ON "FieldDefinition"("key");

-- CreateIndex
CREATE UNIQUE INDEX "FieldDefinition_id_source_key" ON "FieldDefinition"("id", "source");

-- CreateIndex
CREATE UNIQUE INDEX "FieldVersion_schemaVersionId_fieldId_key" ON "FieldVersion"("schemaVersionId", "fieldId");

-- CreateIndex
CREATE UNIQUE INDEX "FieldOption_fieldId_key_key" ON "FieldOption"("fieldId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "FieldOption_id_fieldId_key" ON "FieldOption"("id", "fieldId");

-- CreateIndex
CREATE UNIQUE INDEX "OptionVersion_schemaVersionId_optionId_key" ON "OptionVersion"("schemaVersionId", "optionId");

-- CreateIndex
CREATE INDEX "FieldCondition_schemaVersionId_fieldId_idx" ON "FieldCondition"("schemaVersionId", "fieldId");

-- CreateIndex
CREATE UNIQUE INDEX "FieldAccessRule_schemaVersionId_fieldId_roleId_access_key" ON "FieldAccessRule"("schemaVersionId", "fieldId", "roleId", "access");

-- CreateIndex
CREATE INDEX "CustomFieldValue_fieldId_idx" ON "CustomFieldValue"("fieldId");

-- CreateIndex
CREATE UNIQUE INDEX "CustomFieldValue_memberId_fieldId_key" ON "CustomFieldValue"("memberId", "fieldId");

-- CreateIndex
CREATE UNIQUE INDEX "CustomFieldValue_id_fieldId_key" ON "CustomFieldValue"("id", "fieldId");

-- AddForeignKey
ALTER TABLE "SectionVersion" ADD CONSTRAINT "SectionVersion_schemaVersionId_fkey" FOREIGN KEY ("schemaVersionId") REFERENCES "ProfileSchemaVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SectionVersion" ADD CONSTRAINT "SectionVersion_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "ProfileSection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldDefinition" ADD CONSTRAINT "FieldDefinition_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "ProfileSection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldVersion" ADD CONSTRAINT "FieldVersion_schemaVersionId_fkey" FOREIGN KEY ("schemaVersionId") REFERENCES "ProfileSchemaVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldVersion" ADD CONSTRAINT "FieldVersion_fieldId_fkey" FOREIGN KEY ("fieldId") REFERENCES "FieldDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldOption" ADD CONSTRAINT "FieldOption_fieldId_fkey" FOREIGN KEY ("fieldId") REFERENCES "FieldDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OptionVersion" ADD CONSTRAINT "OptionVersion_schemaVersionId_fkey" FOREIGN KEY ("schemaVersionId") REFERENCES "ProfileSchemaVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OptionVersion" ADD CONSTRAINT "OptionVersion_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "FieldOption"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldCondition" ADD CONSTRAINT "FieldCondition_schemaVersionId_fkey" FOREIGN KEY ("schemaVersionId") REFERENCES "ProfileSchemaVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldCondition" ADD CONSTRAINT "FieldCondition_fieldId_fkey" FOREIGN KEY ("fieldId") REFERENCES "FieldDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldCondition" ADD CONSTRAINT "FieldCondition_dependsOnFieldId_fkey" FOREIGN KEY ("dependsOnFieldId") REFERENCES "FieldDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldAccessRule" ADD CONSTRAINT "FieldAccessRule_schemaVersionId_fkey" FOREIGN KEY ("schemaVersionId") REFERENCES "ProfileSchemaVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldAccessRule" ADD CONSTRAINT "FieldAccessRule_fieldId_fkey" FOREIGN KEY ("fieldId") REFERENCES "FieldDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldAccessRule" ADD CONSTRAINT "FieldAccessRule_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomFieldValue" ADD CONSTRAINT "CustomFieldValue_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomFieldValue" ADD CONSTRAINT "CustomFieldValue_fieldId_fieldSource_fkey" FOREIGN KEY ("fieldId", "fieldSource") REFERENCES "FieldDefinition"("id", "source") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CustomFieldValueOption" ADD CONSTRAINT "CustomFieldValueOption_valueId_fieldId_fkey" FOREIGN KEY ("valueId", "fieldId") REFERENCES "CustomFieldValue"("id", "fieldId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CustomFieldValueOption" ADD CONSTRAINT "CustomFieldValueOption_optionId_fieldId_fkey" FOREIGN KEY ("optionId", "fieldId") REFERENCES "FieldOption"("id", "fieldId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- =====================================================================
-- Version 1, published: the official form's sections and the core fields,
-- with the rules of increment 4c (required fields, explicit answers).
-- =====================================================================

INSERT INTO "ProfileSection" ("id", "key", "isCore") VALUES
  ('psec_personal', 'personal', true),
  ('psec_education', 'education', true),
  ('psec_residence', 'residence', true),
  ('psec_employment', 'employment', true),
  ('psec_health', 'health', true),
  ('psec_emergency', 'emergency', true),
  ('psec_scouting', 'scouting', true),
  ('psec_leadership', 'leadership', true),
  ('psec_general', 'general', true);

INSERT INTO "ProfileSchemaVersion" ("id", "number", "status", "notes", "publishedAt") VALUES
  ('pcv_1', 1, 'PUBLISHED', 'الاستمارة الرسمية: الحقول المطلوبة والإجابات الصريحة كما في الإصدار 4c', CURRENT_TIMESTAMP);

INSERT INTO "SectionVersion" ("id", "schemaVersionId", "sectionId", "labelAr", "order") VALUES
  ('sv_1_personal', 'pcv_1', 'psec_personal', 'المعلومات الشخصية', 10),
  ('sv_1_education', 'pcv_1', 'psec_education', 'الوضع العلمي والأكاديمي', 20),
  ('sv_1_residence', 'pcv_1', 'psec_residence', 'بيانات السكن', 30),
  ('sv_1_employment', 'pcv_1', 'psec_employment', 'الوضع المهني', 40),
  ('sv_1_health', 'pcv_1', 'psec_health', 'الوضع الصحي', 50),
  ('sv_1_emergency', 'pcv_1', 'psec_emergency', 'جهات الاتصال في الطوارئ', 60),
  ('sv_1_scouting', 'pcv_1', 'psec_scouting', 'المعلومات الكشفية', 70),
  ('sv_1_leadership', 'pcv_1', 'psec_leadership', 'معلومات قيادية', 80),
  ('sv_1_general', 'pcv_1', 'psec_general', 'معلومات عامة', 90);

INSERT INTO "FieldDefinition" ("id", "key", "source", "dataType", "sectionId", "sensitivityFloor", "lockedRequired") VALUES
  ('fd_member_fullName', 'member.fullName', 'CORE', 'TEXT', 'psec_personal', 'GENERAL', true),
  ('fd_member_gender', 'member.gender', 'CORE', 'SINGLE_SELECT', 'psec_personal', 'GENERAL', false),
  ('fd_member_dateOfBirth', 'member.dateOfBirth', 'CORE', 'DATE', 'psec_personal', 'PERSONAL', false),
  ('fd_member_placeOfBirth', 'member.placeOfBirth', 'CORE', 'TEXT', 'psec_personal', 'PERSONAL', false),
  ('fd_member_maritalStatus', 'member.maritalStatus', 'CORE', 'SINGLE_SELECT', 'psec_personal', 'PERSONAL', false),
  ('fd_member_personalPhone', 'member.personalPhone', 'CORE', 'PHONE', 'psec_personal', 'PERSONAL', false),
  ('fd_member_email', 'member.email', 'CORE', 'EMAIL', 'psec_personal', 'PERSONAL', false),
  ('fd_family_fatherPhone', 'family.fatherPhone', 'CORE', 'PHONE', 'psec_personal', 'PERSONAL', false),
  ('fd_family_motherMaidenName', 'family.motherMaidenName', 'CORE', 'TEXT', 'psec_personal', 'PERSONAL', false),
  ('fd_family_motherPhone', 'family.motherPhone', 'CORE', 'PHONE', 'psec_personal', 'PERSONAL', false),
  ('fd_member_nationality', 'member.nationality', 'CORE', 'SINGLE_SELECT', 'psec_personal', 'RESTRICTED', false),
  ('fd_member_civilRegistryNumber', 'member.civilRegistryNumber', 'CORE', 'TEXT', 'psec_personal', 'RESTRICTED', false),
  ('fd_member_civilRegistryPlace', 'member.civilRegistryPlace', 'CORE', 'TEXT', 'psec_personal', 'RESTRICTED', false),
  ('fd_education_entries', 'education.entries', 'CORE', 'RECORDS', 'psec_education', 'PERSONAL', false),
  ('fd_residence_currentAddress', 'residence.currentAddress', 'CORE', 'RECORDS', 'psec_residence', 'PERSONAL', false),
  ('fd_member_isEmployed', 'member.isEmployed', 'CORE', 'ANSWER', 'psec_employment', 'PERSONAL', false),
  ('fd_employment_currentJob', 'employment.currentJob', 'CORE', 'RECORDS', 'psec_employment', 'PERSONAL', false),
  ('fd_health_bloodType', 'health.bloodType', 'CORE', 'SINGLE_SELECT', 'psec_health', 'HEALTH', false),
  ('fd_health_tripleVaccine', 'health.tripleVaccine', 'CORE', 'ANSWER', 'psec_health', 'HEALTH', false),
  ('fd_health_polioVaccine', 'health.polioVaccine', 'CORE', 'ANSWER', 'psec_health', 'HEALTH', false),
  ('fd_health_otherVaccines', 'health.otherVaccines', 'CORE', 'ANSWER', 'psec_health', 'HEALTH', false),
  ('fd_health_chronicDiseases', 'health.chronicDiseases', 'CORE', 'ANSWER', 'psec_health', 'HEALTH', false),
  ('fd_health_medicalGlasses', 'health.medicalGlasses', 'CORE', 'ANSWER', 'psec_health', 'HEALTH', false),
  ('fd_health_surgery', 'health.surgery', 'CORE', 'ANSWER', 'psec_health', 'HEALTH', false),
  ('fd_health_regularMedication', 'health.regularMedication', 'CORE', 'ANSWER', 'psec_health', 'HEALTH', false),
  ('fd_health_medicationAllergies', 'health.medicationAllergies', 'CORE', 'ANSWER', 'psec_health', 'HEALTH', false),
  ('fd_emergency_contacts', 'emergency.contacts', 'CORE', 'RECORDS', 'psec_emergency', 'PERSONAL', false),
  ('fd_member_firstScoutingDate', 'member.firstScoutingDate', 'CORE', 'DATE', 'psec_scouting', 'GENERAL', false),
  ('fd_member_associationJoinDate', 'member.associationJoinDate', 'CORE', 'DATE', 'psec_scouting', 'GENERAL', false),
  ('fd_member_previousTroop', 'member.previousTroop', 'CORE', 'SINGLE_SELECT', 'psec_scouting', 'GENERAL', false),
  ('fd_scouting_ranks', 'scouting.ranks', 'CORE', 'RECORDS', 'psec_scouting', 'GENERAL', false),
  ('fd_scouting_degrees', 'scouting.degrees', 'CORE', 'RECORDS', 'psec_scouting', 'GENERAL', false),
  ('fd_scouting_courses', 'scouting.courses', 'CORE', 'RECORDS', 'psec_scouting', 'GENERAL', false),
  ('fd_leadership_bodies', 'leadership.bodies', 'CORE', 'RECORDS', 'psec_leadership', 'GENERAL', false),
  ('fd_leadership_studies', 'leadership.studies', 'CORE', 'RECORDS', 'psec_leadership', 'GENERAL', false),
  ('fd_leadership_woodBadges', 'leadership.woodBadges', 'CORE', 'RECORDS', 'psec_leadership', 'GENERAL', false),
  ('fd_general_languages', 'general.languages', 'CORE', 'RECORDS', 'psec_general', 'GENERAL', false),
  ('fd_general_hobbies', 'general.hobbies', 'CORE', 'RECORDS', 'psec_general', 'GENERAL', false);

INSERT INTO "FieldVersion" ("id", "schemaVersionId", "fieldId", "labelAr", "order", "isRequired", "allowUnknown", "allowNotApplicable", "sensitivity") VALUES
  ('fv_1_member_fullName', 'pcv_1', 'fd_member_fullName', 'الاسم الكامل', 10, true, false, false, 'GENERAL'),
  ('fv_1_member_gender', 'pcv_1', 'fd_member_gender', 'الجنس', 20, true, false, false, 'GENERAL'),
  ('fv_1_member_dateOfBirth', 'pcv_1', 'fd_member_dateOfBirth', 'تاريخ الميلاد', 30, true, true, false, 'PERSONAL'),
  ('fv_1_member_placeOfBirth', 'pcv_1', 'fd_member_placeOfBirth', 'مكان الولادة', 40, true, true, false, 'PERSONAL'),
  ('fv_1_member_maritalStatus', 'pcv_1', 'fd_member_maritalStatus', 'الوضع العائلي', 50, true, false, false, 'PERSONAL'),
  ('fv_1_member_personalPhone', 'pcv_1', 'fd_member_personalPhone', 'رقم الهاتف الشخصي', 60, true, false, false, 'PERSONAL'),
  ('fv_1_member_email', 'pcv_1', 'fd_member_email', 'البريد الإلكتروني', 70, true, true, true, 'PERSONAL'),
  ('fv_1_family_fatherPhone', 'pcv_1', 'fd_family_fatherPhone', 'رقم هاتف الأب', 80, true, true, true, 'PERSONAL'),
  ('fv_1_family_motherMaidenName', 'pcv_1', 'fd_family_motherMaidenName', 'اسم الأم الثلاثي قبل الزواج', 90, true, true, false, 'PERSONAL'),
  ('fv_1_family_motherPhone', 'pcv_1', 'fd_family_motherPhone', 'رقم هاتف الأم', 100, true, true, true, 'PERSONAL'),
  ('fv_1_member_nationality', 'pcv_1', 'fd_member_nationality', 'الجنسية', 110, true, true, false, 'RESTRICTED'),
  ('fv_1_member_civilRegistryNumber', 'pcv_1', 'fd_member_civilRegistryNumber', 'رقم السجل', 120, true, true, true, 'RESTRICTED'),
  ('fv_1_member_civilRegistryPlace', 'pcv_1', 'fd_member_civilRegistryPlace', 'محل السجل', 130, true, true, true, 'RESTRICTED'),
  ('fv_1_education_entries', 'pcv_1', 'fd_education_entries', 'مؤسسة تعليمية واحدة على الأقل', 10, false, false, true, 'PERSONAL'),
  ('fv_1_residence_currentAddress', 'pcv_1', 'fd_residence_currentAddress', 'العنوان الحالي', 10, false, true, false, 'PERSONAL'),
  ('fv_1_member_isEmployed', 'pcv_1', 'fd_member_isEmployed', 'هل يعمل حاليًا؟', 10, false, false, false, 'PERSONAL'),
  ('fv_1_employment_currentJob', 'pcv_1', 'fd_employment_currentJob', 'العمل الحالي (عند الإجابة «نعم» على «هل يعمل حاليًا؟»)', 20, true, false, false, 'PERSONAL'),
  ('fv_1_health_bloodType', 'pcv_1', 'fd_health_bloodType', 'فئة الدم', 10, false, true, false, 'HEALTH'),
  ('fv_1_health_tripleVaccine', 'pcv_1', 'fd_health_tripleVaccine', 'اللقاح الثلاثي', 20, false, false, false, 'HEALTH'),
  ('fv_1_health_polioVaccine', 'pcv_1', 'fd_health_polioVaccine', 'لقاح شلل الأطفال', 30, false, false, false, 'HEALTH'),
  ('fv_1_health_otherVaccines', 'pcv_1', 'fd_health_otherVaccines', 'اللقاحات الأخرى', 40, false, false, false, 'HEALTH'),
  ('fv_1_health_chronicDiseases', 'pcv_1', 'fd_health_chronicDiseases', 'الأمراض المزمنة', 50, false, false, false, 'HEALTH'),
  ('fv_1_health_medicalGlasses', 'pcv_1', 'fd_health_medicalGlasses', 'النظّارات الطبّية', 60, false, false, false, 'HEALTH'),
  ('fv_1_health_surgery', 'pcv_1', 'fd_health_surgery', 'العمليات الجراحية', 70, false, false, false, 'HEALTH'),
  ('fv_1_health_regularMedication', 'pcv_1', 'fd_health_regularMedication', 'الأدوية الدائمة', 80, false, false, false, 'HEALTH'),
  ('fv_1_health_medicationAllergies', 'pcv_1', 'fd_health_medicationAllergies', 'الحساسية من الأدوية', 90, false, false, false, 'HEALTH'),
  ('fv_1_emergency_contacts', 'pcv_1', 'fd_emergency_contacts', 'جهة اتصال واحدة على الأقل', 10, false, false, true, 'PERSONAL'),
  ('fv_1_member_firstScoutingDate', 'pcv_1', 'fd_member_firstScoutingDate', 'تاريخ أول انتساب للحركة الكشفية', 10, false, true, false, 'GENERAL'),
  ('fv_1_member_associationJoinDate', 'pcv_1', 'fd_member_associationJoinDate', 'تاريخ الانتساب لجمعية الكشاف المسلم', 20, false, true, false, 'GENERAL'),
  ('fv_1_member_previousTroop', 'pcv_1', 'fd_member_previousTroop', 'الفوج السابق / الأصلي', 30, false, false, false, 'GENERAL'),
  ('fv_1_scouting_ranks', 'pcv_1', 'fd_scouting_ranks', 'الرتب', 40, false, false, true, 'GENERAL'),
  ('fv_1_scouting_degrees', 'pcv_1', 'fd_scouting_degrees', 'الدرجات الكشفية', 50, false, false, true, 'GENERAL'),
  ('fv_1_scouting_courses', 'pcv_1', 'fd_scouting_courses', 'الدورات', 60, false, false, true, 'GENERAL'),
  ('fv_1_leadership_bodies', 'pcv_1', 'fd_leadership_bodies', 'العضوية في الهيئات القيادية', 10, false, false, true, 'GENERAL'),
  ('fv_1_leadership_studies', 'pcv_1', 'fd_leadership_studies', 'الدراسات القيادية', 20, false, false, true, 'GENERAL'),
  ('fv_1_leadership_woodBadges', 'pcv_1', 'fd_leadership_woodBadges', 'الشارات الخشبية', 30, false, false, true, 'GENERAL'),
  ('fv_1_general_languages', 'pcv_1', 'fd_general_languages', 'اللغات', 10, false, false, false, 'GENERAL'),
  ('fv_1_general_hobbies', 'pcv_1', 'fd_general_hobbies', 'الهوايات', 20, false, false, true, 'GENERAL');

-- The existing completion and verification rows now point at the configuration.
-- AddForeignKey
ALTER TABLE "MemberFieldResponse" ADD CONSTRAINT "MemberFieldResponse_fieldKey_fkey" FOREIGN KEY ("fieldKey") REFERENCES "FieldDefinition"("key") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SectionState" ADD CONSTRAINT "SectionState_sectionKey_fkey" FOREIGN KEY ("sectionKey") REFERENCES "ProfileSection"("key") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SectionReview" ADD CONSTRAINT "SectionReview_sectionKey_fkey" FOREIGN KEY ("sectionKey") REFERENCES "ProfileSection"("key") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SectionReview" ADD CONSTRAINT "SectionReview_schemaVersionId_fkey" FOREIGN KEY ("schemaVersionId") REFERENCES "ProfileSchemaVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =====================================================================
-- Database rules
-- =====================================================================

-- ---------- increment 4c's fixed lists, now the configuration ----------
ALTER TABLE "SectionState" DROP CONSTRAINT "SectionState_key";
ALTER TABLE "SectionReview" DROP CONSTRAINT "SectionReview_key";

-- ---------- formats ----------
ALTER TABLE "ProfileSection" ADD CONSTRAINT "ProfileSection_key_format" CHECK ("key" ~ '^[a-z][a-z0-9_]{1,40}$');
ALTER TABLE "FieldDefinition" ADD CONSTRAINT "FieldDefinition_key_format" CHECK ("key" ~ '^[a-z]+\.[a-z][A-Za-z0-9_]{0,60}$');
ALTER TABLE "FieldOption" ADD CONSTRAINT "FieldOption_key_format" CHECK ("key" ~ '^[a-z0-9][a-z0-9_]{0,40}$');
ALTER TABLE "SectionVersion" ADD CONSTRAINT "SectionVersion_label" CHECK (btrim("labelAr") <> '');
ALTER TABLE "FieldVersion"
  ADD CONSTRAINT "FieldVersion_label" CHECK (btrim("labelAr") <> ''),
  ADD CONSTRAINT "FieldVersion_limits" CHECK (
        ("minNumber" IS NULL OR "maxNumber" IS NULL OR "minNumber" <= "maxNumber")
    AND ("minLength" IS NULL OR "minLength" >= 0) AND ("maxLength" IS NULL OR "maxLength" >= 1)
    AND ("minLength" IS NULL OR "maxLength" IS NULL OR "minLength" <= "maxLength")),
  ADD CONSTRAINT "FieldVersion_display" CHECK ("displayAs" IS NULL OR "displayAs" IN ('select', 'radio', 'checkboxes'));
ALTER TABLE "OptionVersion" ADD CONSTRAINT "OptionVersion_label" CHECK (btrim("labelAr") <> '');
ALTER TABLE "FieldCondition" ADD CONSTRAINT "FieldCondition_not_self" CHECK ("fieldId" <> "dependsOnFieldId");
ALTER TABLE "CustomFieldValue"
  ADD CONSTRAINT "CustomFieldValue_custom" CHECK ("fieldSource" = 'CUSTOM'),
  ADD CONSTRAINT "CustomFieldValue_one_column" CHECK (num_nonnulls("valueText", "valueNumber", "valueDate", "valueDateTime", "valueAnswer") <= 1);

-- ---------- one draft and one published configuration ----------
CREATE UNIQUE INDEX "ProfileSchemaVersion_one_draft" ON "ProfileSchemaVersion" ("status") WHERE "status" = 'DRAFT';
CREATE UNIQUE INDEX "ProfileSchemaVersion_one_published" ON "ProfileSchemaVersion" ("status") WHERE "status" = 'PUBLISHED';
ALTER TABLE "ProfileSchemaVersion" ADD CONSTRAINT "ProfileSchemaVersion_published_at" CHECK (("status" = 'DRAFT') = ("publishedAt" IS NULL));

CREATE FUNCTION rf_sensitivity_rank(s "Sensitivity") RETURNS int LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE s WHEN 'GENERAL' THEN 0 WHEN 'PERSONAL' THEN 1 WHEN 'RESTRICTED' THEN 2 ELSE 3 END;
$$;

/* The least sensitivity of a field the troop adds to a section: the class of the section's data. */
CREATE FUNCTION rf_section_floor(section_key text) RETURNS "Sensitivity" LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN section_key = 'health' THEN 'HEALTH'::"Sensitivity"
              WHEN section_key IN ('personal', 'education', 'residence', 'employment', 'emergency') THEN 'PERSONAL'::"Sensitivity"
              ELSE 'GENERAL'::"Sensitivity" END;
$$;

CREATE FUNCTION rf_config_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'RF_CONFIG_STARTS_DRAFT' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'RF_CONFIG_PUBLISHED_FROZEN' USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."number" <> OLD."number" OR NEW."createdAt" <> OLD."createdAt"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById" THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF NOT ((OLD."status" = NEW."status" AND OLD."status" = 'DRAFT')
       OR (OLD."status" = 'DRAFT' AND NEW."status" = 'PUBLISHED')
       OR (OLD."status" = 'PUBLISHED' AND NEW."status" = 'SUPERSEDED')) THEN
    RAISE EXCEPTION 'RF_CONFIG_PUBLISHED_FROZEN' USING ERRCODE = '23514';
  END IF;
  IF OLD."status" <> 'DRAFT' AND (NEW."notes" <> OLD."notes" OR NEW."publishedAt" IS DISTINCT FROM OLD."publishedAt"
     OR NEW."publishedById" IS DISTINCT FROM OLD."publishedById") THEN
    RAISE EXCEPTION 'RF_CONFIG_PUBLISHED_FROZEN' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_config_version_guard BEFORE INSERT OR UPDATE OR DELETE ON "ProfileSchemaVersion"
  FOR EACH ROW EXECUTE FUNCTION rf_config_version_guard();

-- ---------- the rows of a configuration change only while it is a draft ----------
CREATE FUNCTION rf_config_row_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st "SchemaVersionStatus";
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."schemaVersionId" <> OLD."schemaVersionId" THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  SELECT "status" INTO st FROM "ProfileSchemaVersion"
   WHERE "id" = CASE WHEN TG_OP = 'DELETE' THEN OLD."schemaVersionId" ELSE NEW."schemaVersionId" END;
  -- Not found: the draft itself is being discarded (a published one can't be deleted).
  IF FOUND AND st <> 'DRAFT' THEN
    RAISE EXCEPTION 'RF_CONFIG_PUBLISHED_FROZEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_config_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "SectionVersion"  FOR EACH ROW EXECUTE FUNCTION rf_config_row_guard();
CREATE TRIGGER rf_config_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "FieldVersion"    FOR EACH ROW EXECUTE FUNCTION rf_config_row_guard();
CREATE TRIGGER rf_config_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "OptionVersion"   FOR EACH ROW EXECUTE FUNCTION rf_config_row_guard();
CREATE TRIGGER rf_config_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "FieldCondition"  FOR EACH ROW EXECUTE FUNCTION rf_config_row_guard();
CREATE TRIGGER rf_config_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "FieldAccessRule" FOR EACH ROW EXECUTE FUNCTION rf_config_row_guard();

-- ---------- stable identities: never deleted, never changed ----------
CREATE FUNCTION rf_profile_section_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."key" <> OLD."key" OR NEW."isCore" <> OLD."isCore" THEN
    RAISE EXCEPTION 'RF_REFERENCE_KEY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_profile_section_guard BEFORE UPDATE OR DELETE ON "ProfileSection" FOR EACH ROW EXECUTE FUNCTION rf_profile_section_guard();

CREATE FUNCTION rf_field_definition_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE section_key text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."id" <> OLD."id" OR NEW."key" <> OLD."key" OR NEW."source" <> OLD."source" OR NEW."dataType" <> OLD."dataType"
       OR NEW."sectionId" <> OLD."sectionId" OR NEW."sensitivityFloor" <> OLD."sensitivityFloor"
       OR NEW."lockedRequired" <> OLD."lockedRequired" OR NEW."createdAt" <> OLD."createdAt" THEN
      RAISE EXCEPTION 'RF_FIELD_IDENTITY_IMMUTABLE' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  SELECT "key" INTO section_key FROM "ProfileSection" WHERE "id" = NEW."sectionId";
  IF NEW."dataType" = 'RECORDS' AND NEW."source" <> 'CORE' THEN
    RAISE EXCEPTION 'RF_FIELD_TYPE_NOT_ALLOWED' USING ERRCODE = '23514';
  END IF;
  IF (section_key = 'health') <> (NEW."sensitivityFloor" = 'HEALTH') THEN
    RAISE EXCEPTION 'RF_HEALTH_PINNED' USING ERRCODE = '23514';
  END IF;
  IF NEW."source" = 'CUSTOM' AND rf_sensitivity_rank(NEW."sensitivityFloor") < rf_sensitivity_rank(rf_section_floor(section_key)) THEN
    RAISE EXCEPTION 'RF_SENSITIVITY_BELOW_FLOOR' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_field_definition_guard BEFORE INSERT OR UPDATE OR DELETE ON "FieldDefinition" FOR EACH ROW EXECUTE FUNCTION rf_field_definition_guard();

CREATE FUNCTION rf_field_option_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t "FieldDataType";
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."id" <> OLD."id" OR NEW."fieldId" <> OLD."fieldId" OR NEW."key" <> OLD."key" THEN
      RAISE EXCEPTION 'RF_REFERENCE_KEY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  SELECT "dataType" INTO t FROM "FieldDefinition" WHERE "id" = NEW."fieldId";
  IF t NOT IN ('SINGLE_SELECT', 'MULTI_SELECT') THEN
    RAISE EXCEPTION 'RF_FIELD_TYPE_NOT_ALLOWED' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_field_option_guard BEFORE INSERT OR UPDATE OR DELETE ON "FieldOption" FOR EACH ROW EXECUTE FUNCTION rf_field_option_guard();

-- ---------- a field's version keeps the field's protections ----------
CREATE FUNCTION rf_field_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d RECORD;
BEGIN
  SELECT "source", "dataType", "sensitivityFloor", "lockedRequired" INTO d FROM "FieldDefinition" WHERE "id" = NEW."fieldId";
  IF NOT FOUND THEN
    RETURN NEW; -- the foreign key reports it
  END IF;
  IF rf_sensitivity_rank(NEW."sensitivity") < rf_sensitivity_rank(d."sensitivityFloor") THEN
    RAISE EXCEPTION 'RF_SENSITIVITY_BELOW_FLOOR' USING ERRCODE = '23514';
  END IF;
  IF d."lockedRequired" AND NOT (NEW."isRequired" AND NEW."isEnabled") THEN
    RAISE EXCEPTION 'RF_FIELD_LOCKED_REQUIRED' USING ERRCODE = '23514';
  END IF;
  IF d."source" = 'CORE' AND (NOT NEW."isEnabled" OR NEW."sensitivity" <> d."sensitivityFloor") THEN
    RAISE EXCEPTION 'RF_CORE_FIELD_FIXED' USING ERRCODE = '23514';
  END IF;
  IF (NEW."minNumber" IS NOT NULL OR NEW."maxNumber" IS NOT NULL) AND d."dataType" NOT IN ('INTEGER', 'DECIMAL') THEN
    RAISE EXCEPTION 'RF_FIELD_LIMIT_NOT_ALLOWED' USING ERRCODE = '23514';
  END IF;
  IF (NEW."minLength" IS NOT NULL OR NEW."maxLength" IS NOT NULL) AND d."dataType" NOT IN ('TEXT', 'LONG_TEXT') THEN
    RAISE EXCEPTION 'RF_FIELD_LIMIT_NOT_ALLOWED' USING ERRCODE = '23514';
  END IF;
  IF NEW."displayAs" IS NOT NULL AND d."dataType" NOT IN ('SINGLE_SELECT', 'MULTI_SELECT') THEN
    RAISE EXCEPTION 'RF_FIELD_LIMIT_NOT_ALLOWED' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_field_version_guard BEFORE INSERT OR UPDATE ON "FieldVersion" FOR EACH ROW EXECUTE FUNCTION rf_field_version_guard();

-- ---------- custom values: the column their type uses; never deleted ----------
CREATE FUNCTION rf_custom_value_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t "FieldDataType";
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW."memberId" <> OLD."memberId" OR NEW."fieldId" <> OLD."fieldId" OR NEW."createdAt" <> OLD."createdAt") THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  SELECT "dataType" INTO t FROM "FieldDefinition" WHERE "id" = NEW."fieldId";
  IF (NEW."valueText" IS NOT NULL AND t NOT IN ('TEXT', 'LONG_TEXT', 'PHONE', 'EMAIL', 'URL'))
     OR (NEW."valueNumber" IS NOT NULL AND t NOT IN ('INTEGER', 'DECIMAL'))
     OR (NEW."valueNumber" IS NOT NULL AND t = 'INTEGER' AND NEW."valueNumber" <> trunc(NEW."valueNumber"))
     OR (NEW."valueDate" IS NOT NULL AND t <> 'DATE')
     OR (NEW."valueDateTime" IS NOT NULL AND t <> 'DATETIME')
     OR (NEW."valueAnswer" IS NOT NULL AND t <> 'ANSWER') THEN
    RAISE EXCEPTION 'RF_CUSTOM_VALUE_TYPE' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_custom_value_guard BEFORE INSERT OR UPDATE OR DELETE ON "CustomFieldValue" FOR EACH ROW EXECUTE FUNCTION rf_custom_value_guard();

CREATE FUNCTION rf_custom_value_option_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t "FieldDataType";
BEGIN
  SELECT "dataType" INTO t FROM "FieldDefinition" WHERE "id" = NEW."fieldId";
  IF t NOT IN ('SINGLE_SELECT', 'MULTI_SELECT') THEN
    RAISE EXCEPTION 'RF_CUSTOM_VALUE_TYPE' USING ERRCODE = '23514';
  END IF;
  IF t = 'SINGLE_SELECT' AND EXISTS (SELECT 1 FROM "CustomFieldValueOption" o WHERE o."valueId" = NEW."valueId" AND o."optionId" <> NEW."optionId") THEN
    RAISE EXCEPTION 'RF_CUSTOM_VALUE_TYPE' USING ERRCODE = '23514';
  END IF;
  PERFORM 1 FROM "CustomFieldValue" WHERE "id" = NEW."valueId" FOR UPDATE; -- one select at a time per value
  RETURN NEW;
END $$;
CREATE TRIGGER rf_custom_value_option_guard BEFORE INSERT OR UPDATE ON "CustomFieldValueOption" FOR EACH ROW EXECUTE FUNCTION rf_custom_value_option_guard();

-- ---------- a member's file: VERIFIED only when every enabled section is ----------
CREATE OR REPLACE FUNCTION rf_member_verified_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE unverified int;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."registryStatus" <> 'DRAFT' THEN
      RAISE EXCEPTION 'RF_MEMBER_MUST_START_DRAFT' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."registryStatus" = 'VERIFIED' AND OLD."registryStatus" IS DISTINCT FROM 'VERIFIED' THEN
    SELECT count(*) INTO unverified
      FROM (SELECT ps."key" FROM "ProfileSection" ps
              JOIN "SectionVersion" sv ON sv."sectionId" = ps."id" AND sv."isEnabled"
              JOIN "ProfileSchemaVersion" v ON v."id" = sv."schemaVersionId" AND v."status" = 'PUBLISHED') AS k
     WHERE NOT EXISTS (
       SELECT 1 FROM (
         SELECT r."decision", r."reviewedAt" FROM "SectionReview" r
          WHERE r."memberId" = NEW."id" AND r."sectionKey" = k."key"
          ORDER BY r."reviewedAt" DESC, r."id" DESC LIMIT 1
       ) latest
       WHERE latest."decision" = 'VERIFIED'
         AND NOT EXISTS (SELECT 1 FROM "SectionState" s
                          WHERE s."memberId" = NEW."id" AND s."sectionKey" = k."key" AND s."lastEditedAt" >= latest."reviewedAt"));
    IF unverified > 0 THEN
      RAISE EXCEPTION 'RF_MEMBER_NOT_VERIFIED' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

ALTER FUNCTION rf_sensitivity_rank("Sensitivity") SET search_path = public, pg_temp;
ALTER FUNCTION rf_section_floor(text)            SET search_path = public, pg_temp;
ALTER FUNCTION rf_config_version_guard()         SET search_path = public, pg_temp;
ALTER FUNCTION rf_config_row_guard()             SET search_path = public, pg_temp;
ALTER FUNCTION rf_profile_section_guard()        SET search_path = public, pg_temp;
ALTER FUNCTION rf_field_definition_guard()       SET search_path = public, pg_temp;
ALTER FUNCTION rf_field_option_guard()           SET search_path = public, pg_temp;
ALTER FUNCTION rf_field_version_guard()          SET search_path = public, pg_temp;
ALTER FUNCTION rf_custom_value_guard()           SET search_path = public, pg_temp;
ALTER FUNCTION rf_custom_value_option_guard()    SET search_path = public, pg_temp;
-- CREATE OR REPLACE resets a function's settings: pin the replaced one again.
ALTER FUNCTION rf_member_verified_guard()        SET search_path = public, pg_temp;

-- ---------- no direct access through Supabase's API ----------
ALTER TABLE public."ProfileSchemaVersion"   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ProfileSection"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."SectionVersion"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."FieldDefinition"        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."FieldVersion"           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."FieldOption"            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."OptionVersion"          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."FieldCondition"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."FieldAccessRule"        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."CustomFieldValue"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."CustomFieldValueOption" ENABLE ROW LEVEL SECURITY;
