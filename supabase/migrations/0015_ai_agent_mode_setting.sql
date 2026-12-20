-- Migration: 0015_ai_agent_mode_setting.sql
-- Adds developer-controlled toggle for exclusive EduCore AI Agent Mode in SchoolSetting.

ALTER TABLE "SchoolSetting"
  ADD COLUMN IF NOT EXISTS "aiAgentModeEnabled" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "aiAgentAllowedRoles" text[] NOT NULL DEFAULT ARRAY['GURU', 'WAKIL_KEPALA_SEKOLAH', 'ADMIN']::text[];
