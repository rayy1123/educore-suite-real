import { invalidateActiveAnnouncementsCache } from "@/lib/cache/school-metadata-cache";
import { RoleCode, type ModuleCode } from "@/lib/enums";
import { supabaseAdmin } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import { recordAuditLog } from "@/modules/auth/audit.service";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import type {
  AnnouncementListQuery,
  CreateAnnouncementInput,
  DispatchNotificationInput,
  NotificationListQuery,
} from "@/lib/validators/notifications";

/**
 * Non-blocking optional webhook dispatch for notification events.
 */
export function triggerNotificationWebhook(payload: {
  module: ModuleCode;
  title: string;
  message: string;
  userIds: string[];
  actionUrl?: string | null;
}) {
  const webhookUrl = process.env.NOTIFICATION_WEBHOOK_URL;
  if (!webhookUrl) return;

  void fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      event: "NOTIFICATION_DISPATCHED",
      timestamp: new Date().toISOString(),
      ...payload,
    }),
  }).catch(() => {
    // Non-blocking: webhook failures must never fail primary operations
  });
}

export async function dispatchNotification(input: DispatchNotificationInput) {
  const uniqueUserIds = Array.from(new Set(input.userIds));
  if (uniqueUserIds.length === 0) return { count: 0 };

  const rows = uniqueUserIds.map((userId) => ({
    userId,
    module: input.module,
    title: input.title,
    message: input.message,
    actionUrl: input.actionUrl ?? null,
  }));

  const { data, error } = await supabaseAdmin
    .from("Notification")
    .insert(rows)
    .select("id");

  if (error) {
    throw error;
  }

  triggerNotificationWebhook({
    module: input.module,
    title: input.title,
    message: input.message,
    userIds: uniqueUserIds,
    actionUrl: input.actionUrl ?? null,
  });

  return { count: data?.length ?? rows.length };
}

export async function listMyNotifications(
  auth: AuthenticatedContext,
  query: NotificationListQuery,
) {
  const skip = (query.page - 1) * query.limit;

  let itemsQuery = supabaseAdmin
    .from("Notification")
    .select("*", { count: "exact" })
    .eq("userId", auth.userId);

  if (query.unreadOnly) {
    itemsQuery = itemsQuery.eq("isRead", false);
  }

  const [itemsRes, unreadRes] = await Promise.all([
    itemsQuery
      .order("createdAt", { ascending: false })
      .range(skip, skip + query.limit - 1),
    query.unreadOnly
      ? Promise.resolve(null)
      : supabaseAdmin
          .from("Notification")
          .select("id", { count: "exact", head: true })
          .eq("userId", auth.userId)
          .eq("isRead", false),
  ]);

  if (itemsRes.error) throw itemsRes.error;
  if (unreadRes?.error) throw unreadRes.error;

  const items = itemsRes.data ?? [];
  const total = itemsRes.count ?? 0;
  const unreadCount = query.unreadOnly ? total : (unreadRes?.count ?? 0);

  return {
    items,
    unreadCount,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

export async function markAsRead(
  auth: AuthenticatedContext,
  notificationId: string,
) {
  const { data: notification, error: findErr } = await supabaseAdmin
    .from("Notification")
    .select("id, userId, isRead")
    .eq("id", notificationId)
    .maybeSingle();

  if (findErr) {
    throw findErr;
  }
  if (!notification || notification.userId !== auth.userId) {
    throw new AppError("NOT_FOUND", "Notifikasi tidak ditemukan");
  }

  if (notification.isRead) {
    return notification;
  }

  const { data: updated, error: updateErr } = await supabaseAdmin
    .from("Notification")
    .update({ isRead: true })
    .eq("id", notificationId)
    .select("*")
    .single();

  if (updateErr || !updated) {
    throw updateErr ?? new Error("Failed to mark notification as read");
  }
  return updated;
}

export async function markAllAsRead(auth: AuthenticatedContext) {
  const { data, error } = await supabaseAdmin
    .from("Notification")
    .update({ isRead: true })
    .eq("userId", auth.userId)
    .eq("isRead", false)
    .select("id");

  if (error) {
    throw error;
  }

  return { updatedCount: data?.length ?? 0 };
}

export async function listAnnouncements(
  auth: AuthenticatedContext,
  query: AnnouncementListQuery,
) {
  const skip = (query.page - 1) * query.limit;
  const nowIso = new Date().toISOString();
  const isAdmin = auth.roleCode === "ADMIN";

  let q = supabaseAdmin
    .from("Announcement")
    .select(
      `
      *,
      createdByUser:User(id, username, roleCode)
    `,
      { count: "exact" },
    );

  if (!isAdmin) {
    q = q
      .contains("targetRoles", [auth.roleCode])
      .or(`expiresAt.is.null,expiresAt.gt.${nowIso}`);
  }

  const { data, count, error } = await q
    .order("isPinned", { ascending: false })
    .order("publishedAt", { ascending: false })
    .range(skip, skip + query.limit - 1);

  if (error) {
    throw error;
  }

  const total = count ?? 0;
  return {
    items: data ?? [],
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

export function getAllowedAnnouncementTargetRoles(roleCode: RoleCode): RoleCode[] {
  if (roleCode === "ADMIN" || roleCode === "WAKIL_KEPALA_SEKOLAH") {
    return ["SISWA", "GURU", "STAF_TU", "PEMBINA_ESKUL", "WAKIL_KEPALA_SEKOLAH", "ADMIN"];
  }
  if (roleCode === "STAF_TU") {
    return ["SISWA", "GURU", "PEMBINA_ESKUL", "STAF_TU"];
  }
  if (roleCode === "GURU" || roleCode === "PEMBINA_ESKUL") {
    return ["SISWA"];
  }
  return [];
}

export async function createAnnouncement(
  auth: AuthenticatedContext,
  input: CreateAnnouncementInput,
  ipAddress?: string | null,
) {
  const allowedTargets = getAllowedAnnouncementTargetRoles(auth.roleCode);
  if (allowedTargets.length === 0) {
    throw new AppError(
      "FORBIDDEN",
      "Peran Anda tidak diizinkan menerbitkan pengumuman.",
    );
  }
  const disallowedTargets = input.targetRoles.filter(
    (r) => !allowedTargets.includes(r),
  );
  if (disallowedTargets.length > 0) {
    throw new AppError(
      "FORBIDDEN",
      `Peran ${auth.roleCode} tidak diizinkan mengirim pengumuman ke atasan atau peran: ${disallowedTargets.join(", ")}`,
    );
  }

  const { data: announcement, error: createErr } = await supabaseAdmin
    .from("Announcement")
    .insert({
      title: input.title,
      body: input.body,
      targetRoles: input.targetRoles,
      isPinned: input.isPinned,
      expiresAt: input.expiresAt ? input.expiresAt.toISOString() : null,
      createdByUserId: auth.userId,
    })
    .select("*")
    .single();

  if (createErr || !announcement) {
    throw createErr ?? new Error("Failed to create announcement");
  }

  const { data: targetUsers, error: usersErr } = await supabaseAdmin
    .from("User")
    .select("id")
    .in("roleCode", input.targetRoles)
    .eq("isActive", true)
    .is("deletedAt", null);

  if (usersErr) {
    throw usersErr;
  }

  if (targetUsers && targetUsers.length > 0) {
    await dispatchNotification({
      userIds: targetUsers.map((u) => u.id),
      module: "NOTIFICATIONS",
      title: `Pengumuman: ${input.title}`,
      message:
        input.body.length > 160
          ? `${input.body.slice(0, 157)}...`
          : input.body,
      actionUrl: "/notifications",
    });
  }

  await recordAuditLog({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "NOTIFICATIONS",
    action: "CREATE",
    entityType: "Announcement",
    entityId: announcement.id,
    newValues: {
      title: announcement.title,
      targetRoles: announcement.targetRoles,
    },
    ipAddress,
  });

  invalidateActiveAnnouncementsCache();

  return announcement;
}
