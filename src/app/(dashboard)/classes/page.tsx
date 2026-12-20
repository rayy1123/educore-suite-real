"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Award,
  Building2,
  Edit3,
  Loader2,
  Plus,
  School,
  Search,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { AppShell, useWorkspaceSession } from "@/components/layout/AppShell";
import { PageHeroHeader } from "@/components/layout/PageHeroHeader";
import {
  EmptyState,
  ErrorBanner,
  TableSkeleton,
  toast,
} from "@/components/ui/states";
import { PdfDownloadButton } from "@/components/shared/PdfDownloadButton";
import { cn } from "@/lib/utils";

interface AcademicStructure {
  activeAcademicYear: { id: string; name: string } | null;
  majors: Array<{ id: string; code: string; name: string }>;
}

interface TeacherOption {
  id: string;
  nip: string | null;
  fullName: string;
}

interface StudentOption {
  id: string;
  nis: string;
  fullName: string;
  enrollments?: Array<{
    isActive?: boolean;
    classRoom?: { id: string; name: string } | null;
  }>;
}

interface ClassRoomItem {
  id: string;
  name: string;
  gradeLevel: number;
  majorId: string;
  academicYearId: string;
  homeroomTeacherId: string | null;
  major: { id: string; code: string; name: string } | null;
  academicYear: { id: string; name: string; isActive: boolean } | null;
  homeroomTeacher: { id: string; nip: string | null; fullName: string } | null;
  studentCount: number;
  officerCount?: number;
  officers?: Array<{
    id: string;
    positionCode: string;
    positionTitle: string;
    studentName: string;
  }>;
  teachingAssignmentCount?: number;
  auditIssues?: string[];
  isHomeroom?: boolean;
  isReadOnlyAudit?: boolean;
  officerRole?: {
    id: string;
    classRoomId: string;
    positionCode: string;
    positionTitle: string;
  } | null;
}

interface ClassRoomDetail extends ClassRoomItem {
  students: Array<{
    id: string;
    nis: string;
    nisn: string | null;
    fullName: string;
    gender: string;
    status: string;
  }>;
  officers?: Array<{
    id: string;
    studentId: string;
    positionCode: string;
    positionTitle: string;
    studentName: string;
    studentNis: string;
    notes: string | null;
  }>;
  teachingAssignments?: Array<{
    id: string;
    subjectId: string;
    subjectCode: string;
    subjectName: string;
    teacherId: string;
    teacherName: string;
    teacherNip: string | null;
    schedules: Array<{
      id: string;
      dayOfWeek: number;
      startTime: string;
      endTime: string;
      roomName: string | null;
    }>;
  }>;
  permissions?: {
    canEditClass: boolean;
    canManageEnrollments: boolean;
    canManageOfficers: boolean;
    isReadOnlyAudit: boolean;
    isOfficerView: boolean;
  };
}

const DAY_LABELS: Record<number, string> = {
  1: "Senin",
  2: "Selasa",
  3: "Rabu",
  4: "Kamis",
  5: "Jumat",
  6: "Sabtu",
  7: "Minggu",
};

interface ClassOfficerItem {
  id: string;
  classRoomId: string;
  studentId: string;
  positionCode: string;
  positionTitle: string;
  notes: string | null;
  studentNis: string;
  studentName: string;
}

const OFFICER_POSITION_OPTIONS = [
  { code: "KETUA_KELAS", title: "Ketua Kelas" },
  { code: "WAKIL_KETUA", title: "Wakil Ketua Kelas" },
  { code: "SEKRETARIS", title: "Sekretaris" },
  { code: "BENDAHARA", title: "Bendahara" },
  { code: "KEAMANAN", title: "Seksi Keamanan" },
  { code: "KEBERSIHAN", title: "Seksi Kebersihan" },
  { code: "LAINNYA", title: "Pengurus Lainnya" },
] as const;

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new Error(json?.error?.message ?? "Permintaan gagal diproses");
  }
  return json.data as T;
}

export default function ClassesPage() {
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [gradeFilter, setGradeFilter] = useState<string>("");
  const [majorFilter, setMajorFilter] = useState<string>("");

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassRoomItem | null>(null);
  const [formName, setFormName] = useState("");
  const [formGradeLevel, setFormGradeLevel] = useState<number>(10);
  const [formMajorId, setFormMajorId] = useState("");
  const [formHomeroomId, setFormHomeroomId] = useState("");

  // Manage Enrollments & Wali Kelas modal state
  const [manageClass, setManageClass] = useState<ClassRoomItem | null>(null);
  const [manageHomeroomId, setManageHomeroomId] = useState("");
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(
    new Set(),
  );
  const [studentSearch, setStudentSearch] = useState("");

  // Manage Pengurus Kelas modal state (Wali Kelas / Wakil / Admin)
  const [officerClass, setOfficerClass] = useState<ClassRoomItem | null>(null);
  const [officerStudentId, setOfficerStudentId] = useState("");
  const [officerPositionCode, setOfficerPositionCode] = useState("KETUA_KELAS");
  const [officerPositionTitle, setOfficerPositionTitle] = useState("Ketua Kelas");
  const [officerNotes, setOfficerNotes] = useState("");

  // Detail / Connectivity Inspection Modal
  const [detailClass, setDetailClass] = useState<ClassRoomItem | null>(null);

  const { data: sessionData, isLoading: loadingSession } = useWorkspaceSession();

  const roleCode = sessionData?.data?.roleCode ?? sessionData?.data?.user?.roleCode;
  const currentTeacherId = sessionData?.data?.user?.teacherStaff?.id ?? null;
  const activeClassOfficer = sessionData?.data?.user?.classOfficer ?? null;
  const canViewClasses =
    roleCode === "ADMIN" ||
    roleCode === "STAF_TU" ||
    roleCode === "WAKIL_KEPALA_SEKOLAH" ||
    roleCode === "GURU" ||
    (roleCode === "SISWA" && Boolean(activeClassOfficer));
  const isWakasekReadOnly = roleCode === "WAKIL_KEPALA_SEKOLAH";
  const canManage = roleCode === "ADMIN" || roleCode === "STAF_TU";
  const canManageOfficersForClass = (cls: ClassRoomItem) =>
    roleCode === "ADMIN" ||
    (roleCode === "GURU" &&
      Boolean(currentTeacherId) &&
      cls.homeroomTeacherId === currentTeacherId);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (detailClass) {
        setDetailClass(null);
        return;
      }
      if (officerClass) {
        setOfficerClass(null);
        return;
      }
      if (manageClass) {
        setManageClass(null);
        return;
      }
      if (formOpen) {
        setFormOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [detailClass, officerClass, manageClass, formOpen]);

  const structureQuery = useQuery({
    queryKey: ["academics-structure"],
    enabled:
      roleCode === "ADMIN" ||
      roleCode === "STAF_TU" ||
      roleCode === "WAKIL_KEPALA_SEKOLAH" ||
      roleCode === "GURU",
    queryFn: () => fetchJson<AcademicStructure>("/api/v1/academics/structure"),
  });

  const classesQuery = useQuery({
    queryKey: ["classes-list", gradeFilter, majorFilter, search],
    enabled: canViewClasses,
    queryFn: () => {
      const params = new URLSearchParams();
      if (gradeFilter) params.set("gradeLevel", gradeFilter);
      if (majorFilter) params.set("majorId", majorFilter);
      if (search.trim()) params.set("search", search.trim());
      return fetchJson<ClassRoomItem[]>(`/api/v1/classes?${params.toString()}`);
    },
  });

  const inspectDetailQuery = useQuery({
    queryKey: ["class-detail-inspect", detailClass?.id],
    enabled: Boolean(detailClass?.id),
    queryFn: () =>
      fetchJson<ClassRoomDetail>(`/api/v1/classes/${detailClass!.id}`),
  });

  const teachersQuery = useQuery({
    queryKey: ["teachers-for-classes"],
    enabled: canManage,
    queryFn: () => fetchJson<TeacherOption[]>("/api/v1/teachers?limit=100"),
  });

  const studentsQuery = useQuery({
    queryKey: ["students-for-classes"],
    enabled: Boolean(canManage && manageClass),
    queryFn: () =>
      fetchJson<StudentOption[]>("/api/v1/students?limit=100&status=ACTIVE"),
  });

  const classDetailQuery = useQuery({
    queryKey: ["class-detail", manageClass?.id],
    enabled: Boolean(manageClass?.id),
    queryFn: () =>
      fetchJson<ClassRoomDetail>(`/api/v1/classes/${manageClass!.id}`),
  });

  const officerDetailQuery = useQuery({
    queryKey: ["class-detail-officers", officerClass?.id],
    enabled: Boolean(officerClass?.id),
    queryFn: () =>
      fetchJson<ClassRoomDetail>(`/api/v1/classes/${officerClass!.id}`),
  });

  const classOfficersQuery = useQuery({
    queryKey: ["class-officers", officerClass?.id],
    enabled: Boolean(officerClass?.id),
    queryFn: () =>
      fetchJson<ClassOfficerItem[]>(
        `/api/v1/classes/officers?classRoomId=${encodeURIComponent(officerClass!.id)}`,
      ),
  });

  const saveOfficerMutation = useMutation({
    mutationFn: () =>
      fetchJson<{ id: string }>("/api/v1/classes/officers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classRoomId: officerClass!.id,
          studentId: officerStudentId,
          positionCode: officerPositionCode,
          positionTitle: officerPositionTitle.trim(),
          notes: officerNotes.trim() || null,
        }),
      }),
    onSuccess: () => {
      toast.success("Pengurus kelas berhasil ditetapkan");
      setOfficerStudentId("");
      setOfficerNotes("");
      queryClient.invalidateQueries({ queryKey: ["class-officers"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-class-officers"] });
    },
    onError: (err: Error) => {
      toast.error("Gagal menetapkan pengurus kelas", err.message);
    },
  });

  const deleteOfficerMutation = useMutation({
    mutationFn: (officerId: string) =>
      fetchJson<{ deleted: boolean }>(`/api/v1/classes/officers/${officerId}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      toast.success("Pengurus kelas dihapus");
      queryClient.invalidateQueries({ queryKey: ["class-officers"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-class-officers"] });
    },
    onError: (err: Error) => {
      toast.error("Gagal menghapus pengurus kelas", err.message);
    },
  });

  useEffect(() => {
    if (classDetailQuery.data) {
      setManageHomeroomId(classDetailQuery.data.homeroomTeacherId ?? "");
      setSelectedStudentIds(
        new Set(classDetailQuery.data.students.map((s) => s.id)),
      );
    }
  }, [classDetailQuery.data]);

  const openCreateModal = () => {
    setEditingClass(null);
    setFormName("");
    setFormGradeLevel(10);
    setFormMajorId(structureQuery.data?.majors[0]?.id ?? "");
    setFormHomeroomId("");
    setFormOpen(true);
  };

  const openEditModal = (cls: ClassRoomItem) => {
    setEditingClass(cls);
    setFormName(cls.name);
    setFormGradeLevel(cls.gradeLevel);
    setFormMajorId(cls.majorId);
    setFormHomeroomId(cls.homeroomTeacherId ?? "");
    setFormOpen(true);
  };

  const openManageModal = (cls: ClassRoomItem) => {
    setManageClass(cls);
    setManageHomeroomId(cls.homeroomTeacherId ?? "");
    setSelectedStudentIds(new Set());
    setStudentSearch("");
  };

  const saveClassMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: formName.trim(),
        gradeLevel: formGradeLevel,
        majorId: formMajorId,
        homeroomTeacherId: formHomeroomId || null,
      };
      if (editingClass) {
        return fetchJson<ClassRoomItem>(`/api/v1/classes/${editingClass.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      }
      return fetchJson<ClassRoomItem>("/api/v1/classes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    },
    onSuccess: (saved) => {
      toast.success(
        editingClass ? "Kelas diperbarui" : "Kelas ditambahkan",
        `Kelas ${saved.name} berhasil disimpan.`,
      );
      setFormOpen(false);
      queryClient.invalidateQueries({ queryKey: ["classes-list"] });
      queryClient.invalidateQueries({ queryKey: ["academics-structure"] });
    },
    onError: (err: Error) => {
      toast.error("Gagal menyimpan kelas", err.message);
    },
  });

  const deleteClassMutation = useMutation({
    mutationFn: (id: string) =>
      fetchJson<{ deleted: boolean }>(`/api/v1/classes/${id}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      toast.success("Kelas dihapus");
      queryClient.invalidateQueries({ queryKey: ["classes-list"] });
      queryClient.invalidateQueries({ queryKey: ["academics-structure"] });
    },
    onError: (err: Error) => {
      toast.error("Gagal menghapus kelas", err.message);
    },
  });

  const saveEnrollmentsMutation = useMutation({
    mutationFn: () =>
      fetchJson<ClassRoomDetail>(
        `/api/v1/classes/${manageClass!.id}/enrollments`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            homeroomTeacherId: manageHomeroomId || null,
            studentIds: Array.from(selectedStudentIds),
          }),
        },
      ),
    onSuccess: (updated) => {
      toast.success(
        "Penempatan kelas disimpan",
        `${updated.name}: ${updated.studentCount} siswa aktif.`,
      );
      setManageClass(null);
      queryClient.invalidateQueries({ queryKey: ["classes-list"] });
      queryClient.invalidateQueries({ queryKey: ["students-for-classes"] });
      queryClient.invalidateQueries({ queryKey: ["class-detail"] });
    },
    onError: (err: Error) => {
      toast.error("Gagal menyimpan penempatan", err.message);
    },
  });

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    const list = studentsQuery.data ?? [];
    if (!q) return list;
    return list.filter(
      (s) =>
        s.fullName.toLowerCase().includes(q) || s.nis.toLowerCase().includes(q),
    );
  }, [studentsQuery.data, studentSearch]);

  const toggleStudent = (studentId: string) => {
    setSelectedStudentIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) {
        next.delete(studentId);
      } else {
        next.add(studentId);
      }
      return next;
    });
  };

  return (
    <AppShell
      breadcrumbs={[
        { label: "Data Master" },
        { label: "Manajemen Kelas" },
      ]}
    >
      <div className="mx-auto max-w-[96rem] space-y-6">
        <PageHeroHeader
          icon={School}
          eyebrow="Akademik & Kesiswaan"
          title="Manajemen Kelas & Rombel"
          description={`Kelola rombongan belajar, jurusan, wali kelas, dan penempatan siswa${
            structureQuery.data?.activeAcademicYear
              ? ` — Tahun Ajaran ${structureQuery.data.activeAcademicYear.name}`
              : ""
          }`}
          actions={
            canManage ? (
              <button
                type="button"
                onClick={openCreateModal}
                className="btn-primary"
              >
                <Plus className="h-4 w-4" />
                Tambah Kelas
              </button>
            ) : undefined
          }
        />

        {/* Role Context & Light Audit Banner */}
        {isWakasekReadOnly && (
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-200">
            <strong className="font-semibold">Mode Audit Ringan (Read-Only) — Wakil Bidang Kurikulum:</strong>{" "}
            Anda dapat meninjau relasi wali kelas, pengurus kelas, guru pengampu mapel, dan jadwal mengajar seluruh rombel, tanpa mengubah struktur kelas maupun siswa.
          </div>
        )}
        {roleCode === "SISWA" && activeClassOfficer && (
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-800 dark:text-emerald-200">
            <strong className="font-semibold">Otoritas Pengurus Kelas ({activeClassOfficer.positionTitle}):</strong>{" "}
            Anda melihat informasi rombongan belajar, struktur pengurus, guru mata pelajaran, serta jadwal kelas{" "}
            <span className="font-semibold">{activeClassOfficer.classRoomName}</span>.
          </div>
        )}

        {/* Filter Bar */}
        <div className="glass-panel grid grid-cols-1 gap-3 rounded-2xl p-4 md:grid-cols-4">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama kelas, contoh: X RPL 1..."
              className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] py-2 pl-9 pr-3 text-sm text-[var(--text-primary)]"
            />
          </div>
          <select
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value)}
            className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
          >
            <option value="">Semua Tingkat</option>
            <option value="10">Kelas X (10)</option>
            <option value="11">Kelas XI (11)</option>
            <option value="12">Kelas XII (12)</option>
          </select>
          <select
            value={majorFilter}
            onChange={(e) => setMajorFilter(e.target.value)}
            className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
          >
            <option value="">Semua Jurusan</option>
            {(structureQuery.data?.majors ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.code} — {m.name}
              </option>
            ))}
          </select>
        </div>

        {/* Classes Table / List */}
        {loadingSession ? (
          <TableSkeleton rows={5} columns={5} />
        ) : roleCode && !canViewClasses ? (
          <ErrorBanner
            title="Akses Terbatas"
            message="Halaman Manajemen Kelas hanya dapat diakses oleh Administrator, Staf TU, Wakil Kurikulum (audit), Guru/Wali Kelas, dan Pengurus Kelas aktif."
          />
        ) : classesQuery.isLoading ? (
          <TableSkeleton rows={5} columns={5} />
        ) : classesQuery.isError ? (
          <ErrorBanner
            message={classesQuery.error.message}
            onRetry={() => classesQuery.refetch()}
          />
        ) : !classesQuery.data?.length ? (
          <EmptyState
            icon={<Building2 className="h-6 w-6" />}
            title="Belum ada data kelas"
            description="Tambahkan rombongan belajar baru untuk tahun ajaran aktif."
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-xs uppercase text-[var(--text-secondary)]">
                <tr>
                  <th className="px-4 py-3">Nama Kelas</th>
                  <th className="px-4 py-3">Tingkat</th>
                  <th className="px-4 py-3">Jurusan</th>
                  <th className="px-4 py-3">Wali Kelas & Pengurus</th>
                  <th className="px-4 py-3 text-center">Siswa / Mapel</th>
                  <th className="px-4 py-3">Audit Konektivitas</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {classesQuery.data.map((cls) => (
                  <tr key={cls.id} className="hover:bg-[var(--bg-subtle)]/40">
                    <td className="px-4 py-3 font-semibold text-[var(--text-primary)]">
                      {cls.name}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[var(--text-secondary)]">
                      Kelas {cls.gradeLevel}
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--accent)]">
                        {cls.major?.code ?? "-"}
                      </span>
                      <span className="ml-2 hidden text-xs text-[var(--text-secondary)] xl:inline">
                        {cls.major?.name ?? ""}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[var(--text-primary)]">
                      {cls.homeroomTeacher ? (
                        <div className="flex items-center gap-1.5">
                          <UserCheck className="h-3.5 w-3.5 text-[#10B981]" />
                          <span>{cls.homeroomTeacher.fullName}</span>
                        </div>
                      ) : (
                        <span className="text-xs italic text-[var(--text-muted)]">
                          Belum ditetapkan
                        </span>
                      )}
                      {cls.officers && cls.officers.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {cls.officers.slice(0, 2).map((o) => (
                            <span
                              key={o.id}
                              className="rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
                            >
                              {o.positionTitle}: {o.studentName}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <div className="inline-flex flex-col items-center gap-1">
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                          <Users className="h-3 w-3 text-[var(--text-secondary)]" />
                          {cls.studentCount} siswa
                        </span>
                        <span className="text-[11px] text-[var(--text-secondary)]">
                          {cls.teachingAssignmentCount ?? 0} mapel
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {!cls.auditIssues || cls.auditIssues.length === 0 ? (
                        <span className="inline-flex items-center rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          Terhubung Lengkap
                        </span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {cls.auditIssues.map((issue) => (
                            <span
                              key={issue}
                              className="inline-flex rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-200"
                            >
                              {issue}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDetailClass(cls)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)]"
                        >
                          <School className="h-3.5 w-3.5" />
                          Detail & Jadwal
                        </button>
                        <PdfDownloadButton
                          url={`/api/v1/classes/${cls.id}/pdf`}
                          fallbackFilename={`daftar-kelas-${cls.name.toLowerCase().replace(/\s+/g, "-")}.pdf`}
                          label="PDF"
                          variant="compact"
                        />
                        {canManageOfficersForClass(cls) && (
                          <button
                            type="button"
                            onClick={() => {
                              setOfficerClass(cls);
                              setOfficerStudentId("");
                              setOfficerPositionCode("KETUA_KELAS");
                              setOfficerPositionTitle("Ketua Kelas");
                              setOfficerNotes("");
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                          >
                            <Award className="h-3.5 w-3.5" />
                            Pengurus Kelas
                          </button>
                        )}
                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => openManageModal(cls)}
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)]"
                            >
                              <Users className="h-3.5 w-3.5" />
                              Siswa & Walas
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(cls)}
                              className="rounded-lg border border-[var(--border-default)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              title="Edit kelas"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={deleteClassMutation.isPending}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Hapus kelas ${cls.name}? Pastikan kelas tidak memiliki siswa aktif.`,
                                  )
                                ) {
                                  deleteClassMutation.mutate(cls.id);
                                }
                              }}
                              className="rounded-lg border border-[var(--border-default)] p-1.5 text-red-500 hover:bg-red-500/10 disabled:opacity-50"
                              title="Hapus kelas"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Class Modal */}
      {formOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="class-form-modal-title"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onClick={() => setFormOpen(false)}
        >
          <div
            className="glass-modal w-full max-w-md rounded-2xl border border-[var(--border-default)] p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2
                id="class-form-modal-title"
                className="font-display text-lg font-bold text-[var(--text-primary)]"
              >
                {editingClass ? "Edit Kelas" : "Tambah Kelas Baru"}
              </h2>
              <button
                type="button"
                aria-label="Tutup modal form kelas"
                onClick={() => setFormOpen(false)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              className="mt-4 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                saveClassMutation.mutate();
              }}
            >
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Nama Kelas
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Contoh: XII RPL 1"
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Tingkat
                  </label>
                  <select
                    value={formGradeLevel}
                    onChange={(e) => setFormGradeLevel(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  >
                    <option value={10}>Kelas 10 (X)</option>
                    <option value={11}>Kelas 11 (XI)</option>
                    <option value={12}>Kelas 12 (XII)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Jurusan
                  </label>
                  <select
                    required
                    value={formMajorId}
                    onChange={(e) => setFormMajorId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  >
                    {(structureQuery.data?.majors ?? []).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} — {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Wali Kelas (Opsional)
                </label>
                <select
                  value={formHomeroomId}
                  onChange={(e) => setFormHomeroomId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  <option value="">-- Belum ditentukan --</option>
                  {(teachersQuery.data ?? []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm font-medium text-[var(--text-secondary)]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saveClassMutation.isPending}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {saveClassMutation.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manage Students & Wali Kelas Modal */}
      {manageClass && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="manage-class-modal-title"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onClick={() => setManageClass(null)}
        >
          <div
            className="glass-modal flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-[var(--border-default)] p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h2
                  id="manage-class-modal-title"
                  className="font-display text-lg font-bold text-[var(--text-primary)]"
                >
                  Atur Siswa & Wali Kelas — {manageClass.name}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Pilih Wali Kelas dan centang siswa yang ditempatkan di kelas ini.
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup modal siswa dan wali kelas"
                onClick={() => setManageClass(null)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4 overflow-y-auto pr-1">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Wali Kelas
                </label>
                <select
                  value={manageHomeroomId}
                  onChange={(e) => setManageHomeroomId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  <option value="">-- Belum ditentukan --</option>
                  {(teachersQuery.data ?? []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Daftar Siswa ({selectedStudentIds.size} dipilih)
                  </label>
                  <div className="relative w-64">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      type="text"
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      placeholder="Cari nama atau NIS..."
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-primary)]"
                    />
                  </div>
                </div>

                {classDetailQuery.isLoading || studentsQuery.isLoading ? (
                  <div className="mt-2 py-6 text-center text-xs text-[var(--text-secondary)]">
                    Memuat daftar siswa...
                  </div>
                ) : (
                  <div className="mt-2 max-h-72 divide-y divide-[var(--border-default)] overflow-y-auto rounded-lg border border-[var(--border-default)]">
                    {filteredStudents.map((st) => {
                      const checked = selectedStudentIds.has(st.id);
                      const currentClass =
                        st.enrollments?.find((e) => e.isActive !== false)
                          ?.classRoom ?? null;
                      return (
                        <label
                          key={st.id}
                          className={cn(
                            "flex cursor-pointer items-center justify-between px-3 py-2 text-sm hover:bg-[var(--bg-subtle)]/50",
                            checked && "bg-[var(--accent-soft)]/30",
                          )}
                        >
                          <div className="flex items-center gap-3">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleStudent(st.id)}
                              className="h-4 w-4 rounded border-[var(--border-default)] accent-[var(--accent)]"
                            />
                            <div>
                              <p className="font-medium text-[var(--text-primary)]">
                                {st.fullName}
                              </p>
                              <p className="font-mono text-xs text-[var(--text-secondary)]">
                                NIS: {st.nis}
                              </p>
                            </div>
                          </div>
                          {currentClass && (
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5 text-[11px] font-medium",
                                currentClass.id === manageClass.id
                                  ? "bg-emerald-500/10 text-[#10B981]"
                                  : "bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
                              )}
                            >
                              {currentClass.name}
                            </span>
                          )}
                        </label>
                      );
                    })}
                    {filteredStudents.length === 0 && (
                      <div className="p-4 text-center text-xs text-[var(--text-secondary)]">
                        Tidak ada siswa yang cocok dengan pencarian.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-[var(--border-default)] pt-4">
              <button
                type="button"
                onClick={() => setManageClass(null)}
                className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm font-medium text-[var(--text-secondary)]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={saveEnrollmentsMutation.isPending}
                onClick={() => saveEnrollmentsMutation.mutate()}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {saveEnrollmentsMutation.isPending && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                Simpan Penempatan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manage Class Officers Modal (Ketua Kelas & Pengurus Kelas) */}
      {officerClass && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="class-officers-modal-title"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onClick={() => setOfficerClass(null)}
        >
          <div
            className="glass-modal flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-[var(--border-default)] p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-3">
              <div>
                <h2
                  id="class-officers-modal-title"
                  className="font-display text-lg font-bold text-[var(--text-primary)]"
                >
                  Ketua & Pengurus Kelas — {officerClass.name}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Susunan pengurus kelas ini akan langsung tampil pada dashboard guru dan pimpinan sekolah.
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup modal pengurus kelas"
                onClick={() => setOfficerClass(null)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-5 overflow-y-auto pr-1">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  saveOfficerMutation.mutate();
                }}
                className="grid grid-cols-1 gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-4 sm:grid-cols-2"
              >
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Pilih Siswa
                  </label>
                  <select
                    required
                    value={officerStudentId}
                    onChange={(e) => setOfficerStudentId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  >
                    <option value="">-- Pilih Siswa di {officerClass.name} --</option>
                    {(officerDetailQuery.data?.students ?? []).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.fullName} (NIS: {s.nis})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Jabatan Struktur Kelas
                  </label>
                  <select
                    value={officerPositionCode}
                    onChange={(e) => {
                      const code = e.target.value;
                      setOfficerPositionCode(code);
                      const preset = OFFICER_POSITION_OPTIONS.find((p) => p.code === code);
                      if (preset && code !== "LAINNYA") {
                        setOfficerPositionTitle(preset.title);
                      }
                    }}
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  >
                    {OFFICER_POSITION_OPTIONS.map((p) => (
                      <option key={p.code} value={p.code}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Nama Jabatan Ditampilkan
                  </label>
                  <input
                    type="text"
                    required
                    value={officerPositionTitle}
                    onChange={(e) => setOfficerPositionTitle(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Catatan / Tugas (Opsional)
                  </label>
                  <input
                    type="text"
                    value={officerNotes}
                    onChange={(e) => setOfficerNotes(e.target.value)}
                    placeholder="Contoh: Koordinator apel & presensi"
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                </div>

                <div className="sm:col-span-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={saveOfficerMutation.isPending || !officerStudentId}
                    className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-foreground)] hover:opacity-90 disabled:opacity-50"
                  >
                    {saveOfficerMutation.isPending && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    Simpan Pengurus Kelas
                  </button>
                </div>
              </form>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                  Daftar Pengurus Aktif ({classOfficersQuery.data?.length ?? 0})
                </h3>
                {classOfficersQuery.isLoading ? (
                  <div className="py-4 text-xs text-[var(--text-secondary)]">
                    Memuat susunan pengurus kelas...
                  </div>
                ) : !classOfficersQuery.data?.length ? (
                  <p className="mt-2 rounded-lg border border-dashed border-[var(--border-default)] p-4 text-center text-xs text-[var(--text-secondary)]">
                    Belum ada ketua kelas atau pengurus yang ditetapkan.
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-[var(--border-default)] rounded-xl border border-[var(--border-default)]">
                    {classOfficersQuery.data.map((off) => (
                      <li
                        key={off.id}
                        className="flex items-center justify-between gap-3 px-4 py-3"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5 text-[10px] font-bold",
                                off.positionCode === "KETUA_KELAS"
                                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                  : "bg-[var(--accent-soft)] text-[var(--accent)]",
                              )}
                            >
                              {off.positionTitle}
                            </span>
                            <span className="text-sm font-semibold text-[var(--text-primary)]">
                              {off.studentName}
                            </span>
                            <span className="font-mono text-xs text-[var(--text-secondary)]">
                              ({off.studentNis})
                            </span>
                          </div>
                          {off.notes && (
                            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                              {off.notes}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={deleteOfficerMutation.isPending}
                          onClick={() => deleteOfficerMutation.mutate(off.id)}
                          className="rounded-lg border border-[var(--border-default)] p-1.5 text-red-500 hover:bg-red-500/10 disabled:opacity-50"
                          title="Hapus jabatan"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Detail & Connectivity Inspection Modal */}
      {detailClass && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="detail-class-title"
        >
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--border-default)] px-5 py-4">
              <div>
                <h2
                  id="detail-class-title"
                  className="font-display text-lg font-bold text-[var(--text-primary)]"
                >
                  Konektivitas & Audit Kelas — {detailClass.name}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Wali Kelas: {detailClass.homeroomTeacher?.fullName ?? "Belum ditetapkan"} •{" "}
                  Jurusan {detailClass.major?.code ?? "-"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailClass(null)}
                className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                aria-label="Tutup detail kelas"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              {inspectDetailQuery.isLoading ? (
                <div className="py-8 text-center text-sm text-[var(--text-secondary)]">
                  Memuat relasi kelas, pengurus, guru pengampu, dan jadwal...
                </div>
              ) : inspectDetailQuery.isError ? (
                <ErrorBanner message={inspectDetailQuery.error.message} />
              ) : inspectDetailQuery.data ? (
                <>
                  {/* Audit Status */}
                  <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                      Status Kelengkapan & Konektivitas
                    </h3>
                    {inspectDetailQuery.data.auditIssues?.length ? (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {inspectDetailQuery.data.auditIssues.map((issue) => (
                          <span
                            key={issue}
                            className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-200"
                          >
                            {issue}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                        Semua relasi kelas (Wali Kelas, Siswa, Ketua Kelas, Guru Mapel & Jadwal) telah terhubung lengkap.
                      </p>
                    )}
                  </div>

                  {/* Pengurus Kelas */}
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                      Pengurus Kelas ({inspectDetailQuery.data.officers?.length ?? 0})
                    </h3>
                    {!inspectDetailQuery.data.officers?.length ? (
                      <p className="mt-2 text-xs text-[var(--text-muted)]">
                        Belum ada pengurus kelas ditetapkan oleh Wali Kelas.
                      </p>
                    ) : (
                      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {inspectDetailQuery.data.officers.map((off) => (
                          <div
                            key={off.id}
                            className="flex items-center justify-between rounded-xl border border-[var(--border-default)] px-3 py-2 text-xs"
                          >
                            <div>
                              <span className="font-semibold text-[var(--accent)]">
                                {off.positionTitle}
                              </span>
                              <p className="font-medium text-[var(--text-primary)]">
                                {off.studentName}
                              </p>
                            </div>
                            <span className="font-mono text-[var(--text-secondary)]">
                              {off.studentNis}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Guru Mapel & Jadwal Mengajar */}
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                      Guru Pengampu & Jadwal Pelajaran ({inspectDetailQuery.data.teachingAssignments?.length ?? 0})
                    </h3>
                    {!inspectDetailQuery.data.teachingAssignments?.length ? (
                      <p className="mt-2 text-xs text-[var(--text-muted)]">
                        Belum ada penugasan guru mata pelajaran untuk kelas ini.
                      </p>
                    ) : (
                      <div className="mt-2 space-y-2">
                        {inspectDetailQuery.data.teachingAssignments.map((ta) => (
                          <div
                            key={ta.id}
                            className="rounded-xl border border-[var(--border-default)] px-3.5 py-2.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-[var(--text-primary)]">
                                [{ta.subjectCode}] {ta.subjectName}
                              </span>
                              <span className="text-[var(--text-secondary)]">
                                Pengampu: <strong>{ta.teacherName}</strong>
                              </span>
                            </div>
                            {ta.schedules.length > 0 ? (
                              <div className="mt-1.5 flex flex-wrap gap-1.5">
                                {ta.schedules.map((sch) => (
                                  <span
                                    key={sch.id}
                                    className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]"
                                  >
                                    {DAY_LABELS[sch.dayOfWeek] ?? `Hari ${sch.dayOfWeek}`} • {sch.startTime}-{sch.endTime}
                                    {sch.roomName ? ` (${sch.roomName})` : ""}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <p className="mt-1 text-[11px] italic text-amber-600 dark:text-amber-300">
                                Belum ada slot jam mengajar.
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Anggota Siswa */}
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                      Daftar Siswa Aktif ({inspectDetailQuery.data.students.length})
                    </h3>
                    <div className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-[var(--border-default)]">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                          <tr>
                            <th className="px-3 py-2">NIS</th>
                            <th className="px-3 py-2">Nama Lengkap</th>
                            <th className="px-3 py-2">L/P</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-default)]">
                          {inspectDetailQuery.data.students.map((stu) => (
                            <tr key={stu.id}>
                              <td className="px-3 py-1.5 font-mono">{stu.nis}</td>
                              <td className="px-3 py-1.5 font-medium">{stu.fullName}</td>
                              <td className="px-3 py-1.5">{stu.gender}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
