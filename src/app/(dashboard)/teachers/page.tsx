"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ShieldAlert, UserCheck, X, Loader2, BookOpenCheck } from "lucide-react";
import { AppShell, useWorkspaceSession } from "@/components/layout/AppShell";
import { PageHeroHeader } from "@/components/layout/PageHeroHeader";
import {
  DataTable,
  type DataTableColumn,
  type DataTableFacetFilter,
  type DataTableRowAction,
} from "@/components/data-table/DataTable";
import { toast } from "@/components/ui/states";
import { PdfDownloadButton } from "@/components/shared/PdfDownloadButton";
import { cn } from "@/lib/utils";

interface AcademicStructure {
  activeAcademicYear: { id: string; name: string } | null;
  semesters: { id: string; number: number; name: string; isActive: boolean }[];
  classRooms: { id: string; name: string; gradeLevel: number }[];
  subjects: { id: string; code: string; name: string; kkm: number }[];
}

interface TeacherItem {
  id: string;
  userId: string;
  nip: string | null;
  nuptk: string | null;
  fullName: string;
  staffType: "TEACHER" | "TU_STAFF" | "PIKET" | "PEMBINA";
  phone: string | null;
  email: string | null;
  isActive: boolean;
  user: {
    id: string;
    username: string;
    email: string | null;
    roleCode: string;
    isActive: boolean;
  };
  homeroomClasses: {
    id: string;
    name: string;
    gradeLevel: number;
  }[];
  teachingAssignments: {
    id: string;
    subjectId: string;
    classRoomId: string;
    semesterId: string;
    subject: { id: string; code: string; name: string };
    classRoom: { id: string; name: string; gradeLevel: number };
    semester: { id: string; number: number; name: string };
  }[];
}

interface TeachersApiResponse {
  success: boolean;
  data?: TeacherItem[];
  meta?: { page: number; limit: number; total: number; totalPages: number };
  error?: { message?: string };
}

const STAFF_TYPE_LABELS: Record<TeacherItem["staffType"], string> = {
  TEACHER: "Guru Mapel",
  TU_STAFF: "Staf TU",
  PIKET: "Guru Piket",
  PEMBINA: "Pembina Eskul",
};

interface TeacherFormState {
  nip: string;
  nuptk: string;
  fullName: string;
  staffType: TeacherItem["staffType"];
  phone: string;
  email: string;
  username: string;
  password: string;
  isActive: boolean;
}

const INITIAL_FORM: TeacherFormState = {
  nip: "",
  nuptk: "",
  fullName: "",
  staffType: "TEACHER",
  phone: "",
  email: "",
  username: "",
  password: "",
  isActive: true,
};

export default function TeachersPage() {
  const queryClient = useQueryClient();
  const { data: session } = useWorkspaceSession();
  const roleCode = session?.data?.user?.roleCode;
  const canAccessTeachers =
    !roleCode ||
    roleCode === "ADMIN" ||
    roleCode === "WAKIL_KEPALA_SEKOLAH" ||
    roleCode === "STAF_TU";

  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [search, setSearch] = useState("");
  const [staffType, setStaffType] = useState("");
  const [isActiveFilter, setIsActiveFilter] = useState("");
  const [sortBy, setSortBy] = useState("createdAt");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<TeacherItem | null>(
    null,
  );
  const [form, setForm] = useState<TeacherFormState>(INITIAL_FORM);

  const [assignTeacher, setAssignTeacher] = useState<TeacherItem | null>(null);
  const [assignSubjectId, setAssignSubjectId] = useState("");
  const [assignClassRoomId, setAssignClassRoomId] = useState("");
  const [assignSemesterId, setAssignSemesterId] = useState("");
  const [homeroomClassRoomId, setHomeroomClassRoomId] = useState("");

  const { data: structure } = useQuery<AcademicStructure>({
    queryKey: ["academics-structure"],
    enabled: canAccessTeachers,
    queryFn: async () => {
      const res = await fetch("/api/v1/academics/structure");
      const json = (await res.json()) as {
        success: boolean;
        data?: AcademicStructure;
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error("Gagal memuat struktur akademik");
      }
      return json.data;
    },
    staleTime: 5 * 60 * 1000,
  });

  const {
    data: teachersData,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<{
    items: TeacherItem[];
    total: number;
  }>({
    queryKey: [
      "teachers",
      { page, limit, search, staffType, isActiveFilter, sortBy, sortOrder },
    ],
    enabled: canAccessTeachers,
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(limit),
        sortBy,
        sortOrder,
      });
      if (search) params.set("search", search);
      if (staffType) params.set("staffType", staffType);
      if (isActiveFilter) params.set("isActive", isActiveFilter);

      const res = await fetch(`/api/v1/teachers?${params.toString()}`);
      const json = (await res.json()) as TeachersApiResponse;
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error?.message ?? "Gagal memuat data guru & staf");
      }
      return {
        items: json.data,
        total: json.meta?.total ?? json.data.length,
      };
    },
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (editingTeacher) {
        const payload = {
          nip: form.nip.trim() || null,
          nuptk: form.nuptk.trim() || null,
          fullName: form.fullName.trim(),
          staffType: form.staffType,
          phone: form.phone.trim() || null,
          email: form.email.trim() || null,
          isActive: form.isActive,
        };
        const res = await fetch(`/api/v1/teachers/${editingTeacher.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const json = (await res.json()) as {
          success: boolean;
          error?: { message?: string };
        };
        if (!res.ok || !json.success) {
          throw new Error(json.error?.message ?? "Gagal memperbarui guru/staf");
        }
        return json;
      }

      const payload = {
        nip: form.nip.trim() || null,
        nuptk: form.nuptk.trim() || null,
        fullName: form.fullName.trim(),
        staffType: form.staffType,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        username: form.username.trim(),
        password: form.password,
        isActive: form.isActive,
      };
      const res = await fetch("/api/v1/teachers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message ?? "Gagal menambahkan guru/staf");
      }
      return json;
    },
    onSuccess: () => {
      toast.success(
        editingTeacher
          ? "Data guru/staf berhasil diperbarui"
          : "Guru/staf baru berhasil ditambahkan",
      );
      setSheetOpen(false);
      setEditingTeacher(null);
      setForm(INITIAL_FORM);
      void queryClient.invalidateQueries({ queryKey: ["teachers"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Terjadi kesalahan");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/v1/teachers/${id}`, { method: "DELETE" });
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message ?? "Gagal menghapus guru/staf");
      }
      return json;
    },
    onSuccess: () => {
      toast.success("Data guru/staf berhasil dihapus");
      void queryClient.invalidateQueries({ queryKey: ["teachers"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus data");
    },
  });

  const assignMutation = useMutation({
    mutationFn: async () => {
      if (!assignTeacher) return;
      const payload: Record<string, string | null> = {};
      if (assignSubjectId && assignClassRoomId && assignSemesterId) {
        payload.subjectId = assignSubjectId;
        payload.classRoomId = assignClassRoomId;
        payload.semesterId = assignSemesterId;
      }
      if (homeroomClassRoomId) {
        payload.homeroomClassRoomId = homeroomClassRoomId;
      }

      const res = await fetch(
        `/api/v1/teachers/${assignTeacher.id}/assignments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message ?? "Gagal menyimpan penugasan");
      }
      return json;
    },
    onSuccess: () => {
      toast.success("Penugasan mengajar & wali kelas berhasil disimpan");
      setAssignTeacher(null);
      setAssignSubjectId("");
      setAssignClassRoomId("");
      setAssignSemesterId("");
      setHomeroomClassRoomId("");
      void queryClient.invalidateQueries({ queryKey: ["teachers"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan");
    },
  });

  const openCreateSheet = () => {
    setEditingTeacher(null);
    setForm(INITIAL_FORM);
    setSheetOpen(true);
  };

  const openEditSheet = (teacher: TeacherItem) => {
    setEditingTeacher(teacher);
    setForm({
      nip: teacher.nip ?? "",
      nuptk: teacher.nuptk ?? "",
      fullName: teacher.fullName,
      staffType: teacher.staffType,
      phone: teacher.phone ?? "",
      email: teacher.email ?? "",
      username: teacher.user.username,
      password: "",
      isActive: teacher.isActive,
    });
    setSheetOpen(true);
  };

  const openAssignDialog = (teacher: TeacherItem) => {
    setAssignTeacher(teacher);
    setAssignSubjectId("");
    setAssignClassRoomId("");
    const activeSem = structure?.semesters.find((s) => s.isActive);
    setAssignSemesterId(activeSem?.id ?? structure?.semesters[0]?.id ?? "");
    setHomeroomClassRoomId(teacher.homeroomClasses[0]?.id ?? "");
  };

  const facetFilters: DataTableFacetFilter[] = useMemo(
    () => [
      {
        key: "staffType",
        label: "Tipe",
        value: staffType,
        onChange: (val) => {
          setStaffType(val);
          setPage(1);
        },
        options: [
          { label: "Guru Mapel", value: "TEACHER" },
          { label: "Staf TU", value: "TU_STAFF" },
          { label: "Guru Piket", value: "PIKET" },
          { label: "Pembina Eskul", value: "PEMBINA" },
        ],
      },
      {
        key: "isActive",
        label: "Status",
        value: isActiveFilter,
        onChange: (val) => {
          setIsActiveFilter(val);
          setPage(1);
        },
        options: [
          { label: "Aktif", value: "true" },
          { label: "Non-Aktif", value: "false" },
        ],
      },
    ],
    [staffType, isActiveFilter],
  );

  const columns: DataTableColumn<TeacherItem>[] = [
    {
      key: "nip",
      header: "NIP / NUPTK",
      sortable: true,
      render: (row) => (
        <div className="max-w-[140px]">
          <p className="truncate font-mono text-xs font-semibold text-[var(--text-primary)]">
            {row.nip || "-"}
          </p>
          {row.nuptk && (
            <p className="truncate font-mono text-[11px] text-[var(--text-secondary)]">
              {row.nuptk}
            </p>
          )}
        </div>
      ),
    },
    {
      key: "fullName",
      header: "Nama & Tipe",
      sortable: true,
      render: (row) => (
        <div className="max-w-[200px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="truncate font-medium text-[var(--text-primary)]">
              {row.fullName}
            </p>
            <span className="inline-flex shrink-0 items-center rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
              {STAFF_TYPE_LABELS[row.staffType] ?? row.staffType}
            </span>
          </div>
          <p className="truncate text-xs text-[var(--text-secondary)]">
            @{row.user.username}
            {row.email ? ` • ${row.email}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "assignments",
      header: "Wali / Mapel",
      hideable: true,
      render: (row) => (
        <div className="max-w-[155px] space-y-1 text-xs">
          {row.homeroomClasses.length > 0 && (
            <span className="inline-flex max-w-full items-center truncate rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent)]">
              Wali: {row.homeroomClasses.map((c) => c.name).join(", ")}
            </span>
          )}
          <p className="truncate text-[var(--text-secondary)]">
            {row.teachingAssignments.length > 0
              ? `${row.teachingAssignments.length} mapel`
              : "Belum ada mapel"}
          </p>
        </div>
      ),
    },
    {
      key: "isActive",
      header: "Status",
      render: (row) => (
        <span
          className={cn(
            "inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium",
            row.isActive
              ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "border-red-500/20 bg-red-500/10 text-red-700 dark:text-red-300",
          )}
        >
          {row.isActive ? "Aktif" : "Non-Aktif"}
        </span>
      ),
    },
  ];

  const rowActions: DataTableRowAction<TeacherItem>[] = [
    {
      label: "Edit Profil",
      onClick: (row) => openEditSheet(row),
    },
    {
      label: "Penugasan & Wali Kelas",
      onClick: (row) => openAssignDialog(row),
    },
    {
      label: "Hapus Guru/Staf",
      destructive: true,
      onClick: (row) => {
        if (window.confirm(`Hapus data "${row.fullName}"?`)) {
          deleteMutation.mutate(row.id);
        }
      },
    },
  ];

  return (
    <AppShell
      breadcrumbs={[
        { label: "Akademik & Kesiswaan" },
        { label: "Data Guru & Staf" },
      ]}
    >
      <div className="mx-auto max-w-[96rem] space-y-6">
        <PageHeroHeader
          icon={UserCheck}
          eyebrow="Akademik & Kesiswaan"
          title="Data Guru & Staf"
          description="Kelola data pendidik, tenaga kependidikan, penugasan mata pelajaran, dan wali kelas."
        />

        {roleCode && !canAccessTeachers ? (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-6 text-center">
            <ShieldAlert className="mx-auto h-8 w-8 text-amber-500" />
            <h2 className="mt-2 text-base font-bold text-[var(--text-primary)]">
              Akses Terbatas
            </h2>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Halaman Data Guru & Staf hanya dapat diakses oleh Kepala Sekolah, Wakil Kepala Sekolah, dan Staf Tata Usaha.
            </p>
          </div>
        ) : (
        <DataTable
          columns={columns}
          data={teachersData?.items ?? []}
          rowKey={(r) => r.id}
          isLoading={isLoading}
          error={
            isError
              ? error instanceof Error
                ? error.message
                : "Gagal memuat data"
              : null
          }
          onRetry={() => void refetch()}
          emptyTitle="Belum ada data guru & staf"
          emptyDescription="Tambahkan akun guru atau staf kependidikan baru."
          searchPlaceholder="Cari nama, NIP, NUPTK, atau email..."
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          facetFilters={facetFilters}
          sortBy={sortBy}
          sortOrder={sortOrder}
          onSortChange={(key) => {
            if (sortBy === key) {
              setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
            } else {
              setSortBy(key);
              setSortOrder("asc");
            }
          }}
          page={page}
          limit={limit}
          total={teachersData?.total ?? 0}
          onPageChange={setPage}
          onLimitChange={(val) => {
            setLimit(val);
            setPage(1);
          }}
          primaryAction={{
            label: "Tambah Guru / Staf",
            icon: <Plus className="h-4 w-4" />,
            onClick: openCreateSheet,
          }}
          secondaryAction={
            <PdfDownloadButton
              url={`/api/v1/teachers/pdf?${new URLSearchParams({
                ...(search ? { search } : {}),
                ...(staffType ? { staffType } : {}),
                ...(isActiveFilter ? { isActive: isActiveFilter } : {}),
              }).toString()}`}
              fallbackFilename="rekap-pendidik.pdf"
              label="Unduh Rekap PDF"
            />
          }
          rowActions={rowActions}
        />
        )}
      </div>

      {/* Create / Edit Slide-Over Sheet */}
      {sheetOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs">
          <div className="flex h-full w-full max-w-lg flex-col border-l border-[var(--border-default)] bg-[var(--bg-surface)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border-default)] px-6 py-4">
              <div>
                <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                  {editingTeacher
                    ? "Edit Guru / Staf"
                    : "Tambah Guru / Staf Baru"}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  {editingTeacher
                    ? `@${editingTeacher.user.username}`
                    : "Akun login akan dibuat otomatis sesuai tipe staf."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveMutation.mutate();
              }}
              className="flex-1 space-y-4 overflow-y-auto px-6 py-5"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-primary)]">
                    NIP
                  </label>
                  <input
                    value={form.nip}
                    onChange={(e) => setForm({ ...form, nip: e.target.value })}
                    className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-primary)]">
                    NUPTK
                  </label>
                  <input
                    value={form.nuptk}
                    onChange={(e) =>
                      setForm({ ...form, nuptk: e.target.value })
                    }
                    className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-primary)]">
                  Nama Lengkap *
                </label>
                <input
                  required
                  value={form.fullName}
                  onChange={(e) =>
                    setForm({ ...form, fullName: e.target.value })
                  }
                  className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-primary)]">
                    Tipe Staf *
                  </label>
                  <select
                    value={form.staffType}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        staffType: e.target.value as TeacherItem["staffType"],
                      })
                    }
                    className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    <option value="TEACHER">Guru Mapel</option>
                    <option value="TU_STAFF">Staf TU</option>
                    <option value="PIKET">Guru Piket</option>
                    <option value="PEMBINA">Pembina Eskul</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-primary)]">
                    Telepon
                  </label>
                  <input
                    value={form.phone}
                    onChange={(e) =>
                      setForm({ ...form, phone: e.target.value })
                    }
                    className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-primary)]">
                  Email
                </label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              {!editingTeacher && (
                <div className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3.5">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    Akun Login Staff
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                        Username *
                      </label>
                      <input
                        required
                        minLength={3}
                        value={form.username}
                        onChange={(e) =>
                          setForm({ ...form, username: e.target.value })
                        }
                        className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                        Password *
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={form.password}
                        onChange={(e) =>
                          setForm({ ...form, password: e.target.value })
                        }
                        placeholder="Min 8 karakter"
                        className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)]"
                      />
                    </div>
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 text-sm text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) =>
                    setForm({ ...form, isActive: e.target.checked })
                  }
                  className="rounded border-[var(--border-default)]"
                />
                Akun Aktif
              </label>

              <div className="flex items-center justify-end gap-2 border-t border-[var(--border-default)] pt-4">
                <button
                  type="button"
                  onClick={() => setSheetOpen(false)}
                  className="h-9 rounded-lg border border-[var(--border-default)] px-4 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saveMutation.isPending}
                  className="inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-medium text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
                >
                  {saveMutation.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  {editingTeacher ? "Simpan Perubahan" : "Simpan Guru/Staf"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TeachingAssignment & Wali Kelas Dialog */}
      {assignTeacher && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border-default)] px-6 py-4">
              <div className="flex items-center gap-2.5">
                <BookOpenCheck className="h-5 w-5 text-[var(--accent)]" />
                <div>
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    Penugasan & Wali Kelas
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {assignTeacher.fullName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAssignTeacher(null)}
                className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                assignMutation.mutate();
              }}
              className="space-y-4 overflow-y-auto p-6"
            >
              {assignTeacher.teachingAssignments.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-[var(--text-secondary)]">
                    Penugasan Saat Ini:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {assignTeacher.teachingAssignments.map((ta) => (
                      <span
                        key={ta.id}
                        className="rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-1 text-xs text-[var(--text-primary)]"
                      >
                        {ta.subject.name} • {ta.classRoom.name} (Sem{" "}
                        {ta.semester.number})
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-primary)]">
                  Wali Kelas (Opsional)
                </label>
                <select
                  value={homeroomClassRoomId}
                  onChange={(e) => setHomeroomClassRoomId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)]"
                >
                  <option value="">-- Tidak / Tetap --</option>
                  {(structure?.classRooms ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3.5">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  Tambah Penugasan Mengajar
                </p>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Mata Pelajaran
                  </label>
                  <select
                    value={assignSubjectId}
                    onChange={(e) => setAssignSubjectId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)]"
                  >
                    <option value="">-- Pilih Mapel --</option>
                    {(structure?.subjects ?? []).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} - {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                      Kelas
                    </label>
                    <select
                      value={assignClassRoomId}
                      onChange={(e) => setAssignClassRoomId(e.target.value)}
                      className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)]"
                    >
                      <option value="">-- Pilih Kelas --</option>
                      {(structure?.classRooms ?? []).map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                      Semester
                    </label>
                    <select
                      value={assignSemesterId}
                      onChange={(e) => setAssignSemesterId(e.target.value)}
                      className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)]"
                    >
                      <option value="">-- Pilih Semester --</option>
                      {(structure?.semesters ?? []).map((sem) => (
                        <option key={sem.id} value={sem.id}>
                          Sem {sem.number} ({sem.name})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[var(--border-default)] pt-4">
                <button
                  type="button"
                  onClick={() => setAssignTeacher(null)}
                  className="h-9 rounded-lg border border-[var(--border-default)] px-4 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    assignMutation.isPending ||
                    (!homeroomClassRoomId &&
                      !(
                        assignSubjectId &&
                        assignClassRoomId &&
                        assignSemesterId
                      ))
                  }
                  className="inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-medium text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {assignMutation.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Simpan Penugasan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
