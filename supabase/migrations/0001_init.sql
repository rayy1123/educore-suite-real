-- ============================================================================
-- EduCore Suite — Initial PostgreSQL Schema (All 15 Modules)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. CANONICAL ENUMS (18)
-- ============================================================================

CREATE TYPE "RoleCode" AS ENUM (
  'SISWA', 'GURU', 'STAF_TU', 'GURU_PIKET', 'PEMBINA_ESKUL', 'ADMIN'
);

CREATE TYPE "ModuleCode" AS ENUM (
  'DASHBOARD', 'STUDENTS', 'TEACHERS', 'EPOIN', 'ATTENDANCE', 'CBT',
  'EJOURNAL', 'ERAPOR', 'ESURAT', 'BUKU_INDUK', 'EVOTING',
  'NOTIFICATIONS', 'USERS_ROLES', 'SETTINGS', 'REPORTS'
);

CREATE TYPE "StudentStatus" AS ENUM (
  'ACTIVE', 'GRADUATED', 'TRANSFERRED', 'SUSPENDED'
);

CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE');

CREATE TYPE "PointType" AS ENUM ('ACHIEVEMENT', 'VIOLATION');

CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TYPE "GuidanceTier" AS ENUM (
  'TELADAN', 'NORMAL', 'SP_1', 'SP_2', 'SP_3'
);

CREATE TYPE "SanctionStatus" AS ENUM ('OPEN', 'IN_GUIDANCE', 'RESOLVED');

CREATE TYPE "AttendanceScope" AS ENUM ('DAILY', 'SUBJECT');

CREATE TYPE "AttendanceStatus" AS ENUM ('HADIR', 'IZIN', 'SAKIT', 'ALPHA');

CREATE TYPE "QuestionType" AS ENUM ('MULTIPLE_CHOICE', 'TRUE_FALSE', 'ESSAY');

CREATE TYPE "ExamStatus" AS ENUM (
  'DRAFT', 'PUBLISHED', 'ONGOING', 'CLOSED', 'ARCHIVED'
);

CREATE TYPE "AttemptStatus" AS ENUM (
  'IN_PROGRESS', 'SUBMITTED', 'GRADED', 'EXPIRED'
);

CREATE TYPE "JournalStatus" AS ENUM (
  'SUBMITTED', 'VERIFIED', 'REVISION_NEEDED'
);

CREATE TYPE "ReportCardStatus" AS ENUM ('DRAFT', 'FINALIZED', 'PUBLISHED');

CREATE TYPE "LetterDirection" AS ENUM ('INCOMING', 'OUTGOING');

CREATE TYPE "ElectionStatus" AS ENUM ('DRAFT', 'ACTIVE', 'CLOSED');

CREATE TYPE "ExportStatus" AS ENUM (
  'PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'
);

-- ============================================================================
-- 2. TRIGGER FUNCTIONS (updatedAt & AuditLog immutability)
-- ============================================================================

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW."updatedAt" = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'AuditLog is append-only and cannot be updated or deleted';
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- 3.1 AUTH, RBAC & AUDIT (USERS_ROLES, SETTINGS)
-- ============================================================================

CREATE TABLE "User" (
  "id"              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "username"        text NOT NULL UNIQUE,
  "email"           text UNIQUE,
  "passwordHash"    text NOT NULL,
  "roleCode"        "RoleCode" NOT NULL,
  "isActive"        boolean NOT NULL DEFAULT true,
  "themePreference" jsonb NOT NULL DEFAULT '{"mode":"light","accent":"indigo"}'::jsonb,
  "lastLoginAt"     timestamptz,
  "deletedAt"       timestamptz,
  "createdAt"       timestamptz NOT NULL DEFAULT now(),
  "updatedAt"       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "User_roleCode_isActive_idx" ON "User" ("roleCode", "isActive");

CREATE TABLE "Permission" (
  "id"        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "module"    "ModuleCode" NOT NULL,
  "action"    text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "Permission_module_action_key" UNIQUE ("module", "action")
);

CREATE TABLE "RolePermission" (
  "id"           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "roleCode"     "RoleCode" NOT NULL,
  "permissionId" uuid NOT NULL REFERENCES "Permission" ("id") ON DELETE CASCADE,
  "createdAt"    timestamptz NOT NULL DEFAULT now(),
  "updatedAt"    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "RolePermission_roleCode_permissionId_key" UNIQUE ("roleCode", "permissionId")
);

CREATE TABLE "Session" (
  "id"        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "userId"    uuid NOT NULL REFERENCES "User" ("id") ON DELETE CASCADE,
  "tokenHash" text NOT NULL UNIQUE,
  "ipAddress" text,
  "userAgent" text,
  "expiresAt" timestamptz NOT NULL,
  "revokedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "Session_userId_expiresAt_idx" ON "Session" ("userId", "expiresAt");

CREATE TABLE "AuditLog" (
  "id"          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "actorUserId" uuid REFERENCES "User" ("id") ON DELETE SET NULL,
  "actorRole"   "RoleCode" NOT NULL,
  "module"      "ModuleCode" NOT NULL,
  "action"      text NOT NULL,
  "entityType"  text NOT NULL,
  "entityId"    text NOT NULL,
  "oldValues"   jsonb,
  "newValues"   jsonb,
  "ipAddress"   text,
  "createdAt"   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "AuditLog_module_createdAt_idx" ON "AuditLog" ("module", "createdAt");
CREATE INDEX "AuditLog_actorUserId_idx" ON "AuditLog" ("actorUserId");

CREATE TRIGGER "AuditLog_immutable"
  BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

-- ============================================================================
-- 3.2 ACADEMIC STRUCTURE & SETTINGS (SETTINGS)
-- ============================================================================

CREATE TABLE "SchoolSetting" (
  "id"               text PRIMARY KEY DEFAULT 'default',
  "schoolName"       text NOT NULL,
  "npsn"             text,
  "address"          text,
  "phone"            text,
  "email"            text,
  "principalName"    text,
  "principalNip"     text,
  "logoUrl"          text,
  "epoinResetPolicy" text NOT NULL DEFAULT 'RESET_ANNUAL',
  "defaultAccent"    text NOT NULL DEFAULT 'indigo',
  "createdAt"        timestamptz NOT NULL DEFAULT now(),
  "updatedAt"        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "AcademicYear" (
  "id"        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "name"      text NOT NULL UNIQUE,
  "startDate" timestamptz NOT NULL,
  "endDate"   timestamptz NOT NULL,
  "isActive"  boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "Semester" (
  "id"             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "academicYearId" uuid NOT NULL REFERENCES "AcademicYear" ("id") ON DELETE CASCADE,
  "number"         integer NOT NULL,
  "name"           text NOT NULL,
  "isActive"       boolean NOT NULL DEFAULT false,
  "createdAt"      timestamptz NOT NULL DEFAULT now(),
  "updatedAt"      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "Semester_academicYearId_number_key" UNIQUE ("academicYearId", "number")
);

CREATE TABLE "Major" (
  "id"        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "code"      text NOT NULL UNIQUE,
  "name"      text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "Subject" (
  "id"        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "code"      text NOT NULL UNIQUE,
  "name"      text NOT NULL,
  "kkm"       integer NOT NULL DEFAULT 75,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 3.3 PEOPLE (STUDENTS, TEACHERS)
-- ============================================================================

CREATE TABLE "TeacherStaff" (
  "id"        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "userId"    uuid NOT NULL UNIQUE REFERENCES "User" ("id") ON DELETE RESTRICT,
  "nip"       text UNIQUE,
  "nuptk"     text UNIQUE,
  "fullName"  text NOT NULL,
  "staffType" text NOT NULL,
  "phone"     text,
  "email"     text,
  "photoUrl"  text,
  "isActive"  boolean NOT NULL DEFAULT true,
  "deletedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "ClassRoom" (
  "id"                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "name"              text NOT NULL,
  "gradeLevel"        integer NOT NULL,
  "majorId"           uuid NOT NULL REFERENCES "Major" ("id") ON DELETE RESTRICT,
  "academicYearId"    uuid NOT NULL REFERENCES "AcademicYear" ("id") ON DELETE CASCADE,
  "homeroomTeacherId" uuid REFERENCES "TeacherStaff" ("id") ON DELETE SET NULL,
  "createdAt"         timestamptz NOT NULL DEFAULT now(),
  "updatedAt"         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ClassRoom_name_academicYearId_key" UNIQUE ("name", "academicYearId")
);

CREATE TABLE "Student" (
  "id"         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "userId"     uuid NOT NULL UNIQUE REFERENCES "User" ("id") ON DELETE RESTRICT,
  "nis"        text NOT NULL UNIQUE,
  "nisn"       text UNIQUE,
  "fullName"   text NOT NULL,
  "gender"     "Gender" NOT NULL,
  "birthPlace" text,
  "birthDate"  timestamptz,
  "address"    text,
  "phone"      text,
  "photoUrl"   text,
  "entryYear"  integer NOT NULL,
  "status"     "StudentStatus" NOT NULL DEFAULT 'ACTIVE',
  "deletedAt"  timestamptz,
  "createdAt"  timestamptz NOT NULL DEFAULT now(),
  "updatedAt"  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "Student_status_idx" ON "Student" ("status");
CREATE INDEX "Student_fullName_idx" ON "Student" ("fullName");

CREATE TABLE "Guardian" (
  "id"         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "studentId"  uuid NOT NULL REFERENCES "Student" ("id") ON DELETE CASCADE,
  "relation"   text NOT NULL,
  "fullName"   text NOT NULL,
  "phone"      text NOT NULL,
  "email"      text,
  "occupation" text,
  "createdAt"  timestamptz NOT NULL DEFAULT now(),
  "updatedAt"  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "ClassEnrollment" (
  "id"             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "studentId"      uuid NOT NULL REFERENCES "Student" ("id") ON DELETE CASCADE,
  "classRoomId"    uuid NOT NULL REFERENCES "ClassRoom" ("id") ON DELETE CASCADE,
  "academicYearId" uuid NOT NULL REFERENCES "AcademicYear" ("id") ON DELETE CASCADE,
  "isActive"       boolean NOT NULL DEFAULT true,
  "createdAt"      timestamptz NOT NULL DEFAULT now(),
  "updatedAt"      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ClassEnrollment_studentId_academicYearId_key" UNIQUE ("studentId", "academicYearId")
);

CREATE TABLE "TeachingAssignment" (
  "id"          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "teacherId"   uuid NOT NULL REFERENCES "TeacherStaff" ("id") ON DELETE CASCADE,
  "subjectId"   uuid NOT NULL REFERENCES "Subject" ("id") ON DELETE CASCADE,
  "classRoomId" uuid NOT NULL REFERENCES "ClassRoom" ("id") ON DELETE CASCADE,
  "semesterId"  uuid NOT NULL REFERENCES "Semester" ("id") ON DELETE CASCADE,
  "createdAt"   timestamptz NOT NULL DEFAULT now(),
  "updatedAt"   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "TeachingAssignment_teacherId_subjectId_classRoomId_semesterId_key" UNIQUE ("teacherId", "subjectId", "classRoomId", "semesterId")
);

-- ============================================================================
-- 3.9 E-SURAT (ESURAT) — placed before SanctionCase for FK reference
-- ============================================================================

CREATE TABLE "LetterTemplate" (
  "id"           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "code"         text NOT NULL UNIQUE,
  "name"         text NOT NULL,
  "categoryCode" text NOT NULL,
  "bodyHtml"     text NOT NULL,
  "isActive"     boolean NOT NULL DEFAULT true,
  "createdAt"    timestamptz NOT NULL DEFAULT now(),
  "updatedAt"    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "Letter" (
  "id"                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "referenceNumber"   text NOT NULL UNIQUE,
  "direction"         "LetterDirection" NOT NULL,
  "categoryCode"      text NOT NULL,
  "subject"           text NOT NULL,
  "recipientOrSender" text NOT NULL,
  "letterDate"        date NOT NULL,
  "contentHtml"       text,
  "fileUrl"           text,
  "templateId"        uuid REFERENCES "LetterTemplate" ("id") ON DELETE SET NULL,
  "relatedStudentId"  uuid REFERENCES "Student" ("id") ON DELETE SET NULL,
  "createdByUserId"   uuid NOT NULL REFERENCES "User" ("id") ON DELETE RESTRICT,
  "createdAt"         timestamptz NOT NULL DEFAULT now(),
  "updatedAt"         timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 3.4 E-POIN (EPOIN)
-- ============================================================================

CREATE TABLE "PointCategory" (
  "id"          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "code"        text NOT NULL UNIQUE,
  "name"        text NOT NULL,
  "type"        "PointType" NOT NULL,
  "points"      integer NOT NULL,
  "description" text,
  "isActive"    boolean NOT NULL DEFAULT true,
  "deletedAt"   timestamptz,
  "createdAt"   timestamptz NOT NULL DEFAULT now(),
  "updatedAt"   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "PointRecord" (
  "id"               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "studentId"        uuid NOT NULL REFERENCES "Student" ("id") ON DELETE CASCADE,
  "categoryId"       uuid NOT NULL REFERENCES "PointCategory" ("id") ON DELETE RESTRICT,
  "academicYearId"   uuid NOT NULL REFERENCES "AcademicYear" ("id") ON DELETE RESTRICT,
  "semesterId"       uuid NOT NULL REFERENCES "Semester" ("id") ON DELETE RESTRICT,
  "type"             "PointType" NOT NULL,
  "pointsSnapshot"   integer NOT NULL,
  "occurredAt"       timestamptz NOT NULL DEFAULT now(),
  "notes"            text,
  "evidenceUrl"      text,
  "recordedByUserId" uuid NOT NULL REFERENCES "User" ("id") ON DELETE RESTRICT,
  "status"           "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
  "approvedByUserId" uuid REFERENCES "User" ("id") ON DELETE SET NULL,
  "approvedAt"       timestamptz,
  "createdAt"        timestamptz NOT NULL DEFAULT now(),
  "updatedAt"        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "PointRecord_studentId_academicYearId_status_idx" ON "PointRecord" ("studentId", "academicYearId", "status");
CREATE INDEX "PointRecord_status_createdAt_idx" ON "PointRecord" ("status", "createdAt");

CREATE TABLE "SanctionCase" (
  "id"                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "studentId"         uuid NOT NULL REFERENCES "Student" ("id") ON DELETE CASCADE,
  "academicYearId"    uuid NOT NULL REFERENCES "AcademicYear" ("id") ON DELETE RESTRICT,
  "tier"              "GuidanceTier" NOT NULL,
  "netScoreAtTrigger" integer NOT NULL,
  "status"            "SanctionStatus" NOT NULL DEFAULT 'OPEN',
  "handlerUserId"     uuid REFERENCES "User" ("id") ON DELETE SET NULL,
  "guidanceNotes"     text,
  "letterId"          uuid REFERENCES "Letter" ("id") ON DELETE SET NULL,
  "resolvedAt"        timestamptz,
  "createdAt"         timestamptz NOT NULL DEFAULT now(),
  "updatedAt"         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "SanctionCase_studentId_status_idx" ON "SanctionCase" ("studentId", "status");

-- ============================================================================
-- 3.5 DIGITAL ATTENDANCE (ATTENDANCE)
-- ============================================================================

CREATE TABLE "AttendanceSession" (
  "id"                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "scope"                "AttendanceScope" NOT NULL,
  "classRoomId"          uuid NOT NULL REFERENCES "ClassRoom" ("id") ON DELETE CASCADE,
  "semesterId"           uuid NOT NULL REFERENCES "Semester" ("id") ON DELETE RESTRICT,
  "teachingAssignmentId" uuid REFERENCES "TeachingAssignment" ("id") ON DELETE SET NULL,
  "date"                 date NOT NULL,
  "recordedByUserId"     uuid NOT NULL REFERENCES "User" ("id") ON DELETE RESTRICT,
  "createdAt"            timestamptz NOT NULL DEFAULT now(),
  "updatedAt"            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "AttendanceSession_classRoomId_date_idx" ON "AttendanceSession" ("classRoomId", "date");

CREATE TABLE "AttendanceRecord" (
  "id"            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "sessionId"     uuid NOT NULL REFERENCES "AttendanceSession" ("id") ON DELETE CASCADE,
  "studentId"     uuid NOT NULL REFERENCES "Student" ("id") ON DELETE CASCADE,
  "status"        "AttendanceStatus" NOT NULL,
  "notes"         text,
  "attachmentUrl" text,
  "createdAt"     timestamptz NOT NULL DEFAULT now(),
  "updatedAt"     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "AttendanceRecord_sessionId_studentId_key" UNIQUE ("sessionId", "studentId")
);

CREATE INDEX "AttendanceRecord_studentId_status_idx" ON "AttendanceRecord" ("studentId", "status");

-- ============================================================================
-- 3.6 COMPUTER BASED TEST (CBT)
-- ============================================================================

CREATE TABLE "QuestionBank" (
  "id"         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "subjectId"  uuid NOT NULL REFERENCES "Subject" ("id") ON DELETE RESTRICT,
  "teacherId"  uuid NOT NULL REFERENCES "TeacherStaff" ("id") ON DELETE RESTRICT,
  "title"      text NOT NULL,
  "gradeLevel" integer NOT NULL,
  "createdAt"  timestamptz NOT NULL DEFAULT now(),
  "updatedAt"  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "Question" (
  "id"            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "bankId"        uuid NOT NULL REFERENCES "QuestionBank" ("id") ON DELETE CASCADE,
  "type"          "QuestionType" NOT NULL,
  "prompt"        text NOT NULL,
  "options"       jsonb,
  "correctAnswer" text,
  "points"        integer NOT NULL DEFAULT 1,
  "imageUrl"      text,
  "createdAt"     timestamptz NOT NULL DEFAULT now(),
  "updatedAt"     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "Exam" (
  "id"                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "title"                 text NOT NULL,
  "subjectId"             uuid NOT NULL REFERENCES "Subject" ("id") ON DELETE RESTRICT,
  "semesterId"            uuid NOT NULL REFERENCES "Semester" ("id") ON DELETE RESTRICT,
  "classRoomIds"          text[] NOT NULL DEFAULT '{}'::text[],
  "createdByTeacherId"    uuid NOT NULL REFERENCES "TeacherStaff" ("id") ON DELETE RESTRICT,
  "durationMinutes"       integer NOT NULL,
  "startAt"               timestamptz NOT NULL,
  "endAt"                 timestamptz NOT NULL,
  "shuffleQuestions"      boolean NOT NULL DEFAULT false,
  "showResultImmediately" boolean NOT NULL DEFAULT false,
  "status"                "ExamStatus" NOT NULL DEFAULT 'DRAFT',
  "createdAt"             timestamptz NOT NULL DEFAULT now(),
  "updatedAt"             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "ExamQuestion" (
  "id"             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "examId"         uuid NOT NULL REFERENCES "Exam" ("id") ON DELETE CASCADE,
  "questionId"     uuid NOT NULL REFERENCES "Question" ("id") ON DELETE CASCADE,
  "orderIndex"     integer NOT NULL,
  "pointsOverride" integer,
  "createdAt"      timestamptz NOT NULL DEFAULT now(),
  "updatedAt"      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ExamQuestion_examId_questionId_key" UNIQUE ("examId", "questionId")
);

CREATE TABLE "ExamAttempt" (
  "id"                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "examId"              uuid NOT NULL REFERENCES "Exam" ("id") ON DELETE CASCADE,
  "studentId"           uuid NOT NULL REFERENCES "Student" ("id") ON DELETE CASCADE,
  "startedAt"           timestamptz NOT NULL DEFAULT now(),
  "expiresAt"           timestamptz NOT NULL,
  "submittedAt"         timestamptz,
  "status"              "AttemptStatus" NOT NULL DEFAULT 'IN_PROGRESS',
  "totalScore"          numeric(6, 2),
  "tabSwitchCount"      integer NOT NULL DEFAULT 0,
  "fullscreenExitCount" integer NOT NULL DEFAULT 0,
  "createdAt"           timestamptz NOT NULL DEFAULT now(),
  "updatedAt"           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ExamAttempt_examId_studentId_key" UNIQUE ("examId", "studentId")
);

CREATE TABLE "ExamAnswer" (
  "id"               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "attemptId"        uuid NOT NULL REFERENCES "ExamAttempt" ("id") ON DELETE CASCADE,
  "questionId"       uuid NOT NULL REFERENCES "Question" ("id") ON DELETE CASCADE,
  "selectedOptionId" text,
  "essayText"        text,
  "isCorrect"        boolean,
  "scoreAwarded"     numeric(6, 2),
  "createdAt"        timestamptz NOT NULL DEFAULT now(),
  "updatedAt"        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ExamAnswer_attemptId_questionId_key" UNIQUE ("attemptId", "questionId")
);

-- ============================================================================
-- 3.7 E-JOURNAL (EJOURNAL)
-- ============================================================================

CREATE TABLE "TeachingJournal" (
  "id"                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "teachingAssignmentId" uuid NOT NULL REFERENCES "TeachingAssignment" ("id") ON DELETE CASCADE,
  "date"                 date NOT NULL,
  "topic"                text NOT NULL,
  "learningMethod"       text NOT NULL,
  "notes"                text,
  "absentCount"          integer NOT NULL DEFAULT 0,
  "attachmentUrl"        text,
  "status"               "JournalStatus" NOT NULL DEFAULT 'SUBMITTED',
  "verifiedByUserId"     uuid REFERENCES "User" ("id") ON DELETE SET NULL,
  "verifiedAt"           timestamptz,
  "verifierNotes"        text,
  "createdAt"            timestamptz NOT NULL DEFAULT now(),
  "updatedAt"            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "TeachingJournal_teachingAssignmentId_date_idx" ON "TeachingJournal" ("teachingAssignmentId", "date");

-- ============================================================================
-- 3.8 E-RAPOR (ERAPOR)
-- ============================================================================

CREATE TABLE "GradeComponent" (
  "id"            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "subjectId"     uuid NOT NULL REFERENCES "Subject" ("id") ON DELETE CASCADE,
  "semesterId"    uuid NOT NULL REFERENCES "Semester" ("id") ON DELETE CASCADE,
  "name"          text NOT NULL,
  "weightPercent" integer NOT NULL,
  "createdAt"     timestamptz NOT NULL DEFAULT now(),
  "updatedAt"     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "StudentGrade" (
  "id"           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "studentId"    uuid NOT NULL REFERENCES "Student" ("id") ON DELETE CASCADE,
  "subjectId"    uuid NOT NULL REFERENCES "Subject" ("id") ON DELETE CASCADE,
  "semesterId"   uuid NOT NULL REFERENCES "Semester" ("id") ON DELETE CASCADE,
  "componentId"  uuid NOT NULL REFERENCES "GradeComponent" ("id") ON DELETE CASCADE,
  "score"        numeric(5, 2) NOT NULL,
  "sourceExamId" uuid REFERENCES "Exam" ("id") ON DELETE SET NULL,
  "createdAt"    timestamptz NOT NULL DEFAULT now(),
  "updatedAt"    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "StudentGrade_studentId_componentId_key" UNIQUE ("studentId", "componentId")
);

CREATE TABLE "ReportCard" (
  "id"                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "studentId"         uuid NOT NULL REFERENCES "Student" ("id") ON DELETE CASCADE,
  "semesterId"        uuid NOT NULL REFERENCES "Semester" ("id") ON DELETE CASCADE,
  "classRoomId"       uuid NOT NULL REFERENCES "ClassRoom" ("id") ON DELETE CASCADE,
  "averageScore"      numeric(5, 2) NOT NULL,
  "attendanceSummary" jsonb NOT NULL,
  "epoinSummary"      jsonb NOT NULL,
  "homeroomNotes"     text,
  "status"            "ReportCardStatus" NOT NULL DEFAULT 'DRAFT',
  "publishedAt"       timestamptz,
  "pdfUrl"            text,
  "createdAt"         timestamptz NOT NULL DEFAULT now(),
  "updatedAt"         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ReportCard_studentId_semesterId_key" UNIQUE ("studentId", "semesterId")
);

-- ============================================================================
-- 3.10 BUKU INDUK (BUKU_INDUK)
-- ============================================================================

CREATE TABLE "StudentArchiveRecord" (
  "id"                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "studentId"         uuid NOT NULL UNIQUE REFERENCES "Student" ("id") ON DELETE CASCADE,
  "nis"               text NOT NULL,
  "nisn"              text,
  "fullName"          text NOT NULL,
  "bioSnapshot"       jsonb NOT NULL,
  "academicHistory"   jsonb NOT NULL,
  "epoinFinalSummary" jsonb NOT NULL,
  "graduationYear"    integer,
  "certificateNumber" text,
  "archivedAt"        timestamptz NOT NULL DEFAULT now(),
  "createdAt"         timestamptz NOT NULL DEFAULT now(),
  "updatedAt"         timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 3.11 E-VOTING (EVOTING)
-- ============================================================================

CREATE TABLE "Election" (
  "id"                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "title"                 text NOT NULL,
  "description"           text,
  "startAt"               timestamptz NOT NULL,
  "endAt"                 timestamptz NOT NULL,
  "eligibleRoles"         "RoleCode"[] NOT NULL DEFAULT '{}'::"RoleCode"[],
  "status"                "ElectionStatus" NOT NULL DEFAULT 'DRAFT',
  "showLiveTallyToVoters" boolean NOT NULL DEFAULT false,
  "createdAt"             timestamptz NOT NULL DEFAULT now(),
  "updatedAt"             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "ElectionCandidate" (
  "id"          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "electionId"  uuid NOT NULL REFERENCES "Election" ("id") ON DELETE CASCADE,
  "orderNumber" integer NOT NULL,
  "name"        text NOT NULL,
  "vision"      text,
  "mission"     text,
  "photoUrl"    text,
  "createdAt"   timestamptz NOT NULL DEFAULT now(),
  "updatedAt"   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "VoteBallot" (
  "id"          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "electionId"  uuid NOT NULL REFERENCES "Election" ("id") ON DELETE CASCADE,
  "voterUserId" uuid NOT NULL REFERENCES "User" ("id") ON DELETE CASCADE,
  "candidateId" uuid NOT NULL REFERENCES "ElectionCandidate" ("id") ON DELETE CASCADE,
  "castAt"      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "VoteBallot_electionId_voterUserId_key" UNIQUE ("electionId", "voterUserId")
);

-- ============================================================================
-- 3.12 NOTIFICATIONS & REPORTS (NOTIFICATIONS, REPORTS)
-- ============================================================================

CREATE TABLE "Announcement" (
  "id"              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "title"           text NOT NULL,
  "body"            text NOT NULL,
  "targetRoles"     "RoleCode"[] NOT NULL DEFAULT '{}'::"RoleCode"[],
  "isPinned"        boolean NOT NULL DEFAULT false,
  "publishedAt"     timestamptz NOT NULL DEFAULT now(),
  "expiresAt"       timestamptz,
  "createdByUserId" uuid NOT NULL REFERENCES "User" ("id") ON DELETE RESTRICT,
  "createdAt"       timestamptz NOT NULL DEFAULT now(),
  "updatedAt"       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "Notification" (
  "id"        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "userId"    uuid NOT NULL REFERENCES "User" ("id") ON DELETE CASCADE,
  "module"    "ModuleCode" NOT NULL,
  "title"     text NOT NULL,
  "message"   text NOT NULL,
  "actionUrl" text,
  "isRead"    boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "Notification_userId_isRead_createdAt_idx" ON "Notification" ("userId", "isRead", "createdAt");

CREATE TABLE "ExportJob" (
  "id"                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "requestedByUserId" uuid NOT NULL REFERENCES "User" ("id") ON DELETE CASCADE,
  "module"            "ModuleCode" NOT NULL,
  "format"            text NOT NULL,
  "filters"           jsonb NOT NULL DEFAULT '{}'::jsonb,
  "status"            "ExportStatus" NOT NULL DEFAULT 'PENDING',
  "fileUrl"           text,
  "errorMessage"      text,
  "completedAt"       timestamptz,
  "createdAt"         timestamptz NOT NULL DEFAULT now(),
  "updatedAt"         timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 4. UPDATED_AT TRIGGERS (All tables with updatedAt)
-- ============================================================================

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'User', 'Permission', 'RolePermission', 'Session',
    'SchoolSetting', 'AcademicYear', 'Semester', 'Major', 'Subject',
    'TeacherStaff', 'ClassRoom', 'Student', 'Guardian', 'ClassEnrollment', 'TeachingAssignment',
    'LetterTemplate', 'Letter', 'PointCategory', 'PointRecord', 'SanctionCase',
    'AttendanceSession', 'AttendanceRecord',
    'QuestionBank', 'Question', 'Exam', 'ExamQuestion', 'ExamAttempt', 'ExamAnswer',
    'TeachingJournal',
    'GradeComponent', 'StudentGrade', 'ReportCard',
    'StudentArchiveRecord',
    'Election', 'ElectionCandidate',
    'Announcement', 'ExportJob'
  ]
  LOOP
    EXECUTE format(
      'CREATE TRIGGER "%s_set_updated_at" BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at();',
      tbl, tbl
    );
  END LOOP;
END $$;

-- ============================================================================
-- 5. ROW LEVEL SECURITY (Deny direct anon/client access; server uses service_role)
-- ============================================================================

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'User', 'Permission', 'RolePermission', 'Session', 'AuditLog',
    'SchoolSetting', 'AcademicYear', 'Semester', 'Major', 'Subject',
    'TeacherStaff', 'ClassRoom', 'Student', 'Guardian', 'ClassEnrollment', 'TeachingAssignment',
    'LetterTemplate', 'Letter', 'PointCategory', 'PointRecord', 'SanctionCase',
    'AttendanceSession', 'AttendanceRecord',
    'QuestionBank', 'Question', 'Exam', 'ExamQuestion', 'ExamAttempt', 'ExamAnswer',
    'TeachingJournal',
    'GradeComponent', 'StudentGrade', 'ReportCard',
    'StudentArchiveRecord',
    'Election', 'ElectionCandidate', 'VoteBallot',
    'Announcement', 'Notification', 'ExportJob'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
  END LOOP;
END $$;
