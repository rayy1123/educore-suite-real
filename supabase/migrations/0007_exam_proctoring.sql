-- ============================================================================
-- MIGRATION 0007: EDUCORE EXAM PROCTORING (PHASE 1)
-- Preserves existing Exam / ExamAttempt / ExamAnswer contract.
-- Enforces composite FKs on (examRoomId, examEventId), unique student-per-event,
-- and room-level access auditability without adding any static PENGAWAS RoleCode.
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ExamEventStatus') THEN
    CREATE TYPE "ExamEventStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ONGOING', 'CLOSED', 'CANCELLED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProctorConnectionStatus') THEN
    CREATE TYPE "ProctorConnectionStatus" AS ENUM ('OFFLINE', 'ONLINE', 'DISCONNECTED', 'RECONNECTING');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProctorActivitySeverity') THEN
    CREATE TYPE "ProctorActivitySeverity" AS ENUM ('INFO', 'WARNING', 'CRITICAL');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "ExamEvent" (
  "id"                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "title"               text NOT NULL,
  "description"         text,
  "academicYearId"      uuid NOT NULL REFERENCES "AcademicYear" ("id") ON DELETE RESTRICT,
  "semesterId"          uuid NOT NULL REFERENCES "Semester" ("id") ON DELETE RESTRICT,
  "startsAt"            timestamptz NOT NULL,
  "endsAt"              timestamptz NOT NULL,
  "defaultRoomCapacity" integer NOT NULL DEFAULT 36,
  "status"              "ExamEventStatus" NOT NULL DEFAULT 'DRAFT',
  "createdByUserId"     uuid NOT NULL REFERENCES "User" ("id") ON DELETE RESTRICT,
  "createdAt"           timestamptz NOT NULL DEFAULT now(),
  "updatedAt"           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ExamEvent_endsAt_after_startsAt_chk" CHECK ("endsAt" > "startsAt"),
  CONSTRAINT "ExamEvent_defaultRoomCapacity_chk" CHECK ("defaultRoomCapacity" BETWEEN 1 AND 100)
);

CREATE INDEX IF NOT EXISTS "ExamEvent_status_startsAt_endsAt_idx"
  ON "ExamEvent" ("status", "startsAt", "endsAt");
CREATE INDEX IF NOT EXISTS "ExamEvent_semesterId_idx"
  ON "ExamEvent" ("semesterId");

CREATE TABLE IF NOT EXISTS "ExamEventExam" (
  "id"          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "examEventId" uuid NOT NULL REFERENCES "ExamEvent" ("id") ON DELETE CASCADE,
  "examId"      uuid NOT NULL REFERENCES "Exam" ("id") ON DELETE RESTRICT,
  "createdAt"   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ExamEventExam_examEventId_examId_key" UNIQUE ("examEventId", "examId")
);

CREATE INDEX IF NOT EXISTS "ExamEventExam_examId_idx" ON "ExamEventExam" ("examId");

CREATE TABLE IF NOT EXISTS "ExamRoom" (
  "id"           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "examEventId"  uuid NOT NULL REFERENCES "ExamEvent" ("id") ON DELETE CASCADE,
  "code"         text NOT NULL,
  "name"         text NOT NULL,
  "location"     text,
  "capacity"     integer NOT NULL DEFAULT 36,
  "displayOrder" integer NOT NULL DEFAULT 1,
  "createdAt"    timestamptz NOT NULL DEFAULT now(),
  "updatedAt"    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ExamRoom_capacity_chk" CHECK ("capacity" BETWEEN 1 AND 100),
  CONSTRAINT "ExamRoom_displayOrder_chk" CHECK ("displayOrder" >= 1),
  CONSTRAINT "ExamRoom_examEventId_code_key" UNIQUE ("examEventId", "code"),
  CONSTRAINT "ExamRoom_id_examEventId_key" UNIQUE ("id", "examEventId")
);

CREATE INDEX IF NOT EXISTS "ExamRoom_examEventId_displayOrder_idx"
  ON "ExamRoom" ("examEventId", "displayOrder");

CREATE TABLE IF NOT EXISTS "ExamRoomStudent" (
  "id"                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "examEventId"       uuid NOT NULL,
  "examRoomId"        uuid NOT NULL,
  "studentId"         uuid NOT NULL REFERENCES "Student" ("id") ON DELETE RESTRICT,
  "seatNumber"        integer NOT NULL,
  "participantNumber" text NOT NULL,
  "createdAt"         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ExamRoomStudent_seatNumber_chk" CHECK ("seatNumber" >= 1),
  CONSTRAINT "ExamRoomStudent_room_event_fkey"
    FOREIGN KEY ("examRoomId", "examEventId")
    REFERENCES "ExamRoom" ("id", "examEventId")
    ON DELETE CASCADE,
  CONSTRAINT "ExamRoomStudent_examEventId_studentId_key" UNIQUE ("examEventId", "studentId"),
  CONSTRAINT "ExamRoomStudent_examRoomId_seatNumber_key" UNIQUE ("examRoomId", "seatNumber")
);

CREATE INDEX IF NOT EXISTS "ExamRoomStudent_examRoomId_idx" ON "ExamRoomStudent" ("examRoomId");
CREATE INDEX IF NOT EXISTS "ExamRoomStudent_studentId_idx" ON "ExamRoomStudent" ("studentId");

CREATE TABLE IF NOT EXISTS "ExamRoomProctor" (
  "id"               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "examEventId"      uuid NOT NULL,
  "examRoomId"       uuid NOT NULL,
  "teacherId"        uuid NOT NULL REFERENCES "TeacherStaff" ("id") ON DELETE RESTRICT,
  "isLeadProctor"    boolean NOT NULL DEFAULT true,
  "assignedByUserId" uuid NOT NULL REFERENCES "User" ("id") ON DELETE RESTRICT,
  "createdAt"        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ExamRoomProctor_room_event_fkey"
    FOREIGN KEY ("examRoomId", "examEventId")
    REFERENCES "ExamRoom" ("id", "examEventId")
    ON DELETE CASCADE,
  CONSTRAINT "ExamRoomProctor_examRoomId_teacherId_key" UNIQUE ("examRoomId", "teacherId")
);

CREATE INDEX IF NOT EXISTS "ExamRoomProctor_teacherId_idx" ON "ExamRoomProctor" ("teacherId");
CREATE INDEX IF NOT EXISTS "ExamRoomProctor_examEventId_idx" ON "ExamRoomProctor" ("examEventId");

CREATE TABLE IF NOT EXISTS "ProctorParticipantState" (
  "id"               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "examEventId"      uuid NOT NULL,
  "examRoomId"       uuid NOT NULL,
  "studentId"        uuid NOT NULL REFERENCES "Student" ("id") ON DELETE CASCADE,
  "attemptId"        uuid REFERENCES "ExamAttempt" ("id") ON DELETE SET NULL,
  "connectionStatus" "ProctorConnectionStatus" NOT NULL DEFAULT 'OFFLINE',
  "flaggedForReview" boolean NOT NULL DEFAULT false,
  "flagReason"       text,
  "lastHeartbeatAt"  timestamptz,
  "updatedAt"        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ProctorParticipantState_room_event_fkey"
    FOREIGN KEY ("examRoomId", "examEventId")
    REFERENCES "ExamRoom" ("id", "examEventId")
    ON DELETE CASCADE,
  CONSTRAINT "ProctorParticipantState_examRoomId_studentId_key" UNIQUE ("examRoomId", "studentId")
);

CREATE INDEX IF NOT EXISTS "ProctorParticipantState_attemptId_idx"
  ON "ProctorParticipantState" ("attemptId");

CREATE TABLE IF NOT EXISTS "ExamProctorLog" (
  "id"          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "examEventId" uuid NOT NULL,
  "examRoomId"  uuid NOT NULL,
  "studentId"   uuid REFERENCES "Student" ("id") ON DELETE SET NULL,
  "attemptId"   uuid REFERENCES "ExamAttempt" ("id") ON DELETE SET NULL,
  "actorUserId" uuid REFERENCES "User" ("id") ON DELETE SET NULL,
  "eventType"   text NOT NULL,
  "severity"    "ProctorActivitySeverity" NOT NULL DEFAULT 'INFO',
  "detail"      text,
  "metadata"    jsonb NOT NULL DEFAULT '{}'::jsonb,
  "createdAt"   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ExamProctorLog_room_event_fkey"
    FOREIGN KEY ("examRoomId", "examEventId")
    REFERENCES "ExamRoom" ("id", "examEventId")
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "ExamProctorLog_examRoomId_createdAt_idx"
  ON "ExamProctorLog" ("examRoomId", "createdAt" DESC);

-- Non-breaking canonical link on ExamAttempt (nullable)
ALTER TABLE "ExamAttempt"
  ADD COLUMN IF NOT EXISTS "examRoomId" uuid REFERENCES "ExamRoom" ("id") ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS "ExamAttempt_examRoomId_idx" ON "ExamAttempt" ("examRoomId");

-- Updated_at triggers
DROP TRIGGER IF EXISTS "ExamEvent_set_updated_at" ON "ExamEvent";
CREATE TRIGGER "ExamEvent_set_updated_at"
  BEFORE UPDATE ON "ExamEvent" FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS "ExamRoom_set_updated_at" ON "ExamRoom";
CREATE TRIGGER "ExamRoom_set_updated_at"
  BEFORE UPDATE ON "ExamRoom" FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS "ProctorParticipantState_set_updated_at" ON "ProctorParticipantState";
CREATE TRIGGER "ProctorParticipantState_set_updated_at"
  BEFORE UPDATE ON "ProctorParticipantState" FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Enable RLS across all new tables (server-side service_role only)
ALTER TABLE "ExamEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExamEventExam" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExamRoom" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExamRoomStudent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExamRoomProctor" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProctorParticipantState" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExamProctorLog" ENABLE ROW LEVEL SECURITY;
