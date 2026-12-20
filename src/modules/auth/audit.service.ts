import type { ModuleCode, RoleCode } from "@/lib/enums";
import { supabaseAdmin } from "@/lib/db";

export interface RecordAuditLogInput {
  actorUserId?: string | null;
  actorRole: RoleCode;
  module: ModuleCode;
  action: string;
  entityType: string;
  entityId: string;
  oldValues?: unknown;
  newValues?: unknown;
  ipAddress?: string | null;
}

/**
 * Write an immutable AuditLog entry.
 */
export async function recordAuditLog(input: RecordAuditLogInput) {
  const { data, error } = await supabaseAdmin
    .from("AuditLog")
    .insert({
      actorUserId: input.actorUserId ?? null,
      actorRole: input.actorRole,
      module: input.module,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      oldValues: input.oldValues ?? null,
      newValues: input.newValues ?? null,
      ipAddress: input.ipAddress ?? null,
    })
    .select()
    .single();

  if (error) {
    throw error;
  }

  return data;
}
