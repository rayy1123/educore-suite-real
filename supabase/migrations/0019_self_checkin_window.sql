-- 0019_self_checkin_window.sql
-- Configure daily student self-checkin time window (default 06:30 - 07:30 WIB, 1 jam)
-- so daily independent Vermuk + GPS check-in opens at 06:30 WIB and closes 1 hour later.

ALTER TABLE "SchoolSetting"
  ADD COLUMN IF NOT EXISTS "selfCheckinOpenTime" TEXT NOT NULL DEFAULT '06:30',
  ADD COLUMN IF NOT EXISTS "selfCheckinCloseTime" TEXT NOT NULL DEFAULT '07:30',
  ADD COLUMN IF NOT EXISTS "enforceSelfCheckinWindow" BOOLEAN NOT NULL DEFAULT TRUE;

UPDATE "SchoolSetting"
SET
  "selfCheckinOpenTime" = COALESCE(NULLIF(TRIM("selfCheckinOpenTime"), ''), '06:30'),
  "selfCheckinCloseTime" = COALESCE(NULLIF(TRIM("selfCheckinCloseTime"), ''), '07:30'),
  "enforceSelfCheckinWindow" = COALESCE("enforceSelfCheckinWindow", TRUE)
WHERE id = 'default';
