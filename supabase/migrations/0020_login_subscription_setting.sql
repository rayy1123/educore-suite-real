-- 0020_login_subscription_setting.sql
-- Stores configurable public subscription tiers and WhatsApp sales contact for /login.

ALTER TABLE "SchoolSetting"
  ADD COLUMN IF NOT EXISTS "subscriptionConfig" jsonb;
