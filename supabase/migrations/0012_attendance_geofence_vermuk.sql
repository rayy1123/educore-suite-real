-- ============================================================================
-- 0012_attendance_geofence_vermuk.sql
-- Adds school GPS geofence settings (SMKN 64 Jakarta default) and
-- attendance face verification + geolocation evidence columns.
-- ============================================================================

ALTER TABLE "SchoolSetting"
  ADD COLUMN IF NOT EXISTS "schoolLatitude" double precision NOT NULL DEFAULT -6.2868493,
  ADD COLUMN IF NOT EXISTS "schoolLongitude" double precision NOT NULL DEFAULT 106.8756049,
  ADD COLUMN IF NOT EXISTS "attendanceRadiusMeters" integer NOT NULL DEFAULT 150,
  ADD COLUMN IF NOT EXISTS "requireFaceVerification" boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "requireGeofence" boolean NOT NULL DEFAULT true;

ALTER TABLE "SchoolSetting"
  DROP CONSTRAINT IF EXISTS "SchoolSetting_attendanceRadiusMeters_check";

ALTER TABLE "SchoolSetting"
  ADD CONSTRAINT "SchoolSetting_attendanceRadiusMeters_check"
  CHECK ("attendanceRadiusMeters" BETWEEN 20 AND 5000);

ALTER TABLE "AttendanceRecord"
  ADD COLUMN IF NOT EXISTS "latitude" double precision,
  ADD COLUMN IF NOT EXISTS "longitude" double precision,
  ADD COLUMN IF NOT EXISTS "distanceMeters" double precision,
  ADD COLUMN IF NOT EXISTS "facePhotoUrl" text,
  ADD COLUMN IF NOT EXISTS "faceVerifiedAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "verificationMethod" text;
