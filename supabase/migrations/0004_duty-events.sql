CREATE TYPE "DutyEventStatus" AS ENUM ('SCHEDULED', 'ACTIVE', 'COMPLETED', 'CANCELLED');
CREATE TABLE "DutyEvent" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "title" text NOT NULL,
  "area" text NOT NULL,
  "startsAt" timestamptz NOT NULL,
  "endsAt" timestamptz NOT NULL,
  "status" "DutyEventStatus" NOT NULL DEFAULT 'SCHEDULED',
  "notes" text,
  "createdByUserId" uuid NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CHECK ("endsAt" > "startsAt")
);
CREATE TABLE "DutyEventAssignment" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "dutyEventId" uuid NOT NULL REFERENCES "DutyEvent"("id") ON DELETE CASCADE,
  "teacherId" uuid NOT NULL REFERENCES "TeacherStaff"("id") ON DELETE RESTRICT,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("dutyEventId", "teacherId")
);
CREATE INDEX ON "DutyEvent" ("status", "startsAt", "endsAt");
CREATE INDEX ON "DutyEventAssignment" ("teacherId");
CREATE TRIGGER "DutyEvent_set_updated_at" BEFORE UPDATE ON "DutyEvent"
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE "DutyEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DutyEventAssignment" ENABLE ROW LEVEL SECURITY;

-- Keep audit actorRole unchanged; revoke old sessions when removing permanent duty access.
UPDATE "Session" SET "revokedAt" = now()
WHERE "revokedAt" IS NULL AND "userId" IN (
  SELECT "id" FROM "User" WHERE "roleCode"::text = 'GURU_PIKET'
);
UPDATE "User" SET "roleCode" = 'GURU' WHERE "roleCode"::text = 'GURU_PIKET';

-- Explicit scope for the new role. No account/permission administration rights.
INSERT INTO "RolePermission" ("roleCode", "permissionId")
SELECT 'WAKIL_KEPALA_SEKOLAH', "id" FROM "Permission"
WHERE ("module"::text, "action") IN (
  ('DASHBOARD','READ'), ('STUDENTS','READ'), ('TEACHERS','READ'),
  ('EPOIN','READ'), ('EPOIN','CREATE'), ('EPOIN','APPROVE'),
  ('ATTENDANCE','READ'), ('ATTENDANCE','CREATE'), ('ATTENDANCE','UPDATE'),
  ('EJOURNAL','READ'), ('EJOURNAL','APPROVE'), ('ERAPOR','READ'),
  ('ESURAT','READ'), ('ESURAT','CREATE'), ('NOTIFICATIONS','READ'),
  ('REPORTS','READ'), ('REPORTS','EXPORT'), ('SETTINGS','READ')
) ON CONFLICT DO NOTHING;
