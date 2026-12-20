"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ModuleCode, RoleCode } from "@/lib/enums";
import {
  Bell,
  CheckCheck,
  Loader2,
  Megaphone,
  Pin,
  Plus,
  X,
} from "lucide-react";
import { AppShell, useWorkspaceSession } from "@/components/layout/AppShell";
import { PageHeroHeader } from "@/components/layout/PageHeroHeader";
import {
  CardSkeleton,
  EmptyState,
  ErrorBanner,
  toast,
} from "@/components/ui/states";
import { cn } from "@/lib/utils";

interface NotificationItem {
  id: string;
  module: ModuleCode;
  title: string;
  message: string;
  actionUrl: string | null;
  isRead: boolean;
  createdAt: string;
}

interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  targetRoles: RoleCode[];
  isPinned: boolean;
  publishedAt: string;
  expiresAt: string | null;
  createdByUser: {
    username: string;
    roleCode: RoleCode;
  };
}

const ALL_ROLES: Array<{ code: RoleCode; label: string }> = [
  { code: "SISWA", label: "Siswa" },
  { code: "GURU", label: "Guru" },
  { code: "STAF_TU", label: "Staf TU" },
  { code: "PEMBINA_ESKUL", label: "Pembina Eskul" },
  { code: "WAKIL_KEPALA_SEKOLAH", label: "Wakil Kepala Sekolah" },
  { code: "ADMIN", label: "Kepala Sekolah / Admin" },
];

function getAllowedTargetRolesForSender(roleCode?: RoleCode): RoleCode[] {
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

export default function NotificationsPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<"INBOX" | "ANNOUNCEMENTS">(
    "INBOX",
  );
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);

  const [annTitle, setAnnTitle] = useState("");
  const [annBody, setAnnBody] = useState("");
  const [annRoles, setAnnRoles] = useState<RoleCode[]>(["SISWA"]);
  const [annPinned, setAnnPinned] = useState(false);

  const { data: meData } = useWorkspaceSession();

  const roleCode = meData?.data?.user?.roleCode;
  const allowedTargetRoles = getAllowedTargetRolesForSender(roleCode);
  const canCreateAnnouncement = allowedTargetRoles.length > 0;

  const {
    data: notifData,
    isLoading: loadingNotifs,
    error: notifError,
    refetch: refetchNotifs,
  } = useQuery<{
    success: boolean;
    data: { items: NotificationItem[]; unreadCount: number };
  }>({
    queryKey: ["notifications-list", unreadOnly],
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/notifications?limit=50${unreadOnly ? "&unreadOnly=true" : ""}`,
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal memuat notifikasi");
      }
      return json;
    },
  });

  const {
    data: annData,
    isLoading: loadingAnns,
    error: annError,
    refetch: refetchAnns,
  } = useQuery<{
    success: boolean;
    data: AnnouncementItem[];
  }>({
    queryKey: ["notifications-announcements"],
    queryFn: async () => {
      const res = await fetch("/api/v1/notifications/announcements?limit=50");
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal memuat pengumuman");
      }
      return json;
    },
  });

  const markReadMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/v1/notifications/${id}/read`, {
        method: "PATCH",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal menandai dibaca");
      }
      return json;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications-list"] });
      queryClient.invalidateQueries({ queryKey: ["topbar-notifications"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const markAllMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/v1/notifications/read-all", {
        method: "PATCH",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal menandai semua dibaca");
      }
      return json;
    },
    onSuccess: () => {
      toast.success("Semua notifikasi ditandai sudah dibaca");
      queryClient.invalidateQueries({ queryKey: ["notifications-list"] });
      queryClient.invalidateQueries({ queryKey: ["topbar-notifications"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const createAnnouncementMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/v1/notifications/announcements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: annTitle,
          body: annBody,
          targetRoles: annRoles,
          isPinned: annPinned,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal menerbitkan pengumuman");
      }
      return json;
    },
    onSuccess: () => {
      toast.success("Pengumuman berhasil diterbitkan");
      setShowCreateModal(false);
      setAnnTitle("");
      setAnnBody("");
      setAnnPinned(false);
      queryClient.invalidateQueries({
        queryKey: ["notifications-announcements"],
      });
      queryClient.invalidateQueries({ queryKey: ["notifications-list"] });
      queryClient.invalidateQueries({ queryKey: ["topbar-notifications"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const notifications = notifData?.data?.items ?? [];
  const unreadCount = notifData?.data?.unreadCount ?? 0;
  const announcements = annData?.data ?? [];

  function toggleRole(r: RoleCode) {
    setAnnRoles((prev) =>
      prev.includes(r) ? prev.filter((item) => item !== r) : [...prev, r],
    );
  }

  return (
    <AppShell
      breadcrumbs={[
        { label: "Dashboard", href: "/" },
        { label: "Pusat Notifikasi" },
      ]}
    >
      <div className="mx-auto max-w-[96rem] space-y-6">
        <PageHeroHeader
          icon={Bell}
          eyebrow="Komunikasi & Informasi"
          title="Pusat Notifikasi & Pengumuman"
          description="Pantau aktivitas sistem, peringatan E-Poin, dan pengumuman resmi sekolah."
          accentTone="amber"
          actions={
            <>
              {activeTab === "INBOX" && unreadCount > 0 && (
                <button
                  type="button"
                  disabled={markAllMutation.isPending}
                  onClick={() => markAllMutation.mutate()}
                  className="btn-secondary text-xs"
                >
                  <CheckCheck className="h-4 w-4 text-[var(--accent)]" />
                  Tandai Semua Dibaca ({unreadCount})
                </button>
              )}
              {canCreateAnnouncement && (
                <button
                  type="button"
                  data-tour="notifications-create-btn"
                  onClick={() => setShowCreateModal(true)}
                  className="btn-primary"
                >
                  <Plus className="h-4 w-4" />
                  Buat Pengumuman
                </button>
              )}
            </>
          }
        />

        {/* Tabs */}
        <div
          data-tour="notifications-tabs"
          className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-default)] pb-3"
        >
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("INBOX")}
              className={cn(
                "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors",
                activeTab === "INBOX"
                  ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]",
              )}
            >
              <Bell className="h-4 w-4" />
              Notifikasi Saya
              {unreadCount > 0 && (
                <span className="rounded-full bg-white/20 px-1.5 py-0.5 font-mono text-[10px] font-bold">
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("ANNOUNCEMENTS")}
              className={cn(
                "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors",
                activeTab === "ANNOUNCEMENTS"
                  ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]",
              )}
            >
              <Megaphone className="h-4 w-4" />
              Pengumuman Sekolah
            </button>
          </div>

          {activeTab === "INBOX" && (
            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={unreadOnly}
                onChange={(e) => setUnreadOnly(e.target.checked)}
              />
              Hanya belum dibaca
            </label>
          )}
        </div>

        {activeTab === "INBOX" ? (
          <>
            {notifError && (
              <ErrorBanner
                message={(notifError as Error).message}
                onRetry={() => refetchNotifs()}
              />
            )}
            {loadingNotifs ? (
              <div className="space-y-3">
                <CardSkeleton />
                <CardSkeleton />
              </div>
            ) : notifications.length === 0 ? (
              <EmptyState
                icon={<Bell className="h-6 w-6" />}
                title="Tidak ada notifikasi"
                description="Semua notifikasi Anda telah terbaca atau belum ada aktivitas baru."
              />
            ) : (
              <div className="divide-y divide-[var(--border-default)] overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    className={cn(
                      "flex flex-col gap-2 p-4 transition-colors sm:flex-row sm:items-center sm:justify-between",
                      !n.isRead && "bg-[var(--accent)]/5",
                    )}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        {!n.isRead && (
                          <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />
                        )}
                        <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
                          {n.module}
                        </span>
                        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                          {n.title}
                        </h3>
                      </div>
                      <p className="text-sm text-[var(--text-secondary)]">
                        {n.message}
                      </p>
                      <p className="font-mono text-[11px] text-[var(--text-secondary)]">
                        {new Date(n.createdAt).toLocaleString("id-ID")}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {n.actionUrl && (
                        <Link
                          href={n.actionUrl}
                          className="rounded-lg border border-[var(--border-default)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                        >
                          Buka
                        </Link>
                      )}
                      {!n.isRead && (
                        <button
                          type="button"
                          onClick={() => markReadMutation.mutate(n.id)}
                          className="rounded-lg bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)]"
                        >
                          Tandai Dibaca
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            {annError && (
              <ErrorBanner
                message={(annError as Error).message}
                onRetry={() => refetchAnns()}
              />
            )}
            {loadingAnns ? (
              <div className="space-y-3">
                <CardSkeleton />
                <CardSkeleton />
              </div>
            ) : announcements.length === 0 ? (
              <EmptyState
                icon={<Megaphone className="h-6 w-6" />}
                title="Belum ada pengumuman"
                description="Pengumuman sekolah yang ditujukan untuk role Anda akan tampil di sini."
              />
            ) : (
              <div className="grid gap-4">
                {announcements.map((ann) => (
                  <div
                    key={ann.id}
                    className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {ann.isPinned && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                            <Pin className="h-3 w-3" />
                            Disematkan
                          </span>
                        )}
                        <h3 className="text-base font-bold text-[var(--text-primary)]">
                          {ann.title}
                        </h3>
                      </div>
                      <span className="font-mono text-xs text-[var(--text-secondary)]">
                        {new Date(ann.publishedAt).toLocaleString("id-ID")}
                      </span>
                    </div>
                    <p className="mt-2 text-sm whitespace-pre-line text-[var(--text-secondary)]">
                      {ann.body}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      {ann.targetRoles.map((r) => (
                        <span
                          key={r}
                          className="rounded bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
                        >
                          {r}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Create Announcement Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-[var(--text-primary)]">
                Terbitkan Pengumuman
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createAnnouncementMutation.mutate();
              }}
              className="space-y-4"
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Judul Pengumuman
                </label>
                <input
                  required
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Isi Pengumuman
                </label>
                <textarea
                  required
                  rows={4}
                  value={annBody}
                  onChange={(e) => setAnnBody(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  Target Role
                </label>
                {(roleCode === "GURU" || roleCode === "PEMBINA_ESKUL") && (
                  <p className="mb-2 text-[11px] text-[var(--text-secondary)]">
                    Guru / Pembina hanya diperbolehkan mengirim pengumuman untuk Siswa (tidak dapat ditujukan ke atasan atau sesama staf).
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {ALL_ROLES.filter((r) =>
                    allowedTargetRoles.includes(r.code),
                  ).map((r) => (
                    <button
                      key={r.code}
                      type="button"
                      onClick={() => toggleRole(r.code)}
                      className={cn(
                        "rounded-lg border px-2.5 py-1 text-xs font-medium",
                        annRoles.includes(r.code)
                          ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]"
                          : "border-[var(--border-default)] text-[var(--text-secondary)]",
                      )}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={annPinned}
                  onChange={(e) => setAnnPinned(e.target.checked)}
                />
                Sematkan pengumuman di bagian atas
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm text-[var(--text-secondary)]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    createAnnouncementMutation.isPending ||
                    annRoles.length === 0
                  }
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-foreground)] disabled:opacity-50"
                >
                  {createAnnouncementMutation.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Terbitkan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
