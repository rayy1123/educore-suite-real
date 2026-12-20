-- ============================================================================
-- MIGRATION 0009: EDUCORE EXAM PROCTORING PHASE 2 (MONITORING & TELEMETRY)
-- Extends existing ProctorParticipantState and indexes for grid monitoring
-- without duplicating ExamAttempt or weakening RLS default-deny.
-- ============================================================================

ALTER TABLE "ProctorParticipantState"
  ADD COLUMN IF NOT EXISTS "lastActivityAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "flaggedByTeacherId" uuid REFERENCES "TeacherStaff" ("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "flaggedAt" timestamptz;

CREATE INDEX IF NOT EXISTS "ProctorParticipantState_room_heartbeat_idx"
  ON "ProctorParticipantState" ("examRoomId", "lastHeartbeatAt");

CREATE INDEX IF NOT EXISTS "ProctorParticipantState_event_room_idx"
  ON "ProctorParticipantState" ("examEventId", "examRoomId");

CREATE INDEX IF NOT EXISTS "ExamProctorLog_room_student_createdAt_idx"
  ON "ExamProctorLog" ("examRoomId", "studentId", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS "ExamAttempt_examRoomId_studentId_status_idx"
  ON "ExamAttempt" ("examRoomId", "studentId", "status");
