-- ============================================================================
-- 0013_student_face_enrollment.sql
-- Stores 3-pose facial verification training (FRONT, LEFT, RIGHT) per student
-- and stores requested challenge pose + match score on AttendanceRecord.
-- ============================================================================

CREATE TABLE IF NOT EXISTS "StudentFaceProfile" (
  "id"             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "studentId"      uuid NOT NULL UNIQUE REFERENCES "Student" ("id") ON DELETE CASCADE,
  "frontPhotoUrl"  text NOT NULL,
  "leftPhotoUrl"   text NOT NULL,
  "rightPhotoUrl"  text NOT NULL,
  "frontDescriptor" jsonb,
  "leftDescriptor"  jsonb,
  "rightDescriptor" jsonb,
  "enrolledAt"     timestamptz NOT NULL DEFAULT now(),
  "createdAt"      timestamptz NOT NULL DEFAULT now(),
  "updatedAt"      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "StudentFaceProfile_student_idx"
  ON "StudentFaceProfile" ("studentId");

DROP TRIGGER IF EXISTS "StudentFaceProfile_set_updated_at" ON "StudentFaceProfile";
CREATE TRIGGER "StudentFaceProfile_set_updated_at"
  BEFORE UPDATE ON "StudentFaceProfile"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE "StudentFaceProfile" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "AttendanceRecord"
  ADD COLUMN IF NOT EXISTS "facePoseRequested" text,
  ADD COLUMN IF NOT EXISTS "faceSimilarityScore" double precision;
