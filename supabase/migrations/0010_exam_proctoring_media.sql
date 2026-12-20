-- ============================================================================
-- MIGRATION 0010: EDUCORE EXAM PROCTORING PHASE 3 (SCREEN SHARE METADATA)
-- Extends ProctorParticipantState with screen-share lifecycle metadata only
-- (never stores video frames or screenshots; preserves RLS default-deny).
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProctorScreenShareStatus') THEN
    CREATE TYPE "ProctorScreenShareStatus" AS ENUM (
      'NOT_SHARING',
      'SHARING',
      'DECLINED',
      'UNSUPPORTED',
      'STOPPED'
    );
  END IF;
END $$;

ALTER TABLE "ProctorParticipantState"
  ADD COLUMN IF NOT EXISTS "screenShareStatus" "ProctorScreenShareStatus" NOT NULL DEFAULT 'NOT_SHARING',
  ADD COLUMN IF NOT EXISTS "screenShareConsentAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "screenShareUpdatedAt" timestamptz;

CREATE INDEX IF NOT EXISTS "ProctorParticipantState_room_screenshare_idx"
  ON "ProctorParticipantState" ("examRoomId", "screenShareStatus");
