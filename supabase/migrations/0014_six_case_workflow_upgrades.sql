-- ============================================================================
-- 0014_six_case_workflow_upgrades.sql
-- Upgrades schema for the 6 operational & security workflows:
-- 1) Class Management connectivity + ClassOfficer visibility
-- 2) Anti-Joki Vermuk biometric calibration & threshold columns
-- 3) Attendance deadline settings + Edu-Info Centre permit workflow
--    (Siswa -> Guru Piket -> Wali Kelas)
-- 4) Teacher Monthly Learning Material Excel, Subject E-Rapor Notes,
--    Wakasek E-Rapor Template upload, Homeroom Assignment Events,
--    and School Stamp / Principal / Homeroom Signature uploads
-- 5) CBT ExamType (UJIAN_BESAR / ULANGAN_HARIAN) & Admin attempt reopen/reset
-- ============================================================================

-- 1. SchoolSetting extensions (Deadline, Stamp, Principal Signature)
ALTER TABLE "SchoolSetting"
  ADD COLUMN IF NOT EXISTS "attendanceDeadlineTime" text NOT NULL DEFAULT '07:15',
  ADD COLUMN IF NOT EXISTS "autoNotifyAbsentAfterDeadline" boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "schoolStampUrl" text,
  ADD COLUMN IF NOT EXISTS "principalSignatureUrl" text;

-- 2. TeacherStaff signature upload for E-Rapor & E-Surat
ALTER TABLE "TeacherStaff"
  ADD COLUMN IF NOT EXISTS "signatureUrl" text;

-- 3. StudentFaceProfile anti-joki biometric threshold & version
ALTER TABLE "StudentFaceProfile"
  ADD COLUMN IF NOT EXISTS "calibratedThreshold" double precision NOT NULL DEFAULT 82,
  ADD COLUMN IF NOT EXISTS "biometricVersion" integer NOT NULL DEFAULT 2;

ALTER TABLE "AttendanceRecord"
  ADD COLUMN IF NOT EXISTS "livenessScore" double precision;

-- 4. AttendancePermitRequest (Kasus 3: Siswa -> Guru Piket -> Wali Kelas)
CREATE TABLE IF NOT EXISTS "AttendancePermitRequest" (
  "id"                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "studentId"           uuid NOT NULL REFERENCES "Student" ("id") ON DELETE CASCADE,
  "classRoomId"         uuid NOT NULL REFERENCES "ClassRoom" ("id") ON DELETE CASCADE,
  "semesterId"          uuid NOT NULL REFERENCES "Semester" ("id") ON DELETE CASCADE,
  "permitType"          text NOT NULL CHECK ("permitType" IN ('SAKIT', 'IZIN', 'DISPENSASI')),
  "startDate"           date NOT NULL,
  "endDate"             date NOT NULL,
  "reason"              text NOT NULL,
  "attachmentUrl"       text,
  "linkedLetterId"      uuid REFERENCES "Letter" ("id") ON DELETE SET NULL,
  "status"              text NOT NULL DEFAULT 'SUBMITTED_TO_PIKET' CHECK (
    "status" IN ('SUBMITTED_TO_PIKET', 'FORWARDED_TO_WALAS', 'APPROVED', 'REJECTED')
  ),
  "piketTeacherId"      uuid REFERENCES "TeacherStaff" ("id") ON DELETE SET NULL,
  "piketUserId"         uuid REFERENCES "User" ("id") ON DELETE SET NULL,
  "piketNotes"          text,
  "forwardedToWalasAt"  timestamptz,
  "walasTeacherId"      uuid REFERENCES "TeacherStaff" ("id") ON DELETE SET NULL,
  "walasUserId"         uuid REFERENCES "User" ("id") ON DELETE SET NULL,
  "walasNotes"          text,
  "resolvedAt"          timestamptz,
  "createdAt"           timestamptz NOT NULL DEFAULT now(),
  "updatedAt"           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "AttendancePermitRequest_date_order" CHECK ("endDate" >= "startDate")
);

CREATE INDEX IF NOT EXISTS "AttendancePermitRequest_status_idx"
  ON "AttendancePermitRequest" ("status", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS "AttendancePermitRequest_student_idx"
  ON "AttendancePermitRequest" ("studentId", "startDate" DESC);

CREATE INDEX IF NOT EXISTS "AttendancePermitRequest_class_idx"
  ON "AttendancePermitRequest" ("classRoomId", "status");

DROP TRIGGER IF EXISTS "AttendancePermitRequest_set_updated_at" ON "AttendancePermitRequest";
CREATE TRIGGER "AttendancePermitRequest_set_updated_at"
  BEFORE UPDATE ON "AttendancePermitRequest"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE "AttendancePermitRequest" ENABLE ROW LEVEL SECURITY;

-- 5. HomeroomAssignmentEvent (Kasus 4: Event Wali Kelas rotasi per tahun ajaran/naik kelas)
CREATE TABLE IF NOT EXISTS "HomeroomAssignmentEvent" (
  "id"               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "title"            text NOT NULL,
  "classRoomId"      uuid NOT NULL REFERENCES "ClassRoom" ("id") ON DELETE CASCADE,
  "academicYearId"   uuid NOT NULL REFERENCES "AcademicYear" ("id") ON DELETE CASCADE,
  "semesterId"       uuid REFERENCES "Semester" ("id") ON DELETE SET NULL,
  "teacherId"        uuid NOT NULL REFERENCES "TeacherStaff" ("id") ON DELETE RESTRICT,
  "signatureUrl"     text,
  "startsAt"         timestamptz NOT NULL,
  "endsAt"           timestamptz NOT NULL,
  "status"           text NOT NULL DEFAULT 'ACTIVE' CHECK ("status" IN ('SCHEDULED', 'ACTIVE', 'ENDED')),
  "assignedByUserId" uuid NOT NULL REFERENCES "User" ("id") ON DELETE RESTRICT,
  "notes"            text,
  "createdAt"        timestamptz NOT NULL DEFAULT now(),
  "updatedAt"        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "HomeroomAssignmentEvent_time_check" CHECK ("endsAt" > "startsAt")
);

CREATE INDEX IF NOT EXISTS "HomeroomAssignmentEvent_class_status_idx"
  ON "HomeroomAssignmentEvent" ("classRoomId", "status", "startsAt" DESC);

CREATE INDEX IF NOT EXISTS "HomeroomAssignmentEvent_teacher_idx"
  ON "HomeroomAssignmentEvent" ("teacherId", "status");

DROP TRIGGER IF EXISTS "HomeroomAssignmentEvent_set_updated_at" ON "HomeroomAssignmentEvent";
CREATE TRIGGER "HomeroomAssignmentEvent_set_updated_at"
  BEFORE UPDATE ON "HomeroomAssignmentEvent"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE "HomeroomAssignmentEvent" ENABLE ROW LEVEL SECURITY;

-- 6. EraporTemplate (Kasus 4: Template E-Rapor diupload Wakil Bidang Kurikulum)
CREATE TABLE IF NOT EXISTS "EraporTemplate" (
  "id"               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "name"             text NOT NULL,
  "academicYearId"   uuid REFERENCES "AcademicYear" ("id") ON DELETE SET NULL,
  "fileUrl"          text NOT NULL,
  "fileName"         text NOT NULL,
  "headerTitle"      text,
  "footerNote"       text,
  "isActive"         boolean NOT NULL DEFAULT true,
  "uploadedByUserId" uuid NOT NULL REFERENCES "User" ("id") ON DELETE RESTRICT,
  "createdAt"        timestamptz NOT NULL DEFAULT now(),
  "updatedAt"        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "EraporTemplate_active_idx"
  ON "EraporTemplate" ("isActive", "updatedAt" DESC);

DROP TRIGGER IF EXISTS "EraporTemplate_set_updated_at" ON "EraporTemplate";
CREATE TRIGGER "EraporTemplate_set_updated_at"
  BEFORE UPDATE ON "EraporTemplate"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE "EraporTemplate" ENABLE ROW LEVEL SECURITY;

-- 7. MonthlyLearningMaterial (Kasus 4: Excel Materi Pembelajaran Bulanan Guru Mapel)
CREATE TABLE IF NOT EXISTS "MonthlyLearningMaterial" (
  "id"                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "teachingAssignmentId" uuid NOT NULL REFERENCES "TeachingAssignment" ("id") ON DELETE CASCADE,
  "teacherId"            uuid NOT NULL REFERENCES "TeacherStaff" ("id") ON DELETE CASCADE,
  "subjectId"            uuid NOT NULL REFERENCES "Subject" ("id") ON DELETE CASCADE,
  "classRoomId"          uuid NOT NULL REFERENCES "ClassRoom" ("id") ON DELETE CASCADE,
  "semesterId"           uuid NOT NULL REFERENCES "Semester" ("id") ON DELETE CASCADE,
  "monthNumber"          integer NOT NULL CHECK ("monthNumber" BETWEEN 1 AND 12),
  "yearNumber"           integer NOT NULL CHECK ("yearNumber" BETWEEN 2020 AND 2100),
  "title"                text NOT NULL,
  "fileUrl"              text NOT NULL,
  "fileName"             text NOT NULL,
  "parsedRows"           jsonb NOT NULL DEFAULT '[]'::jsonb,
  "summaryNotes"         text,
  "createdAt"            timestamptz NOT NULL DEFAULT now(),
  "updatedAt"            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "MonthlyLearningMaterial_teacher_idx"
  ON "MonthlyLearningMaterial" ("teacherId", "semesterId", "yearNumber" DESC, "monthNumber" DESC);

CREATE INDEX IF NOT EXISTS "MonthlyLearningMaterial_assignment_idx"
  ON "MonthlyLearningMaterial" ("teachingAssignmentId", "yearNumber" DESC, "monthNumber" DESC);

DROP TRIGGER IF EXISTS "MonthlyLearningMaterial_set_updated_at" ON "MonthlyLearningMaterial";
CREATE TRIGGER "MonthlyLearningMaterial_set_updated_at"
  BEFORE UPDATE ON "MonthlyLearningMaterial"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE "MonthlyLearningMaterial" ENABLE ROW LEVEL SECURITY;

-- 8. TeacherSubjectReportNote (Kasus 4: Catatan guru mata pelajaran untuk E-Rapor)
CREATE TABLE IF NOT EXISTS "TeacherSubjectReportNote" (
  "id"                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "studentId"            uuid NOT NULL REFERENCES "Student" ("id") ON DELETE CASCADE,
  "subjectId"            uuid NOT NULL REFERENCES "Subject" ("id") ON DELETE CASCADE,
  "semesterId"           uuid NOT NULL REFERENCES "Semester" ("id") ON DELETE CASCADE,
  "teacherId"            uuid NOT NULL REFERENCES "TeacherStaff" ("id") ON DELETE CASCADE,
  "noteText"             text NOT NULL,
  "competencyPredicate"  text,
  "createdAt"            timestamptz NOT NULL DEFAULT now(),
  "updatedAt"            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "TeacherSubjectReportNote_unique_key"
    UNIQUE ("studentId", "subjectId", "semesterId")
);

CREATE INDEX IF NOT EXISTS "TeacherSubjectReportNote_subject_semester_idx"
  ON "TeacherSubjectReportNote" ("subjectId", "semesterId");

DROP TRIGGER IF EXISTS "TeacherSubjectReportNote_set_updated_at" ON "TeacherSubjectReportNote";
CREATE TRIGGER "TeacherSubjectReportNote_set_updated_at"
  BEFORE UPDATE ON "TeacherSubjectReportNote"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE "TeacherSubjectReportNote" ENABLE ROW LEVEL SECURITY;

-- 9. ReportCard extensions for snapshot signatures, stamp & template reference
ALTER TABLE "ReportCard"
  ADD COLUMN IF NOT EXISTS "templateId" uuid REFERENCES "EraporTemplate" ("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "homeroomEventId" uuid REFERENCES "HomeroomAssignmentEvent" ("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "homeroomSignatureUrl" text,
  ADD COLUMN IF NOT EXISTS "principalSignatureUrl" text,
  ADD COLUMN IF NOT EXISTS "schoolStampUrl" text;

-- 10. CBT ExamType & Admin Attempt Reopen / Reset tracking (Kasus 5)
ALTER TABLE "Exam"
  ADD COLUMN IF NOT EXISTS "examType" text NOT NULL DEFAULT 'UJIAN_BESAR'
    CHECK ("examType" IN ('UJIAN_BESAR', 'ULANGAN_HARIAN', 'PTS', 'PAS')),
  ADD COLUMN IF NOT EXISTS "reportedToWakasekAt" timestamptz;

ALTER TABLE "ExamAttempt"
  ADD COLUMN IF NOT EXISTS "reopenedByUserId" uuid REFERENCES "User" ("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "reopenedAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "reopenCount" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "reopenReason" text;
