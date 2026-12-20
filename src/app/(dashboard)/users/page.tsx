"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  formatRoleLabel,
  type ModuleCode,
  type RoleCode,
} from "@/lib/enums";
import {
  KeyRound,
  Loader2,
  Plus,
  Save,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { AppShell, useWorkspaceSession } from "@/components/layout/AppShell";
import { PageHeroHeader } from "@/components/layout/PageHeroHeader";
import {
  DataTable,
  type DataTableColumn,
} from "@/components/data-table/DataTable";
import { ErrorBanner, TableSkeleton, toast } from "@/components/ui/states";
import { BulkUserImportDropzone } from "@/components/users/BulkUserImportDropzone";
import { cn } from "@/lib/utils";

interface UserItem {
  id: string;
  username: string;
  email: string | null;
  roleCode: RoleCode;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  student: { id: string; nis: string; fullName: string } | null;
  teacherStaff: { id: string; nip: string | null; fullName: string } | null;
}

interface MatrixResponse {
  roles: RoleCode[];
  modules: ModuleCode[];
  actions: string[];
  matrix: Record<string, Record<string, string[]>>;
}

const ALL_ROLES: RoleCode[] = [
  "SISWA",
  "GURU",
  "STAF_TU",
  "WAKIL_KEPALA_SEKOLAH",
  "PEMBINA_ESKUL",
  "ADMIN",
];

export default function UsersRolesPage() {
  const queryClient = useQueryClient();
  const { data: sessionData, isLoading: loadingSession } = useWorkspaceSession();
  const roleCode = sessionData?.data?.roleCode ?? sessionData?.data?.user?.roleCode;
  const canManageUsers = roleCode === "ADMIN";

  const [activeTab, setActiveTab] = useState<"USERS" | "MATRIX">("USERS");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editUser, setEditUser] = useState<UserItem | null>(null);
  const [resetPwdUser, setResetPwdUser] = useState<UserItem | null>(null);

  // Create form
  const [newUsername, setNewUsername] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<RoleCode>("GURU");

  // Edit form
  const [editEmail, setEditEmail] = useState("");
  const [editRole, setEditRole] = useState<RoleCode>("GURU");
  const [editActive, setEditActive] = useState(true);

  // Modal: reset pwd
  const [resetPasswordVal, setResetPasswordVal] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (resetPwdUser) setResetPwdUser(null);
      else if (editUser) setEditUser(null);
      else if (showCreateModal) setShowCreateModal(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [resetPwdUser, editUser, showCreateModal]);

  // Matrix state
  const [selectedRole, setSelectedRole] = useState<RoleCode>("GURU");
  const [draftMatrix, setDraftMatrix] = useState<
    Record<string, Record<string, string[]>> | null
  >(null);

  const {
    data: usersData,
    isLoading: loadingUsers,
    error: usersError,
    refetch: refetchUsers,
  } = useQuery<{
    success: boolean;
    data: UserItem[];
    meta: { total: number; page: number; limit: number };
  }>({
    queryKey: ["users-list", page, search, roleFilter],
    enabled: canManageUsers,
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: "20",
      });
      if (search) params.set("search", search);
      if (roleFilter) params.set("roleCode", roleFilter);
      const res = await fetch(`/api/v1/users?${params.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal memuat pengguna");
      }
      return json;
    },
  });

  const {
    data: matrixData,
    isLoading: loadingMatrix,
    error: matrixError,
    refetch: refetchMatrix,
  } = useQuery<{ success: boolean; data: MatrixResponse }>({
    queryKey: ["roles-permissions-matrix"],
    enabled: canManageUsers && activeTab === "MATRIX",
    queryFn: async () => {
      const res = await fetch("/api/v1/roles/permissions");
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal memuat matriks RBAC");
      }
      setDraftMatrix(json.data.matrix);
      return json;
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/v1/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: newUsername,
          email: newEmail || undefined,
          password: newPassword,
          roleCode: newRole,
          isActive: true,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal membuat pengguna");
      }
      return json;
    },
    onSuccess: () => {
      toast.success("Pengguna berhasil dibuat");
      setShowCreateModal(false);
      setNewUsername("");
      setNewEmail("");
      setNewPassword("");
      queryClient.invalidateQueries({ queryKey: ["users-list"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!editUser) return;
      const res = await fetch(`/api/v1/users/${editUser.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: editEmail || null,
          roleCode: editRole,
          isActive: editActive,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal memperbarui pengguna");
      }
      return json;
    },
    onSuccess: () => {
      toast.success("Pengguna berhasil diperbarui");
      setEditUser(null);
      queryClient.invalidateQueries({ queryKey: ["users-list"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const resetPwdMutation = useMutation({
    mutationFn: async () => {
      if (!resetPwdUser) return;
      const res = await fetch(
        `/api/v1/users/${resetPwdUser.id}/reset-password`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ newPassword: resetPasswordVal }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal mereset kata sandi");
      }
      return json;
    },
    onSuccess: () => {
      toast.success("Kata sandi direset & seluruh sesi aktif dicabut");
      setResetPwdUser(null);
      setResetPasswordVal("");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const saveMatrixMutation = useMutation({
    mutationFn: async () => {
      if (!draftMatrix || !matrixData?.data) return;
      const roleMap = draftMatrix[selectedRole] ?? {};
      const entries = matrixData.data.modules.map((mod) => ({
        roleCode: selectedRole,
        module: mod,
        actions: roleMap[mod] ?? [],
      }));
      const res = await fetch("/api/v1/roles/permissions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal menyimpan matriks");
      }
      return json;
    },
    onSuccess: () => {
      toast.success(`Matriks izin untuk ${selectedRole} disimpan`);
      queryClient.invalidateQueries({ queryKey: ["roles-permissions-matrix"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  function togglePermission(mod: ModuleCode, action: string) {
    setDraftMatrix((prev) => {
      if (!prev) return prev;
      const roleMap = { ...(prev[selectedRole] ?? {}) };
      const current = new Set(roleMap[mod] ?? []);
      if (current.has(action)) {
        current.delete(action);
      } else {
        current.add(action);
      }
      roleMap[mod] = Array.from(current);
      return { ...prev, [selectedRole]: roleMap };
    });
  }

  const columns: DataTableColumn<UserItem>[] = useMemo(
    () => [
      {
        key: "username",
        header: "Username",
        render: (row) => (
          <div>
            <p className="font-mono text-xs font-semibold text-[var(--text-primary)]">
              {row.username}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              {row.student?.fullName ??
                row.teacherStaff?.fullName ??
                row.email ??
                "-"}
            </p>
          </div>
        ),
      },
      {
        key: "roleCode",
        header: "Role",
        render: (row) => (
          <span className="rounded-md bg-[var(--accent)]/10 px-2 py-0.5 text-xs font-semibold text-[var(--accent)]">
            {formatRoleLabel(row.roleCode)}
          </span>
        ),
      },
      {
        key: "isActive",
        header: "Status",
        render: (row) => (
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-xs font-semibold",
              row.isActive
                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                : "bg-red-500/15 text-red-600 dark:text-red-400",
            )}
          >
            {row.isActive ? "Aktif" : "Nonaktif"}
          </span>
        ),
      },
      {
        key: "lastLoginAt",
        header: "Login Terakhir",
        render: (row) => (
          <span className="font-mono text-xs text-[var(--text-secondary)]">
            {row.lastLoginAt
              ? new Date(row.lastLoginAt).toLocaleString("id-ID")
              : "Belum pernah"}
          </span>
        ),
      },
    ],
    [],
  );

  return (
    <AppShell
      breadcrumbs={[
        { label: "Dashboard", href: "/" },
        { label: "Pengguna & Hak Akses" },
      ]}
    >
      <div className="mx-auto max-w-[96rem] space-y-6">
        <PageHeroHeader
          icon={ShieldCheck}
          eyebrow="Sistem & Keamanan"
          title="Manajemen Pengguna & RBAC"
          description="Kelola akun pengguna, impor massal multi-role via Excel, reset kata sandi, dan atur matriks hak akses 6 role × 15 modul."
          actions={
            canManageUsers && activeTab === "USERS" ? (
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="btn-primary"
              >
                <Plus className="h-4 w-4" />
                Tambah Pengguna
              </button>
            ) : undefined
          }
        />

        {loadingSession ? (
          <TableSkeleton rows={6} columns={4} />
        ) : roleCode && !canManageUsers ? (
          <ErrorBanner
            title="Akses Terbatas"
            message="Manajemen Pengguna, Impor Akun Multi-Role, dan Matriks RBAC hanya dapat diakses oleh Administrator."
          />
        ) : (
          <>
        <div role="tablist" aria-label="Tab manajemen pengguna" className="flex flex-wrap gap-2 border-b border-[var(--border-default)] pb-3">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "USERS"}
            onClick={() => setActiveTab("USERS")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium",
              activeTab === "USERS"
                ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]",
            )}
          >
            <Users className="h-4 w-4" />
            Daftar Pengguna
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "MATRIX"}
            onClick={() => setActiveTab("MATRIX")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium",
              activeTab === "MATRIX"
                ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]",
            )}
          >
            <ShieldCheck className="h-4 w-4" />
            Matriks Hak Akses (6×15)
          </button>
        </div>

        {activeTab === "USERS" ? (
          <div className="space-y-5">
            <BulkUserImportDropzone />
            <DataTable
              columns={columns}
              data={usersData?.data ?? []}
              rowKey={(r) => r.id}
              isLoading={loadingUsers}
              error={usersError ? (usersError as Error).message : null}
              onRetry={() => refetchUsers()}
              searchPlaceholder="Cari username, email, nama..."
              searchValue={search}
              onSearchChange={(val) => {
                setSearch(val);
                setPage(1);
              }}
              facetFilters={[
                {
                  key: "role",
                  label: "Role",
                  value: roleFilter,
                  onChange: (val) => {
                    setRoleFilter(val);
                    setPage(1);
                  },
                  options: ALL_ROLES.map((r) => ({ label: formatRoleLabel(r), value: r })),
                },
              ]}
              page={page}
              limit={20}
              total={usersData?.meta?.total ?? 0}
              onPageChange={setPage}
              rowActions={[
                {
                  label: "Edit Akun",
                  onClick: (row) => {
                    setEditUser(row);
                    setEditEmail(row.email ?? "");
                    setEditRole(row.roleCode);
                    setEditActive(row.isActive);
                  },
                },
                {
                  label: "Reset Kata Sandi",
                  onClick: (row) => {
                    setResetPwdUser(row);
                    setResetPasswordVal("");
                  },
                },
              ]}
            />
          </div>
        ) : (
          <div className="space-y-4">
            {matrixError && (
              <ErrorBanner
                message={(matrixError as Error).message}
                onRetry={() => refetchMatrix()}
              />
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {ALL_ROLES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setSelectedRole(r)}
                    className={cn(
                      "rounded-lg border px-3 py-1.5 text-xs font-semibold",
                      selectedRole === r
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                        : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]",
                    )}
                  >
                    {formatRoleLabel(r)}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={saveMatrixMutation.isPending || !draftMatrix}
                onClick={() => saveMatrixMutation.mutate()}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-foreground)] disabled:opacity-50"
              >
                {saveMatrixMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Simpan Matriks {formatRoleLabel(selectedRole)}
              </button>
            </div>

            {loadingMatrix || !matrixData?.data || !draftMatrix ? (
              <TableSkeleton rows={8} columns={7} />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/50">
                    <tr>
                      <th className="px-4 py-3 font-semibold text-[var(--text-primary)]">
                        Modul
                      </th>
                      {matrixData.data.actions.map((act) => (
                        <th
                          key={act}
                          className="px-3 py-3 text-center font-mono font-semibold text-[var(--text-secondary)]"
                        >
                          {act}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {matrixData.data.modules.map((mod) => {
                      const activeActions =
                        draftMatrix[selectedRole]?.[mod] ?? [];
                      return (
                        <tr
                          key={mod}
                          className="hover:bg-[var(--bg-subtle)]/40"
                        >
                          <td className="px-4 py-2.5 font-mono font-semibold text-[var(--text-primary)]">
                            {mod}
                          </td>
                          {matrixData.data.actions.map((act) => {
                            const checked = activeActions.includes(act);
                            return (
                              <td key={act} className="px-3 py-2.5 text-center">
                                <input
                                  type="checkbox"
                                  aria-label={`${selectedRole} ${mod} ${act}`}
                                  checked={checked}
                                  onChange={() => togglePermission(mod, act)}
                                  className="h-4 w-4 accent-[var(--accent)]"
                                />
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
          </>
        )}
      </div>

      {/* Create User Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-[var(--text-primary)]">
                Tambah Pengguna Baru
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg p-1 text-[var(--text-secondary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate();
              }}
              className="space-y-3"
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Username
                </label>
                <input
                  required
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Email (Opsional)
                </label>
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Role
                </label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as RoleCode)}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  {ALL_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {formatRoleLabel(r)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Kata Sandi (min. 8 karakter)
                </label>
                <input
                  required
                  minLength={8}
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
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
                  disabled={createMutation.isPending}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-foreground)] disabled:opacity-50"
                >
                  {createMutation.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit User Modal */}
      {editUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-user-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onClick={() => setEditUser(null)}
        >
          <div
            className="glass-modal w-full max-w-md rounded-2xl border border-[var(--border-default)] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h3
                id="edit-user-title"
                className="text-lg font-bold text-[var(--text-primary)]"
              >
                Edit Pengguna: {editUser.username}
              </h3>
              <button
                type="button"
                aria-label="Tutup modal edit pengguna"
                onClick={() => setEditUser(null)}
                className="rounded-lg p-1 text-[var(--text-secondary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                updateMutation.mutate();
              }}
              className="space-y-3"
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Email
                </label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Role
                </label>
                <select
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value as RoleCode)}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  {ALL_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {formatRoleLabel(r)}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={editActive}
                  onChange={(e) => setEditActive(e.target.checked)}
                />
                Akun Aktif
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditUser(null)}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm text-[var(--text-secondary)]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={updateMutation.isPending}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-foreground)] disabled:opacity-50"
                >
                  {updateMutation.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Perbarui
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetPwdUser && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onClick={() => setResetPwdUser(null)}
        >
          <div
            className="glass-modal w-full max-w-md rounded-2xl border border-[var(--border-default)] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-[var(--accent)]" />
                <h3 className="text-lg font-bold text-[var(--text-primary)]">
                  Reset Kata Sandi
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setResetPwdUser(null)}
                className="rounded-lg p-1 text-[var(--text-secondary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mb-3 text-xs text-[var(--text-secondary)]">
              Reset kata sandi untuk{" "}
              <strong className="text-[var(--text-primary)]">
                {resetPwdUser.username}
              </strong>
              . Semua sesi login aktif milik pengguna ini akan langsung dicabut.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                resetPwdMutation.mutate();
              }}
              className="space-y-3"
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Kata Sandi Baru (min. 8 karakter)
                </label>
                <input
                  required
                  minLength={8}
                  type="password"
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetPwdUser(null)}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm text-[var(--text-secondary)]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={resetPwdMutation.isPending}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-foreground)] disabled:opacity-50"
                >
                  {resetPwdMutation.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Reset Kata Sandi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
