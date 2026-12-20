-- Migration: 0016_ai_session_user_hide.sql
-- Allows users to swipe/hide AI chat history from their personal /ai screen
-- (with Undo restore) while preserving full rows in PostgreSQL for server_ops periodic audit.

ALTER TABLE "AiSession"
  ADD COLUMN IF NOT EXISTS "hiddenFromUser" boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "AiSession_userId_hidden_updatedAt_idx"
  ON "AiSession" ("userId", "hiddenFromUser", "updatedAt" DESC);
