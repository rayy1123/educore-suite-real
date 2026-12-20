-- ============================================================================
-- EduCore AI Foundation Schema (Phase 1)
-- ============================================================================

CREATE TYPE "AiSessionStatus" AS ENUM (
  'ACTIVE',
  'WAITING_APPROVAL',
  'COMPLETED',
  'FAILED',
  'CANCELLED'
);

CREATE TYPE "AiMessageRole" AS ENUM (
  'USER',
  'ASSISTANT',
  'TOOL',
  'SYSTEM'
);

CREATE TYPE "AiTaskStatus" AS ENUM (
  'PENDING',
  'RUNNING',
  'WAITING_APPROVAL',
  'COMPLETED',
  'PARTIAL',
  'FAILED',
  'CANCELLED'
);

CREATE TYPE "AiApprovalStatus" AS ENUM (
  'PENDING',
  'APPROVED',
  'REJECTED',
  'EXECUTED',
  'EXPIRED',
  'FAILED'
);

-- ============================================================================
-- 1. AiSession
-- ============================================================================

CREATE TABLE "AiSession" (
  "id"           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "userId"       uuid NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "schoolId"     text NOT NULL DEFAULT 'default' REFERENCES "SchoolSetting"("id") ON DELETE RESTRICT,
  "title"        text NOT NULL DEFAULT 'Sesi EduCore AI',
  "status"       "AiSessionStatus" NOT NULL DEFAULT 'ACTIVE',
  "providerMode" text NOT NULL DEFAULT 'deterministic-fallback',
  "createdAt"    timestamptz NOT NULL DEFAULT now(),
  "updatedAt"    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "AiSession_userId_createdAt_idx"
  ON "AiSession" ("userId", "createdAt" DESC);
CREATE INDEX "AiSession_schoolId_status_updatedAt_idx"
  ON "AiSession" ("schoolId", "status", "updatedAt" DESC);

CREATE TRIGGER "AiSession_set_updated_at"
  BEFORE UPDATE ON "AiSession"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================================
-- 2. AiMessage
-- ============================================================================

CREATE TABLE "AiMessage" (
  "id"        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "sessionId" uuid NOT NULL REFERENCES "AiSession"("id") ON DELETE CASCADE,
  "role"      "AiMessageRole" NOT NULL,
  "content"   text NOT NULL,
  "metadata"  jsonb NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "AiMessage_sessionId_createdAt_idx"
  ON "AiMessage" ("sessionId", "createdAt");

-- ============================================================================
-- 3. AiTask
-- ============================================================================

CREATE TABLE "AiTask" (
  "id"           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "sessionId"    uuid NOT NULL REFERENCES "AiSession"("id") ON DELETE CASCADE,
  "stepOrder"    integer NOT NULL CHECK ("stepOrder" >= 1),
  "taskType"     text NOT NULL,
  "description"  text NOT NULL,
  "status"       "AiTaskStatus" NOT NULL DEFAULT 'PENDING',
  "result"       jsonb,
  "errorMessage" text,
  "createdAt"    timestamptz NOT NULL DEFAULT now(),
  "completedAt"  timestamptz
);

CREATE INDEX "AiTask_sessionId_stepOrder_idx"
  ON "AiTask" ("sessionId", "stepOrder");
CREATE INDEX "AiTask_status_createdAt_idx"
  ON "AiTask" ("status", "createdAt");

-- ============================================================================
-- 4. AiToolLog
-- ============================================================================

CREATE TABLE "AiToolLog" (
  "id"                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "sessionId"           uuid NOT NULL REFERENCES "AiSession"("id") ON DELETE CASCADE,
  "taskId"              uuid REFERENCES "AiTask"("id") ON DELETE SET NULL,
  "toolName"            text NOT NULL,
  "inputParameters"     jsonb NOT NULL DEFAULT '{}'::jsonb,
  "outputSummary"       jsonb,
  "status"              text NOT NULL,
  "executionDurationMs" integer NOT NULL DEFAULT 0 CHECK ("executionDurationMs" >= 0),
  "createdAt"           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "AiToolLog_sessionId_createdAt_idx"
  ON "AiToolLog" ("sessionId", "createdAt");
CREATE INDEX "AiToolLog_taskId_idx"
  ON "AiToolLog" ("taskId");
CREATE INDEX "AiToolLog_toolName_createdAt_idx"
  ON "AiToolLog" ("toolName", "createdAt");

-- ============================================================================
-- 5. AiApproval
-- ============================================================================

CREATE TABLE "AiApproval" (
  "id"              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "schoolId"        text NOT NULL DEFAULT 'default' REFERENCES "SchoolSetting"("id") ON DELETE RESTRICT,
  "sessionId"       uuid NOT NULL REFERENCES "AiSession"("id") ON DELETE CASCADE,
  "taskId"          uuid REFERENCES "AiTask"("id") ON DELETE SET NULL,
  "requestedBy"     uuid NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT,
  "approvedBy"      uuid REFERENCES "User"("id") ON DELETE RESTRICT,
  "actionType"      text NOT NULL,
  "actionTitle"     text NOT NULL,
  "explanation"     text NOT NULL,
  "actionPayload"   jsonb NOT NULL,
  "payloadHash"     text NOT NULL,
  "status"          "AiApprovalStatus" NOT NULL DEFAULT 'PENDING',
  "rejectionReason" text,
  "createdAt"       timestamptz NOT NULL DEFAULT now(),
  "approvedAt"      timestamptz,
  "executedAt"      timestamptz,
  "expiresAt"       timestamptz NOT NULL
);

CREATE INDEX "AiApproval_schoolId_status_createdAt_idx"
  ON "AiApproval" ("schoolId", "status", "createdAt" DESC);
CREATE INDEX "AiApproval_sessionId_status_idx"
  ON "AiApproval" ("sessionId", "status");
CREATE INDEX "AiApproval_requestedBy_createdAt_idx"
  ON "AiApproval" ("requestedBy", "createdAt" DESC);

-- ============================================================================
-- 6. AiAuditLog (Immutable Append-Only)
-- ============================================================================

CREATE TABLE "AiAuditLog" (
  "id"           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "schoolId"     text NOT NULL DEFAULT 'default' REFERENCES "SchoolSetting"("id") ON DELETE RESTRICT,
  "userId"       uuid REFERENCES "User"("id") ON DELETE SET NULL,
  "sessionId"    uuid REFERENCES "AiSession"("id") ON DELETE SET NULL,
  "actionType"   text NOT NULL,
  "resourceType" text NOT NULL,
  "resourceId"   text NOT NULL,
  "result"       text NOT NULL,
  "metadata"     jsonb NOT NULL DEFAULT '{}'::jsonb,
  "createdAt"    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "AiAuditLog_schoolId_createdAt_idx"
  ON "AiAuditLog" ("schoolId", "createdAt" DESC);
CREATE INDEX "AiAuditLog_userId_createdAt_idx"
  ON "AiAuditLog" ("userId", "createdAt" DESC);
CREATE INDEX "AiAuditLog_sessionId_createdAt_idx"
  ON "AiAuditLog" ("sessionId", "createdAt");
CREATE INDEX "AiAuditLog_actionType_createdAt_idx"
  ON "AiAuditLog" ("actionType", "createdAt");

CREATE OR REPLACE FUNCTION prevent_ai_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'AiAuditLog is append-only and cannot be updated or deleted';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "AiAuditLog_immutable"
  BEFORE UPDATE OR DELETE ON "AiAuditLog"
  FOR EACH ROW EXECUTE FUNCTION prevent_ai_audit_log_mutation();

-- ============================================================================
-- 7. Row Level Security
-- ============================================================================

ALTER TABLE "AiSession" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AiMessage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AiTask" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AiToolLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AiApproval" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AiAuditLog" ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 8. RBAC Permissions for EDUCORE_AI
-- ============================================================================

INSERT INTO "Permission" ("module", "action")
VALUES
  ('EDUCORE_AI', 'READ'),
  ('EDUCORE_AI', 'CREATE'),
  ('EDUCORE_AI', 'UPDATE'),
  ('EDUCORE_AI', 'DELETE'),
  ('EDUCORE_AI', 'APPROVE'),
  ('EDUCORE_AI', 'EXPORT')
ON CONFLICT ("module", "action") DO NOTHING;

INSERT INTO "RolePermission" ("roleCode", "permissionId")
SELECT v."roleCode"::"RoleCode", p."id"
FROM (
  VALUES
    ('ADMIN', 'READ'),
    ('ADMIN', 'CREATE'),
    ('ADMIN', 'APPROVE'),
    ('ADMIN', 'EXPORT'),
    ('WAKIL_KEPALA_SEKOLAH', 'READ'),
    ('WAKIL_KEPALA_SEKOLAH', 'CREATE'),
    ('WAKIL_KEPALA_SEKOLAH', 'APPROVE'),
    ('WAKIL_KEPALA_SEKOLAH', 'EXPORT'),
    ('STAF_TU', 'READ'),
    ('STAF_TU', 'CREATE'),
    ('GURU', 'READ'),
    ('GURU', 'CREATE'),
    ('PEMBINA_ESKUL', 'READ'),
    ('PEMBINA_ESKUL', 'CREATE')
) AS v("roleCode", "action")
JOIN "Permission" p
  ON p."module" = 'EDUCORE_AI' AND p."action" = v."action"
ON CONFLICT ("roleCode", "permissionId") DO NOTHING;
