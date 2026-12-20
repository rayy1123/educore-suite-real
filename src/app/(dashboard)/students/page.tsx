"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Upload,
  Users,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  FileSpreadsheet,
} from "lucide-react";
import { AppShell, useWorkspaceSession } from "@/components/layout/AppShell";
import { PageHeroHeader } from "@/components/layout/PageHeroHeader";
import {
  DataTable,
  type DataTableColumn,
  type DataTableFacetFilter,
  type DataTableRowAction,
} from "@/components/data-table/DataTable";
import { ErrorBanner, TableSkeleton, toast } from "@/components/ui/states";
import { PdfDownloadButton } from "@/components/shared/PdfDownloadButton";
import { downloadPdfFile } from "@/lib/pdf-download";
import { cn } from "@/lib/utils";

interface AcademicStructure {
  activeAcademicYear: { id: string; name: string } | null;
  semesters: { id: string; number: number; name: string; isActive: boolean }[];
  majors: { id: string; code: string; name: string }[];
  classRooms: {
    id: string;
    name: string;
    gradeLevel: number;
    majorId: string;
    major: { id: string; code: string; name: string };
  }[];
  subjects: { id: string; code: string; name: string; kkm: number }[];
}

interface GuardianItem {
  id: string;
  relation: "FATHER" | "MOTHER" | "GUARDIAN";
  fullName: string;
  phone: string;
  email: string | null;
  occupation: string | null;
}

interface StudentItem {
  id: string;
  userId: string;
  nis: string;
  nisn: string | null;
  fullName: string;
  gender: "MALE" | "FEMALE";
  birthPlace: string | null;
  birthDate: string | null;
  address: string | null;
  phone: string | null;
  entryYear: number;
  status: "ACTIVE" | "GRADUATED" | "TRANSFERRED" | "SUSPENDED";
  user: {
    id: string;
    username: string;
    email: string | null;
    isActive: boolean;
  };
  guardians: GuardianItem[];
  enrollments: {
    id: string;
    classRoomId: string;
    academicYearId: string;
    isActive: boolean;
    classRoom: {
      id: string;
      name: string;
      gradeLevel: number;
      major: { id: string; code: string; name: string };
    };
  }[];
}

interface StudentsApiResponse {
  success: boolean;
  data?: StudentItem[];
  meta?: { page: number; limit: number; total: number; totalPages: number };
  error?: { message?: string };
}

interface ImportPreviewRow {
  rowNumber: number;
  nis: string;
  fullName: string;
  valid: boolean;
  errors: string[];
}

interface ImportApiResponse {
  success: boolean;
  data?: {
    dryRun: boolean;
    totalRows: number;
    validCount: number;
    errorCount: number;
    insertedCount?: number;
    rows?: ImportPreviewRow[];
  };
  error?: { message?: string };
}

const STATUS_LABELS: Record<
  StudentItem["status"],
  { label: string; badgeClass: string }
> = {
  ACTIVE: {
    label: "Aktif",
    badgeClass:
      "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20",
  },
  GRADUATED: {
    label: "Lulus",
    badgeClass:
      "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20",
  },
  TRANSFERRED: {
    label: "Pindah",
    badgeClass:
      "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20",
  },
  SUSPENDED: {
    label: "Non-Aktif",
    badgeClass:
      "bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/20",
  },
};

interface StudentFormState {
  nis: string;
  nisn: string;
  fullName: string;
  gender: "MALE" | "FEMALE";
  birthPlace: string;
  birthDate: string;
  address: string;
  phone: string;
  entryYear: string;
  status: StudentItem["status"];
  classRoomId: string;
  email: string;
  password: string;
  guardianRelation: "FATHER" | "MOTHER" | "GUARDIAN";
  guardianName: string;
  guardianPhone: string;
}

const INITIAL_FORM: StudentFormState = {
  nis: "",
  nisn: "",
  fullName: "",
  gender: "MALE",
  birthPlace: "",
  birthDate: "",
  address: "",
  phone: "",
  entryYear: String(new Date().getFullYear()),
  status: "ACTIVE",
  classRoomId: "",
  email: "",
  password: "",
  guardianRelation: "FATHER",
  guardianName: "",
  guardianPhone: "",
};

export default function StudentsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [search, setSearch] = useState("");
  const [classRoomId, setClassRoomId] = useState("");
  const [majorId, setMajorId] = useState("");
  const [status, setStatus] = useState("");
  const [sortBy, setSortBy] = useState("createdAt");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentItem | null>(
    null,
  );
  const [form, setForm] = useState<StudentFormState>(INITIAL_FORM);

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPreview, setImportPreview] = useState<
    ImportApiResponse["data"] | null
  >(null);
  const [importConfirmOpen, setImportConfirmOpen] = useState(false);

  const { data: meData, isLoading: loadingSession } = useWorkspaceSession();
  const roleCode = meData?.data?.roleCode ?? meData?.data?.user?.roleCode;
  const canViewDirectory =
    roleCode === "ADMIN" ||
    roleCode === "STAF_TU" ||
    roleCode === "WAKIL_KEPALA_SEKOLAH";

  const permissions = meData?.data?.permissions ?? [];
  const hasPerm = (action: string) =>
    permissions.some((p) => p.module === "STUDENTS" && p.action === action);
  const canCreate = hasPerm("CREATE");
  const canUpdate = hasPerm("UPDATE");
  const canDelete = hasPerm("DELETE");

  const { data: structure } = useQuery<AcademicStructure>({
    queryKey: ["academics-structure"],
    enabled: canViewDirectory,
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
    data: studentsData,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<{
    items: StudentItem[];
    total: number;
  }>({
    queryKey: [
      "students",
      { page, limit, search, classRoomId, majorId, status, sortBy, sortOrder },
    ],
    enabled: canViewDirectory,
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(limit),
        sortBy,
        sortOrder,
      });
      if (search) params.set("search", search);
      if (classRoomId) params.set("classRoomId", classRoomId);
      if (majorId) params.set("majorId", majorId);
      if (status) params.set("status", status);

      const res = await fetch(`/api/v1/students?${params.toString()}`);
      const json = (await res.json()) as StudentsApiResponse;
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error?.message ?? "Gagal memuat data siswa");
      }
      return {
        items: json.data,
        total: json.meta?.total ?? json.data.length,
      };
    },
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const guardians =
        form.guardianName.trim() && form.guardianPhone.trim()
          ? [
              {
                relation: form.guardianRelation,
                fullName: form.guardianName.trim(),
                phone: form.guardianPhone.trim(),
              },
            ]
          : undefined;

      if (editingStudent) {
        const payload = {
          nis: form.nis.trim(),
          nisn: form.nisn.trim() || null,
          fullName: form.fullName.trim(),
          gender: form.gender,
          birthPlace: form.birthPlace.trim() || null,
          birthDate: form.birthDate.trim() || null,
          address: form.address.trim() || null,
          phone: form.phone.trim() || null,
          entryYear: Number(form.entryYear),
          status: form.status,
          ...(form.classRoomId ? { classRoomId: form.classRoomId } : {}),
          ...(guardians ? { guardians } : {}),
        };
        const res = await fetch(`/api/v1/students/${editingStudent.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const json = (await res.json()) as {
          success: boolean;
          error?: { message?: string };
        };
        if (!res.ok || !json.success) {
          throw new Error(json.error?.message ?? "Gagal memperbarui siswa");
        }
        return json;
      }

      const payload = {
        nis: form.nis.trim(),
        nisn: form.nisn.trim() || null,
        fullName: form.fullName.trim(),
        gender: form.gender,
        birthPlace: form.birthPlace.trim() || null,
        birthDate: form.birthDate.trim() || null,
        address: form.address.trim() || null,
        phone: form.phone.trim() || null,
        entryYear: Number(form.entryYear),
        status: form.status,
        classRoomId: form.classRoomId || null,
        createAccount: true,
        email: form.email.trim() || null,
        ...(form.password.trim() ? { password: form.password.trim() } : {}),
        ...(guardians ? { guardians } : {}),
      };
      const res = await fetch("/api/v1/students", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message ?? "Gagal menambahkan siswa");
      }
      return json;
    },
    onSuccess: () => {
      toast.success(
        editingStudent
          ? "Data siswa berhasil diperbarui"
          : "Siswa baru berhasil ditambahkan",
      );
      setSheetOpen(false);
      setEditingStudent(null);
      setForm(INITIAL_FORM);
      void queryClient.invalidateQueries({ queryKey: ["students"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Terjadi kesalahan");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/v1/students/${id}`, { method: "DELETE" });
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message ?? "Gagal menghapus siswa");
      }
      return json;
    },
    onSuccess: () => {
      toast.success("Siswa berhasil dihapus");
      void queryClient.invalidateQueries({ queryKey: ["students"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus siswa");
    },
  });

  const importMutation = useMutation({
    mutationFn: async (dryRun: boolean) => {
      if (!importFile) throw new Error("Pilih file CSV atau XLSX terlebih dahulu");
      const formData = new FormData();
      formData.append("file", importFile);

      const res = await fetch(`/api/v1/students/import?dryRun=${dryRun}`, {
        method: "POST",
        body: formData,
      });
      const json = (await res.json()) as ImportApiResponse;
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error?.message ?? "Gagal memproses import");
      }
      return json.data;
    },
    onSuccess: (data) => {
      if (data.dryRun) {
        setImportPreview(data);
        toast.info(
          "Preview selesai",
          `${data.validCount} valid, ${data.errorCount} error dari ${data.totalRows} baris.`,
        );
      } else {
        toast.success(
          "Import berhasil",
          `${data.insertedCount ?? data.validCount} siswa berhasil ditambahkan.`,
        );
        setImportModalOpen(false);
        setImportConfirmOpen(false);
        setImportFile(null);
        setImportPreview(null);
        void queryClient.invalidateQueries({ queryKey: ["students"] });
      }
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Gagal import siswa");
    },
  });

  const openCreateSheet = () => {
    setEditingStudent(null);
    setForm(INITIAL_FORM);
    setSheetOpen(true);
  };

  const openEditSheet = (student: StudentItem) => {
    const firstGuardian = student.guardians[0];
    const currentEnrollment = student.enrollments[0];
    setEditingStudent(student);
    setForm({
      nis: student.nis,
      nisn: student.nisn ?? "",
      fullName: student.fullName,
      gender: student.gender,
      birthPlace: student.birthPlace ?? "",
      birthDate: student.birthDate ? student.birthDate.slice(0, 10) : "",
      address: student.address ?? "",
      phone: student.phone ?? "",
      entryYear: String(student.entryYear),
      status: student.status,
      classRoomId: currentEnrollment?.classRoomId ?? "",
      email: student.user.email ?? "",
      password: "",
      guardianRelation: firstGuardian?.relation ?? "FATHER",
      guardianName: firstGuardian?.fullName ?? "",
      guardianPhone: firstGuardian?.phone ?? "",
    });
    setSheetOpen(true);
  };

  const facetFilters: DataTableFacetFilter[] = useMemo(
    () => [
      {
        key: "classRoomId",
        label: "Kelas",
        value: classRoomId,
        onChange: (val) => {
          setClassRoomId(val);
          setPage(1);
        },
        options: (structure?.classRooms ?? []).map((c) => ({
          label: c.name,
          value: c.id,
        })),
      },
      {
        key: "majorId",
        label: "Jurusan",
        value: majorId,
        onChange: (val) => {
          setMajorId(val);
          setPage(1);
        },
        options: (structure?.majors ?? []).map((m) => ({
          label: `${m.code} - ${m.name}`,
          value: m.id,
        })),
      },
      {
        key: "status",
        label: "Status",
        value: status,
        onChange: (val) => {
          setStatus(val);
          setPage(1);
        },
        options: [
          { label: "Aktif", value: "ACTIVE" },
          { label: "Lulus", value: "GRADUATED" },
          { label: "Pindah", value: "TRANSFERRED" },
          { label: "Non-Aktif", value: "SUSPENDED" },
        ],
      },
    ],
    [classRoomId, majorId, status, structure],
  );

  const columns: DataTableColumn<StudentItem>[] = [
    {
      key: "nis",
      header: "NIS / NISN",
      sortable: true,
      render: (row) => (
        <div>
          <p className="font-mono text-xs font-semibold text-[var(--text-primary)]">
            {row.nis}
          </p>
          {row.nisn && (
            <p className="font-mono text-[11px] text-[var(--text-secondary)]">
              {row.nisn}
            </p>
          )}
        </div>
      ),
    },
    {
      key: "fullName",
      header: "Nama Lengkap",
      sortable: true,
      render: (row) => (
        <div>
          <button
            type="button"
            onClick={() => router.push(`/students/${row.id}`)}
            className="text-left font-medium text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline"
          >
            {row.fullName}
          </button>
          <p className="text-xs text-[var(--text-secondary)]">
            {row.gender === "MALE" ? "Laki-laki" : "Perempuan"} • Masuk{" "}
            {row.entryYear}
          </p>
        </div>
      ),
    },
    {
      key: "classRoom",
      header: "Kelas",
      render: (row) => {
        const current = row.enrollments[0]?.classRoom;
        return current ? (
          <span className="inline-flex items-center rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--text-primary)]">
            {current.name}
          </span>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">-</span>
        );
      },
    },
    {
      key: "guardian",
      header: "Wali",
      hideable: true,
      render: (row) => {
        const g = row.guardians[0];
        return g ? (
          <div>
            <p className="text-xs font-medium text-[var(--text-primary)]">
              {g.fullName}
            </p>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {g.phone}
            </p>
          </div>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">-</span>
        );
      },
    },
    {
      key: "status",
      header: "Status",
      sortable: true,
      render: (row) => {
        const cfg = STATUS_LABELS[row.status];
        return (
          <span
            className={cn(
              "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium",
              cfg.badgeClass,
            )}
          >
            {cfg.label}
          </span>
        );
      },
    },
  ];

  const rowActions: DataTableRowAction<StudentItem>[] = [
    {
      label: "Lihat Detail",
      onClick: (row) => router.push(`/students/${row.id}`),
    },
    {
      label: "Unduh Profil PDF",
      onClick: (row) => {
        void downloadPdfFile(
          `/api/v1/students/${row.id}/pdf`,
          `profil-siswa-${row.nis}.pdf`,
        )
          .then((res) => toast.success("PDF berhasil diunduh", res.filename))
          .catch((err) =>
            toast.error(
              "Gagal membuat PDF",
              err instanceof Error ? err.message : "Terjadi kesalahan",
            ),
          );
      },
    },
    ...(canUpdate
      ? [
          {
            label: "Edit Siswa",
            onClick: (row: StudentItem) => openEditSheet(row),
          },
        ]
      : []),
    ...(canDelete
      ? [
          {
            label: "Hapus Siswa",
            destructive: true,
            onClick: (row: StudentItem) => {
              if (window.confirm(`Hapus data siswa "${row.fullName}"?`)) {
                deleteMutation.mutate(row.id);
              }
            },
          },
        ]
      : []),
  ];

  return (
    <AppShell
      breadcrumbs={[
        { label: "Akademik & Kesiswaan" },
        { label: "Data Siswa" },
      ]}
    >
      <div className="mx-auto max-w-[96rem] space-y-6">
        <PageHeroHeader
          icon={Users}
          eyebrow="Akademik & Kesiswaan"
          title="Data Siswa"
          description="Kelola data induk siswa dengan pencarian cepat, penempatan kelas, wali murid, dan import yang dapat diperiksa sebelum masuk sistem."
        />

        {loadingSession ? (
          <TableSkeleton rows={6} columns={5} />
        ) : roleCode && !canViewDirectory ? (
          <ErrorBanner
            title="Akses Terbatas"
            message="Direktori Data Siswa beserta kontak wali hanya dapat diakses oleh Administrator, Staf Tata Usaha, dan Wakil Kepala Sekolah."
          />
        ) : (
        <DataTable
          columns={columns}
          data={studentsData?.items ?? []}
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
          emptyTitle="Belum ada data siswa"
          emptyDescription="Tambahkan siswa baru atau lakukan import dari file CSV/XLSX."
          searchPlaceholder="Cari nama, NIS, atau NISN..."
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
          total={studentsData?.total ?? 0}
          onPageChange={setPage}
          onLimitChange={(val) => {
            setLimit(val);
            setPage(1);
          }}
          primaryAction={
            canCreate
              ? {
                  label: "Tambah Siswa",
                  icon: <Plus className="h-4 w-4" />,
                  onClick: openCreateSheet,
                }
              : undefined
          }
          secondaryAction={
            <div className="flex flex-wrap items-center gap-2">
              <PdfDownloadButton
                url={`/api/v1/students/pdf?${new URLSearchParams({
                  ...(search ? { search } : {}),
                  ...(classRoomId ? { classRoomId } : {}),
                  ...(majorId ? { majorId } : {}),
                  ...(status ? { status } : {}),
                }).toString()}`}
                fallbackFilename="rekap-data-siswa.pdf"
                label="Unduh Rekap PDF"
              />
              {canCreate ? (
                <button
                  type="button"
                  onClick={() => {
                    setImportFile(null);
                    setImportPreview(null);
                    setImportModalOpen(true);
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Import CSV/XLSX
                </button>
              ) : null}
            </div>
          }
          rowActions={rowActions}
        />
        )}
      </div>

      {/* Create / Edit Slide-Over Sheet */}
      {sheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="student-sheet-title"
          className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs"
          onClick={() => setSheetOpen(false)}
        >
          <div
            className="glass-modal flex h-full w-full max-w-lg flex-col border-l border-[var(--border-default)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-default)] px-6 py-4">
              <div>
                <h2
                  id="student-sheet-title"
                  className="text-lg font-semibold text-[var(--text-primary)]"
                >
                  {editingStudent ? "Edit Data Siswa" : "Tambah Siswa Baru"}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  {editingStudent
                    ? `NIS: ${editingStudent.nis}`
                    : "Akun login SISWA akan dibuat otomatis."}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup form siswa"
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
                    NIS *
                  </label>
                  <input
                    required
                    value={form.nis}
                    onChange={(e) => setForm({ ...form, nis: e.target.value })}
                    className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-primary)]">
                    NISN
                  </label>
                  <input
                    value={form.nisn}
                    onChange={(e) => setForm({ ...form, nisn: e.target.value })}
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
                    Jenis Kelamin *
                  </label>
                  <select
                    value={form.gender}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        gender: e.target.value as "MALE" | "FEMALE",
                      })
                    }
                    className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    <option value="MALE">Laki-laki</option>
                    <option value="FEMALE">Perempuan</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-primary)]">
                    Tahun Masuk *
                  </label>
                  <input
                    type="number"
                    required
                    value={form.entryYear}
                    onChange={(e) =>
                      setForm({ ...form, entryYear: e.target.value })
                    }
                    className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-primary)]">
                    Kelas
                  </label>
                  <select
                    value={form.classRoomId}
                    onChange={(e) =>
                      setForm({ ...form, classRoomId: e.target.value })
                    }
                    className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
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
                  <label className="mb-1 block text-xs font-medium text-[var(--text-primary)]">
                    Status
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        status: e.target.value as StudentItem["status"],
                      })
                    }
                    className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    <option value="ACTIVE">Aktif</option>
                    <option value="GRADUATED">Lulus</option>
                    <option value="TRANSFERRED">Pindah</option>
                    <option value="SUSPENDED">Non-Aktif</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-primary)]">
                    Tempat Lahir
                  </label>
                  <input
                    value={form.birthPlace}
                    onChange={(e) =>
                      setForm({ ...form, birthPlace: e.target.value })
                    }
                    className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-primary)]">
                    Tanggal Lahir
                  </label>
                  <input
                    type="date"
                    value={form.birthDate}
                    onChange={(e) =>
                      setForm({ ...form, birthDate: e.target.value })
                    }
                    className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-primary)]">
                  Telepon Siswa
                </label>
                <input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-primary)]">
                  Alamat
                </label>
                <textarea
                  rows={2}
                  value={form.address}
                  onChange={(e) =>
                    setForm({ ...form, address: e.target.value })
                  }
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              {!editingStudent && (
                <div className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3.5">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    Akun Portal Siswa
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                        Email (Opsional)
                      </label>
                      <input
                        type="email"
                        value={form.email}
                        onChange={(e) =>
                          setForm({ ...form, email: e.target.value })
                        }
                        className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                        Password (Default: NIS)
                      </label>
                      <input
                        type="password"
                        minLength={8}
                        value={form.password}
                        onChange={(e) =>
                          setForm({ ...form, password: e.target.value })
                        }
                        placeholder="Min 8 karakter"
                        className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3.5">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  Data Wali Murid (Opsional)
                </p>
                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={form.guardianRelation}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        guardianRelation: e.target
                          .value as StudentFormState["guardianRelation"],
                      })
                    }
                    className="h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)]"
                  >
                    <option value="FATHER">Ayah</option>
                    <option value="MOTHER">Ibu</option>
                    <option value="GUARDIAN">Wali</option>
                  </select>
                  <input
                    placeholder="Nama Wali"
                    value={form.guardianName}
                    onChange={(e) =>
                      setForm({ ...form, guardianName: e.target.value })
                    }
                    className="col-span-2 h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)]"
                  />
                </div>
                <input
                  placeholder="No. Telepon Wali"
                  value={form.guardianPhone}
                  onChange={(e) =>
                    setForm({ ...form, guardianPhone: e.target.value })
                  }
                  className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)]"
                />
              </div>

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
                  {editingStudent ? "Simpan Perubahan" : "Simpan Siswa"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Import Modal */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border-default)] px-6 py-4">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="h-5 w-5 text-[var(--accent)]" />
                <div>
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    Import Data Siswa (CSV / XLSX)
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Mulai dari preview. Data hanya masuk setelah semua baris valid.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-6">
              <div>
                <input
                  type="file"
                  accept=".csv,.xlsx"
                  onChange={(e) => {
                    const selected = e.target.files?.[0] ?? null;
                    setImportFile(selected);
                    setImportPreview(null);
                  }}
                  className="block w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-2.5 text-sm text-[var(--text-primary)] file:mr-3 file:rounded-md file:border-0 file:bg-[var(--accent)] file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-[var(--accent-foreground)]"
                />
              </div>

              <div className="school-agenda rounded-xl border px-4 py-3">
                <p className="font-semibold">Panduan import</p>
                <p className="mt-1 text-sm text-[var(--agenda-muted)]">Kolom wajib: <span className="font-mono">nis</span>, <span className="font-mono">fullName</span>, <span className="font-mono">gender</span> (MALE/FEMALE), dan <span className="font-mono">entryYear</span>. Jalankan preview untuk menemukan duplikasi atau format yang keliru.</p>
              </div>

              {importPreview && (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-3 text-xs">
                    <span className="rounded-md bg-[var(--bg-subtle)] px-2.5 py-1 font-medium text-[var(--text-primary)]">
                      Total: {importPreview.totalRows}
                    </span>
                    <span className="rounded-md bg-emerald-500/10 px-2.5 py-1 font-medium text-emerald-700 dark:text-emerald-300">
                      Valid: {importPreview.validCount}
                    </span>
                    <span className="rounded-md bg-red-500/10 px-2.5 py-1 font-medium text-red-700 dark:text-red-300">
                      Error: {importPreview.errorCount}
                    </span>
                  </div>

                  <div className="max-h-64 overflow-y-auto rounded-xl border border-[var(--border-default)]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                        <tr>
                          <th className="px-3 py-2">Baris</th>
                          <th className="px-3 py-2">NIS</th>
                          <th className="px-3 py-2">Nama</th>
                          <th className="px-3 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-default)]">
                        {(importPreview.rows ?? []).map((r) => (
                          <tr key={r.rowNumber}>
                            <td className="px-3 py-2 font-mono">
                              #{r.rowNumber}
                            </td>
                            <td className="px-3 py-2 font-mono">{r.nis}</td>
                            <td className="px-3 py-2">{r.fullName}</td>
                            <td className="px-3 py-2">
                              {r.valid ? (
                                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Valid
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                                  <AlertCircle className="h-3.5 w-3.5" />
                                  {r.errors.join("; ")}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--border-default)] px-6 py-4">
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="h-9 rounded-lg border border-[var(--border-default)] px-4 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={!importFile || importMutation.isPending}
                onClick={() => importMutation.mutate(true)}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                Preview (Dry Run)
              </button>
              <button
                type="button"
                disabled={
                  !importFile ||
                  importMutation.isPending ||
                  !importPreview ||
                  importPreview.errorCount > 0 ||
                  importPreview.validCount === 0
                }
                onClick={() => setImportConfirmOpen(true)}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-medium text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {importMutation.isPending && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                Import Sekarang
              </button>
            </div>

            {importConfirmOpen && importPreview && (
              <div role="alertdialog" aria-modal="true" aria-labelledby="import-confirm-title" className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
                <div className="w-full max-w-md rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-xl">
                  <h2 id="import-confirm-title" className="text-xl font-bold text-[var(--text-primary)]">Import data siswa sekarang?</h2>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">{importPreview.validCount} baris valid dari {importPreview.totalRows} akan ditambahkan. Pastikan file yang dipilih dan hasil preview sudah benar.</p>
                  <div className="mt-6 flex justify-end gap-2">
                    <button type="button" onClick={() => setImportConfirmOpen(false)} className="min-h-11 rounded-lg border border-[var(--border-default)] px-4 text-sm font-medium">Periksa lagi</button>
                    <button type="button" disabled={importMutation.isPending} onClick={() => importMutation.mutate(false)} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-foreground)] disabled:opacity-60">
                      {importMutation.isPending && <Loader2 className="size-4 motion-safe:animate-spin" />} Import sekarang
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
