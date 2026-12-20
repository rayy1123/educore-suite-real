-- ============================================================================
-- Migration 0017: Student Tasks & Submissions (Tugas Siswa)
-- Enables all teachers (plus WAKIL_KEPALA_SEKOLAH & ADMIN) to assign tasks
-- with deadlines and multi-format materials (PDF, Excel, Word, PPT, images,
-- and external links), and enables students to submit photos, PDFs, files,
-- and completed work links for teacher review & grading.
-- ============================================================================

CREATE TABLE IF NOT EXISTS "StudentTask" (
  "id"                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "schoolId"            text NOT NULL DEFAULT 'default',
  "title"               text NOT NULL,
  "description"         text,
  "classRoomId"         uuid NOT NULL REFERENCES "ClassRoom" ("id") ON DELETE CASCADE,
  "subjectId"           uuid REFERENCES "Subject" ("id") ON DELETE SET NULL,
  "teacherId"           uuid REFERENCES "TeacherStaff" ("id") ON DELETE SET NULL,
  "createdByUserId"     uuid NOT NULL REFERENCES "User" ("id") ON DELETE RESTRICT,
  "dueAt"               timestamptz NOT NULL,
  "allowLateSubmission" boolean NOT NULL DEFAULT true,
  "status"              text NOT NULL DEFAULT 'OPEN' CHECK ("status" IN ('OPEN', 'CLOSED')),
  "materials"           jsonb NOT NULL DEFAULT '[]'::jsonb,
  "createdAt"           timestamptz NOT NULL DEFAULT now(),
  "updatedAt"           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "StudentTask_class_due_idx"
  ON "StudentTask" ("classRoomId", "dueAt" DESC);

CREATE INDEX IF NOT EXISTS "StudentTask_creator_idx"
  ON "StudentTask" ("createdByUserId", "createdAt" DESC);

DROP TRIGGER IF EXISTS "StudentTask_set_updated_at" ON "StudentTask";
CREATE TRIGGER "StudentTask_set_updated_at"
  BEFORE UPDATE ON "StudentTask"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE "StudentTask" ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS "StudentTaskSubmission" (
  "id"              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "taskId"          uuid NOT NULL REFERENCES "StudentTask" ("id") ON DELETE CASCADE,
  "studentId"       uuid NOT NULL REFERENCES "Student" ("id") ON DELETE CASCADE,
  "notes"           text,
  "attachments"     jsonb NOT NULL DEFAULT '[]'::jsonb,
  "submittedAt"     timestamptz NOT NULL DEFAULT now(),
  "isLate"          boolean NOT NULL DEFAULT false,
  "status"          text NOT NULL DEFAULT 'SUBMITTED' CHECK ("status" IN ('SUBMITTED', 'LATE', 'GRADED')),
  "score"           numeric(5, 2) CHECK ("score" IS NULL OR ("score" >= 0 AND "score" <= 100)),
  "teacherFeedback" text,
  "gradedByUserId"  uuid REFERENCES "User" ("id") ON DELETE SET NULL,
  "gradedAt"        timestamptz,
  "createdAt"       timestamptz NOT NULL DEFAULT now(),
  "updatedAt"       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "StudentTaskSubmission_task_student_key" UNIQUE ("taskId", "studentId")
);

CREATE INDEX IF NOT EXISTS "StudentTaskSubmission_task_idx"
  ON "StudentTaskSubmission" ("taskId", "submittedAt" DESC);

CREATE INDEX IF NOT EXISTS "StudentTaskSubmission_student_idx"
  ON "StudentTaskSubmission" ("studentId", "submittedAt" DESC);

DROP TRIGGER IF EXISTS "StudentTaskSubmission_set_updated_at" ON "StudentTaskSubmission";
CREATE TRIGGER "StudentTaskSubmission_set_updated_at"
  BEFORE UPDATE ON "StudentTaskSubmission"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE "StudentTaskSubmission" ENABLE ROW LEVEL SECURITY;
