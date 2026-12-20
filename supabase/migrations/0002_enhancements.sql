-- ============================================================================
-- EduCore Suite — SMKN 64 Jakarta Enhancements (PointAppeal & QrAttendanceToken)
-- ============================================================================

CREATE TYPE "AppealStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- ============================================================================
-- 1. PointAppeal
-- ============================================================================

CREATE TABLE "PointAppeal" (
  "id"               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "pointRecordId"    uuid NOT NULL REFERENCES "PointRecord" ("id") ON DELETE CASCADE,
  "studentId"        uuid NOT NULL REFERENCES "Student" ("id") ON DELETE CASCADE,
  "reason"           text NOT NULL,
  "evidenceUrl"      text,
  "status"           "AppealStatus" NOT NULL DEFAULT 'PENDING',
  "reviewedByUserId" uuid REFERENCES "User" ("id") ON DELETE SET NULL,
  "reviewNotes"      text,
  "reviewedAt"       timestamptz,
  "createdAt"        timestamptz NOT NULL DEFAULT now(),
  "updatedAt"        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "PointAppeal_studentId_status_idx" ON "PointAppeal" ("studentId", "status");
CREATE INDEX "PointAppeal_pointRecordId_idx" ON "PointAppeal" ("pointRecordId");

CREATE TRIGGER "PointAppeal_set_updated_at"
  BEFORE UPDATE ON "PointAppeal"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE "PointAppeal" ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 2. QrAttendanceToken
-- ============================================================================

CREATE TABLE "QrAttendanceToken" (
  "id"                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "token"                text NOT NULL UNIQUE,
  "classRoomId"          uuid NOT NULL REFERENCES "ClassRoom" ("id") ON DELETE CASCADE,
  "semesterId"           uuid NOT NULL REFERENCES "Semester" ("id") ON DELETE CASCADE,
  "scope"                "AttendanceScope" NOT NULL DEFAULT 'DAILY',
  "teachingAssignmentId" uuid REFERENCES "TeachingAssignment" ("id") ON DELETE SET NULL,
  "createdByUserId"      uuid NOT NULL REFERENCES "User" ("id") ON DELETE CASCADE,
  "expiresAt"            timestamptz NOT NULL,
  "isActive"             boolean NOT NULL DEFAULT true,
  "createdAt"            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "QrAttendanceToken_classRoomId_isActive_expiresAt_idx"
  ON "QrAttendanceToken" ("classRoomId", "isActive", "expiresAt");

ALTER TABLE "QrAttendanceToken" ENABLE ROW LEVEL SECURITY;
