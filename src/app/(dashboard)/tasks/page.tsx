"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Ban,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Link2,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Upload,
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
import { cn } from "@/lib/utils";

interface TaskMaterialItem {
  id: string;
  kind: "FILE" | "LINK";
  title: string;
  url: string;
  mimeType?: string | null;
  size?: number | null;
  fileName?: string | null;
}

interface SubmissionAttachmentItem {
  id: string;
  kind: "PHOTO" | "PDF" | "FILE" | "LINK";
  title: string;
  url: string;
  mimeType?: string | null;
  size?: number | null;
  fileName?: string | null;
}

interface StudentSubmissionItem {
  id: string;
  notes: string | null;
  attachments: SubmissionAttachmentItem[];
  submittedAt: string;
  isLate: boolean;
  status: "DRAFT" | "SUBMITTED" | "LATE" | "REJECTED" | "GRADED";
  score: number | null;
  teacherFeedback: string | null;
  gradedAt: string | null;
}

interface StudentTaskRow {
  id: string;
  title: string;
  description: string | null;
  classRoomId: string;
  className: string;
  subjectId: string | null;
  subjectName: string;
  teacherName: string;
  createdByUserId: string;
  dueAt: string;
  allowLateSubmission: boolean;
  status: "OPEN" | "CLOSED";
  materials: TaskMaterialItem[];
  createdAt: string;
  canManage: boolean;
  mySubmission: StudentSubmissionItem | null;
  stats: {
    totalStudents: number;
    submittedCount: number;
    lateCount: number;
    gradedCount: number;
    rejectedCount?: number;
    pendingReviewCount?: number;
  } | null;
}

interface TasksMeta {
  canCreate: boolean;
  classRooms: Array<{ id: string; name: string; gradeLevel: number }>;
  subjects: Array<{ id: string; code: string; name: string }>;
  myTeachingAssignments: Array<{
    id: string;
    classRoomId: string;
    subjectId: string;
    className: string;
    subjectName: string;
  }>;
}

interface TaskRosterSubmission {
  studentId: string;
  nis: string;
  fullName: string;
  submission: StudentSubmissionItem | null;
}

interface TaskDetailPayload {
  task: StudentTaskRow;
  mySubmission: StudentSubmissionItem | null;
  submissions: TaskRosterSubmission[] | null;
}

function toWibDatetimeLocal(isoString?: string): string {
  const date = isoString ? new Date(isoString) : new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  const wibMs = date.getTime() + 7 * 60 * 60 * 1000;
  return new Date(wibMs).toISOString().slice(0, 16);
}

function fromWibDatetimeLocal(localValue: string): string {
  return new Date(`${localValue}:00+07:00`).toISOString();
}

function formatWibDateTime(iso: string): string {
  try {
    return (
      new Intl.DateTimeFormat("id-ID", {
        timeZone: "Asia/Jakarta",
        weekday: "short",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(iso)) + " WIB"
    );
  } catch {
    return iso;
  }
}

function getDeadlineState(dueAt: string): {
  label: string;
  badgeClass: string;
  isPast: boolean;
} {
  const diffMs = new Date(dueAt).getTime() - Date.now();
  if (diffMs < 0) {
    return {
      label: "Melewati Tenggat",
      badgeClass: "bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30",
      isPast: true,
    };
  }
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  if (hours < 24) {
    return {
      label: hours <= 1 ? "Kurang dari 1 jam lagi" : `Sisa ${hours} jam`,
      badgeClass:
        "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
      isPast: false,
    };
  }
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  return {
    label: `Sisa ${days} hari`,
    badgeClass:
      "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
    isPast: false,
  };
}

async function uploadFileToEducore(
  file: File,
  folder: "task-materials" | "task-submissions",
): Promise<{
  id: string;
  url: string;
  mimeType: string;
  size: number;
  isImage: boolean;
}> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("folder", folder);

  const res = await fetch("/api/v1/files/upload", {
    method: "POST",
    body: formData,
  });
  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new Error(json?.error?.message ?? `Gagal mengunggah ${file.name}`);
  }
  return json.data;
}

function renderAttachmentIcon(kindOrMime?: string | null) {
  const val = (kindOrMime ?? "").toLowerCase();
  if (val.includes("photo") || val.startsWith("image/")) {
    return <ImageIcon className="h-3.5 w-3.5 text-sky-500" />;
  }
  if (val.includes("sheet") || val.includes("excel") || val.includes("csv")) {
    return <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />;
  }
  if (val === "link") {
    return <Link2 className="h-3.5 w-3.5 text-[var(--accent)]" />;
  }
  return <FileText className="h-3.5 w-3.5 text-amber-600" />;
}

export default function TasksPage() {
  return (
    <AppShell>
      <TasksContent />
    </AppShell>
  );
}

function TasksContent() {
  const session = useWorkspaceSession();
  const queryClient = useQueryClient();
  const roleCode = session.data?.data?.user?.roleCode;
  const isSiswa = roleCode === "SISWA";
  const canCreate =
    roleCode === "GURU" ||
    roleCode === "WAKIL_KEPALA_SEKOLAH" ||
    roleCode === "ADMIN";

  const [search, setSearch] = useState("");
  const [filterClassId, setFilterClassId] = useState("");
  const [filterStatus, setFilterStatus] = useState<"" | "OPEN" | "CLOSED">("");
  const [studentFilter, setStudentFilter] = useState<
    "ALL" | "PENDING" | "SUBMITTED" | "REJECTED" | "GRADED"
  >("ALL");

  // Create / Edit Task modal state
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [classRoomId, setClassRoomId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [dueLocal, setDueLocal] = useState(() => toWibDatetimeLocal());
  const [allowLateSubmission, setAllowLateSubmission] = useState(true);
  const [taskStatus, setTaskStatus] = useState<"OPEN" | "CLOSED">("OPEN");
  const [materials, setMaterials] = useState<TaskMaterialItem[]>([]);
  const [materialUploading, setMaterialUploading] = useState(false);
  const [newMaterialLinkTitle, setNewMaterialLinkTitle] = useState("");
  const [newMaterialLinkUrl, setNewMaterialLinkUrl] = useState("");

  // Detail & Submission / Grading modal state
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [subNotes, setSubNotes] = useState("");
  const [subAttachments, setSubAttachments] = useState<SubmissionAttachmentItem[]>([]);
  const [subUploading, setSubUploading] = useState(false);
  const [newSubLinkTitle, setNewSubLinkTitle] = useState("");
  const [newSubLinkUrl, setNewSubLinkUrl] = useState("");
  const [gradeDrafts, setGradeDrafts] = useState<
    Record<string, { score: string; feedback: string }>
  >({});

  const metaQuery = useQuery<TasksMeta>({
    queryKey: ["tasks-meta", roleCode],
    queryFn: async () => {
      const res = await fetch("/api/v1/tasks/meta");
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal memuat metadata tugas");
      }
      return json.data;
    },
    enabled: Boolean(session.data?.data?.user?.id),
  });

  const tasksQuery = useQuery<StudentTaskRow[]>({
    queryKey: ["student-tasks", filterClassId, filterStatus],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filterClassId) params.set("classRoomId", filterClassId);
      if (filterStatus) params.set("status", filterStatus);
      const res = await fetch(`/api/v1/tasks?${params.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal memuat daftar tugas");
      }
      return json.data ?? [];
    },
    enabled: Boolean(session.data?.data?.user?.id),
  });

  const detailQuery = useQuery<TaskDetailPayload>({
    queryKey: ["student-task-detail", activeTaskId],
    queryFn: async () => {
      const res = await fetch(`/api/v1/tasks/${activeTaskId}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal memuat detail tugas");
      }
      const payload = json.data as TaskDetailPayload;
      if (payload.mySubmission) {
        setSubNotes(payload.mySubmission.notes ?? "");
        setSubAttachments(payload.mySubmission.attachments ?? []);
      } else {
        setSubNotes("");
        setSubAttachments([]);
      }
      if (payload.submissions) {
        const nextDrafts: Record<string, { score: string; feedback: string }> = {};
        for (const item of payload.submissions) {
          if (item.submission) {
            nextDrafts[item.submission.id] = {
              score:
                item.submission.score !== null && item.submission.score !== undefined
                  ? String(item.submission.score)
                  : "",
              feedback: item.submission.teacherFeedback ?? "",
            };
          }
        }
        setGradeDrafts(nextDrafts);
      }
      return payload;
    },
    enabled: Boolean(activeTaskId),
  });

  const openCreateModal = () => {
    setEditingTaskId(null);
    setTitle("");
    setDescription("");
    const firstMeta = metaQuery.data;
    const defaultAssign = firstMeta?.myTeachingAssignments[0];
    setClassRoomId(
      defaultAssign?.classRoomId ?? firstMeta?.classRooms[0]?.id ?? "",
    );
    setSubjectId(defaultAssign?.subjectId ?? "");
    setDueLocal(toWibDatetimeLocal());
    setAllowLateSubmission(true);
    setTaskStatus("OPEN");
    setMaterials([]);
    setNewMaterialLinkTitle("");
    setNewMaterialLinkUrl("");
    setShowTaskModal(true);
  };

  const openEditModal = (t: StudentTaskRow) => {
    setEditingTaskId(t.id);
    setTitle(t.title);
    setDescription(t.description ?? "");
    setClassRoomId(t.classRoomId);
    setSubjectId(t.subjectId ?? "");
    setDueLocal(toWibDatetimeLocal(t.dueAt));
    setAllowLateSubmission(t.allowLateSubmission);
    setTaskStatus(t.status);
    setMaterials(t.materials ?? []);
    setNewMaterialLinkTitle("");
    setNewMaterialLinkUrl("");
    setShowTaskModal(true);
  };

  const saveTaskMutation = useMutation({
    mutationFn: async () => {
      const isEdit = Boolean(editingTaskId);
      const url = isEdit ? `/api/v1/tasks/${editingTaskId}` : "/api/v1/tasks";
      const payload = {
        title: title.trim(),
        description: description.trim() || null,
        classRoomId,
        subjectId: subjectId || null,
        dueAt: fromWibDatetimeLocal(dueLocal),
        allowLateSubmission,
        materials,
        ...(isEdit ? { status: taskStatus } : {}),
      };
      const res = await fetch(url, {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal menyimpan tugas");
      }
      return { isEdit, data: json.data };
    },
    onSuccess: ({ isEdit }) => {
      toast.success(
        isEdit
          ? "Perubahan tugas berhasil disimpan"
          : "Tugas baru berhasil diterbitkan & notifikasi dikirim ke siswa",
      );
      setShowTaskModal(false);
      setEditingTaskId(null);
      queryClient.invalidateQueries({ queryKey: ["student-tasks"] });
      if (activeTaskId) {
        queryClient.invalidateQueries({ queryKey: ["student-task-detail", activeTaskId] });
      }
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteTaskMutation = useMutation({
    mutationFn: async (taskId: string) => {
      const res = await fetch(`/api/v1/tasks/${taskId}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal menghapus tugas");
      }
      return json;
    },
    onSuccess: () => {
      toast.success("Tugas siswa berhasil dihapus");
      if (activeTaskId) setActiveTaskId(null);
      queryClient.invalidateQueries({ queryKey: ["student-tasks"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const toggleStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: "OPEN" | "CLOSED" }) => {
      const res = await fetch(`/api/v1/tasks/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal mengubah status tugas");
      }
      return json;
    },
    onSuccess: (_, vars) => {
      toast.success(
        vars.status === "CLOSED"
          ? "Tugas ditutup dari pengumpulan baru"
          : "Tugas dibuka kembali",
      );
      queryClient.invalidateQueries({ queryKey: ["student-tasks"] });
      if (activeTaskId) {
        queryClient.invalidateQueries({ queryKey: ["student-task-detail", activeTaskId] });
      }
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const submitAnswerMutation = useMutation({
    mutationFn: async () => {
      if (!activeTaskId) throw new Error("Tugas belum dipilih");
      const res = await fetch(`/api/v1/tasks/${activeTaskId}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          notes: subNotes.trim() || null,
          attachments: subAttachments,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal mengumpulkan tugas");
      }
      return json.data;
    },
    onSuccess: (res) => {
      toast.success(
        res?.isLate
          ? "Tugas dikumpulkan (tercatat terlambat melewati tenggat)"
          : "Jawaban tugas berhasil dikumpulkan!",
      );
      queryClient.invalidateQueries({ queryKey: ["student-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["student-task-detail", activeTaskId] });
      queryClient.invalidateQueries({ queryKey: ["teacher-dashboard-submissions"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const cancelSubmissionMutation = useMutation({
    mutationFn: async () => {
      if (!activeTaskId) throw new Error("Tugas belum dipilih");
      const res = await fetch(`/api/v1/tasks/${activeTaskId}/submit`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal membatalkan pengiriman tugas");
      }
      return json.data;
    },
    onSuccess: () => {
      toast.success(
        "Pengiriman dibatalkan sementara. Lampiran & catatan Anda tetap tersimpan untuk dicek kembali.",
      );
      queryClient.invalidateQueries({ queryKey: ["student-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["student-task-detail", activeTaskId] });
      queryClient.invalidateQueries({ queryKey: ["teacher-dashboard-submissions"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const gradeSubmissionMutation = useMutation({
    mutationFn: async ({
      taskId,
      submissionId,
      decision,
      score,
      teacherFeedback,
    }: {
      taskId: string;
      submissionId: string;
      decision: "GRADED" | "REJECTED";
      score?: number | null;
      teacherFeedback: string;
    }) => {
      const res = await fetch(
        `/api/v1/tasks/${taskId}/submissions/${submissionId}/grade`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision,
            ...(decision === "GRADED" ? { score } : { score: null }),
            teacherFeedback: teacherFeedback.trim() || null,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal menyimpan pemeriksaan tugas");
      }
      return { decision, data: json.data };
    },
    onSuccess: ({ decision }) => {
      toast.success(
        decision === "REJECTED"
          ? "Tugas ditolak & siswa mendapat notifikasi perbaikan."
          : "Nilai & catatan guru berhasil disimpan",
      );
      queryClient.invalidateQueries({ queryKey: ["student-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["student-task-detail", activeTaskId] });
      queryClient.invalidateQueries({ queryKey: ["teacher-dashboard-submissions"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const handleMaterialFilesUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setMaterialUploading(true);
    try {
      const uploaded: TaskMaterialItem[] = [];
      for (const f of Array.from(files)) {
        const res = await uploadFileToEducore(f, "task-materials");
        uploaded.push({
          id: res.id,
          kind: "FILE",
          title: f.name,
          url: res.url,
          mimeType: res.mimeType,
          size: res.size,
          fileName: f.name,
        });
      }
      setMaterials((prev) => [...prev, ...uploaded]);
      toast.success(`${uploaded.length} file materi berhasil diunggah`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal upload materi");
    } finally {
      setMaterialUploading(false);
    }
  };

  const handleAddMaterialLink = () => {
    const trimmedUrl = newMaterialLinkUrl.trim();
    const trimmedTitle = newMaterialLinkTitle.trim() || trimmedUrl;
    if (!/^https?:\/\//i.test(trimmedUrl)) {
      toast.error("Tautan harus diawali http:// atau https://");
      return;
    }
    setMaterials((prev) => [
      ...prev,
      {
        id: `link-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        kind: "LINK",
        title: trimmedTitle.slice(0, 150),
        url: trimmedUrl,
      },
    ]);
    setNewMaterialLinkTitle("");
    setNewMaterialLinkUrl("");
  };

  const handleStudentFilesUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setSubUploading(true);
    try {
      const uploaded: SubmissionAttachmentItem[] = [];
      for (const f of Array.from(files)) {
        const res = await uploadFileToEducore(f, "task-submissions");
        const kind: SubmissionAttachmentItem["kind"] = res.isImage
          ? "PHOTO"
          : res.mimeType === "application/pdf"
            ? "PDF"
            : "FILE";
        uploaded.push({
          id: res.id,
          kind,
          title: f.name,
          url: res.url,
          mimeType: res.mimeType,
          size: res.size,
          fileName: f.name,
        });
      }
      setSubAttachments((prev) => [...prev, ...uploaded]);
      toast.success(`${uploaded.length} lampiran jawaban berhasil diunggah`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal upload jawaban");
    } finally {
      setSubUploading(false);
    }
  };

  const handleAddSubmissionLink = () => {
    const trimmedUrl = newSubLinkUrl.trim();
    const trimmedTitle = newSubLinkTitle.trim() || "Link Hasil Pengerjaan";
    if (!/^https?:\/\//i.test(trimmedUrl)) {
      toast.error("Link pengerjaan harus diawali http:// atau https://");
      return;
    }
    setSubAttachments((prev) => [
      ...prev,
      {
        id: `sublink-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        kind: "LINK",
        title: trimmedTitle.slice(0, 150),
        url: trimmedUrl,
      },
    ]);
    setNewSubLinkTitle("");
    setNewSubLinkUrl("");
  };

  const filteredTasks = useMemo(() => {
    const rows = tasksQuery.data ?? [];
    const q = search.trim().toLowerCase();
    return rows.filter((t) => {
      if (q) {
        const match =
          t.title.toLowerCase().includes(q) ||
          t.className.toLowerCase().includes(q) ||
          t.subjectName.toLowerCase().includes(q) ||
          t.teacherName.toLowerCase().includes(q);
        if (!match) return false;
      }
      if (isSiswa && studentFilter !== "ALL") {
        const subStatus = t.mySubmission?.status;
        if (
          studentFilter === "PENDING" &&
          subStatus &&
          subStatus !== "DRAFT"
        ) {
          return false;
        }
        if (
          studentFilter === "SUBMITTED" &&
          subStatus !== "SUBMITTED" &&
          subStatus !== "LATE"
        ) {
          return false;
        }
        if (studentFilter === "REJECTED" && subStatus !== "REJECTED") {
          return false;
        }
        if (studentFilter === "GRADED" && subStatus !== "GRADED") {
          return false;
        }
      }
      return true;
    });
  }, [tasksQuery.data, search, isSiswa, studentFilter]);

  const summary = useMemo(() => {
    const rows = tasksQuery.data ?? [];
    if (isSiswa) {
      const activeDone = rows.filter(
        (r) =>
          r.mySubmission &&
          r.mySubmission.status !== "DRAFT" &&
          r.mySubmission.status !== "REJECTED",
      ).length;
      const graded = rows.filter((r) => r.mySubmission?.status === "GRADED").length;
      return {
        total: rows.length,
        primaryCount: rows.length - activeDone,
        secondaryCount: activeDone,
        tertiaryCount: graded,
      };
    }
    const open = rows.filter((r) => r.status === "OPEN").length;
    const totalSubs = rows.reduce((s, r) => s + (r.stats?.submittedCount ?? 0), 0);
    const totalGraded = rows.reduce((s, r) => s + (r.stats?.gradedCount ?? 0), 0);
    return {
      total: rows.length,
      primaryCount: open,
      secondaryCount: totalSubs,
      tertiaryCount: totalGraded,
    };
  }, [tasksQuery.data, isSiswa]);

  return (
    <div className="space-y-6">
      <PageHeroHeader
        icon={ClipboardList}
        eyebrow="Akademik & Pembelajaran"
        title={isSiswa ? "Tugas Saya" : "Tugas & Penugasan Siswa"}
        description={
          isSiswa
            ? "Unduh materi dari guru, perhatikan tenggat waktu, dan kumpulkan foto, PDF, atau link hasil pekerjaan Anda."
            : "Semua guru dapat membuat penugasan kelas dengan tenggat waktu, mengunggah materi (PDF, Excel, Word, gambar, link), dan menilai pengumpulan siswa."
        }
        actions={
          canCreate ? (
            <button
              type="button"
              data-tour="tasks-create-btn"
              onClick={openCreateModal}
              className="btn-primary"
            >
              <Plus className="h-4 w-4" />
              Buat Tugas Baru
            </button>
          ) : undefined
        }
      />

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="glass-panel rounded-2xl p-4">
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            {isSiswa ? "Total Tugas Kelas" : "Total Tugas Dibuat"}
          </p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {summary.total}
          </p>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            {isSiswa ? "Belum Dikerjakan" : "Tugas Aktif (Open)"}
          </p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
            {summary.primaryCount}
          </p>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            {isSiswa ? "Sudah Dikumpulkan" : "Total Pengumpulan"}
          </p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[var(--accent)]">
            {summary.secondaryCount}
          </p>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            Sudah Dinilai
          </p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {summary.tertiaryCount}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div
        data-tour="tasks-filter-bar"
        className="glass-panel flex flex-wrap items-center gap-3 rounded-2xl p-4"
      >
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari judul tugas, mapel, kelas, atau guru..."
            aria-label="Cari tugas siswa"
            className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)] pr-3 pl-9 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          />
        </div>

        {!isSiswa && (
          <select
            aria-label="Filter kelas"
            value={filterClassId}
            onChange={(e) => setFilterClassId(e.target.value)}
            className="h-10 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-3 text-sm text-[var(--text-primary)]"
          >
            <option value="">Semua Kelas</option>
            {(metaQuery.data?.classRooms ?? []).map((cls) => (
              <option key={cls.id} value={cls.id}>
                {cls.name}
              </option>
            ))}
          </select>
        )}

        <select
          aria-label="Filter status tugas"
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value as "" | "OPEN" | "CLOSED")}
          className="h-10 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-3 text-sm text-[var(--text-primary)]"
        >
          <option value="">Semua Status</option>
          <option value="OPEN">Aktif (Open)</option>
          <option value="CLOSED">Ditutup (Closed)</option>
        </select>

        {isSiswa && (
          <select
            aria-label="Filter pengerjaan siswa"
            value={studentFilter}
            onChange={(e) =>
              setStudentFilter(
                e.target.value as
                  | "ALL"
                  | "PENDING"
                  | "SUBMITTED"
                  | "REJECTED"
                  | "GRADED",
              )
            }
            className="h-10 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-3 text-sm text-[var(--text-primary)]"
          >
            <option value="ALL">Semua Progres</option>
            <option value="PENDING">Belum Dikumpulkan / Draf</option>
            <option value="SUBMITTED">Menunggu Penilaian</option>
            <option value="REJECTED">Ditolak / Perlu Revisi</option>
            <option value="GRADED">Sudah Dinilai</option>
          </select>
        )}
      </div>

      {/* Tasks List */}
      {tasksQuery.isLoading ? (
        <TableSkeleton rows={4} columns={4} />
      ) : tasksQuery.isError ? (
        <ErrorBanner
          message={(tasksQuery.error as Error).message}
          onRetry={() => tasksQuery.refetch()}
        />
      ) : filteredTasks.length === 0 ? (
        <EmptyState
          title="Belum ada tugas"
          description={
            canCreate
              ? "Klik 'Buat Tugas Baru' untuk membagikan tugas beserta file PDF, Excel, gambar, atau link pembelajaran ke siswa."
              : "Belum ada tugas yang diberikan guru untuk kelas Anda saat ini."
          }
          actionLabel={canCreate ? "Buat Tugas Baru" : undefined}
          onAction={canCreate ? openCreateModal : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filteredTasks.map((t) => {
            const deadline = getDeadlineState(t.dueAt);
            const sub = t.mySubmission;

            return (
              <article
                key={t.id}
                className="glass-panel flex flex-col justify-between rounded-2xl p-5 transition-colors hover:border-[var(--accent)]/40"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--accent)]">
                        {t.className}
                      </span>
                      <span className="rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                        {t.subjectName}
                      </span>
                      <span
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[10px] font-bold",
                          t.status === "OPEN"
                            ? "border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                            : "border-slate-400/30 bg-slate-500/12 text-slate-600 dark:text-slate-300",
                        )}
                      >
                        {t.status === "OPEN" ? "AKTIF" : "DITUTUP"}
                      </span>
                    </div>

                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold",
                        deadline.badgeClass,
                      )}
                    >
                      <Clock className="h-3 w-3" />
                      {deadline.label}
                    </span>
                  </div>

                  <h2 className="mt-2.5 font-display text-base font-bold text-[var(--text-primary)]">
                    {t.title}
                  </h2>

                  {t.description && (
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {t.description}
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                    <span className="inline-flex items-center gap-1">
                      <BookOpen className="h-3.5 w-3.5 text-[var(--accent)]" />
                      {t.teacherName}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <CalendarClock className="h-3.5 w-3.5 text-[var(--accent)]" />
                      Tenggat: {formatWibDateTime(t.dueAt)}
                    </span>
                  </div>

                  {/* Materials preview */}
                  {t.materials.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {t.materials.slice(0, 4).map((mat) => (
                        <a
                          key={mat.id}
                          href={mat.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex max-w-[220px] items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]"
                        >
                          {renderAttachmentIcon(
                            mat.kind === "LINK" ? "LINK" : mat.mimeType,
                          )}
                          <span className="truncate">{mat.title}</span>
                          <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                        </a>
                      ))}
                      {t.materials.length > 4 && (
                        <span className="inline-flex items-center rounded-lg border border-[var(--border-default)] px-2 py-1 text-[11px] text-[var(--text-secondary)]">
                          +{t.materials.length - 4} materi lainnya
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Card footer */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3">
                  {isSiswa ? (
                    <div className="flex items-center gap-2 text-xs">
                      {sub ? (
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold",
                            sub.status === "GRADED"
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : sub.status === "REJECTED"
                                ? "bg-red-500/15 text-red-600 dark:text-red-400"
                                : sub.status === "DRAFT"
                                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                  : sub.isLate
                                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                    : "bg-sky-500/15 text-sky-700 dark:text-sky-300",
                          )}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {sub.status === "GRADED"
                            ? `Dinilai: ${sub.score}/100`
                            : sub.status === "REJECTED"
                              ? "Ditolak (Perlu Revisi)"
                              : sub.status === "DRAFT"
                                ? "Dibatalkan (Cek Kembali)"
                                : sub.isLate
                                  ? "Dikumpulkan (Terlambat)"
                                  : "Sudah Dikumpulkan"}
                        </span>
                      ) : (
                        <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 font-medium text-[var(--text-secondary)]">
                          Belum dikumpulkan
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                      <Users className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>
                        Dikumpulkan:{" "}
                        <strong className="text-[var(--text-primary)]">
                          {t.stats?.submittedCount ?? 0}/{t.stats?.totalStudents ?? 0}
                        </strong>{" "}
                        siswa ({t.stats?.gradedCount ?? 0} dinilai
                        {(t.stats?.rejectedCount ?? 0) > 0
                          ? `, ${t.stats?.rejectedCount} ditolak`
                          : ""}
                        )
                      </span>
                    </div>
                  )}

                  <div className="flex items-center gap-1.5">
                    {t.canManage && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(t)}
                          aria-label={`Edit tugas ${t.title}`}
                          title="Edit tugas"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-solid)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            toggleStatusMutation.mutate({
                              id: t.id,
                              status: t.status === "OPEN" ? "CLOSED" : "OPEN",
                            })
                          }
                          className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)]"
                        >
                          {t.status === "OPEN" ? "Tutup" : "Buka"}
                        </button>
                        <button
                          type="button"
                          disabled={deleteTaskMutation.isPending}
                          onClick={() => deleteTaskMutation.mutate(t.id)}
                          aria-label={`Hapus tugas ${t.title}`}
                          title="Hapus tugas"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-solid)] text-[var(--text-secondary)] hover:border-red-500/40 hover:text-red-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => setActiveTaskId(t.id)}
                      className="btn-primary min-h-8 px-3 py-1.5 text-xs"
                    >
                      {isSiswa
                        ? sub?.status === "GRADED"
                          ? "Lihat Nilai & Hasil"
                          : sub?.status === "REJECTED"
                            ? "Perbaiki & Kirim Ulang"
                            : sub?.status === "DRAFT"
                              ? "Lanjutkan / Kirim"
                              : sub
                                ? "Cek / Batal Kirim"
                                : "Kerjakan & Kumpulkan"
                        : "Periksa & Nilai"}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Modal: Create / Edit Task (Guru, Wakasek, Admin) */}
      {showTaskModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={editingTaskId ? "Edit Tugas Siswa" : "Buat Tugas Baru"}
          onClick={() => setShowTaskModal(false)}
        >
          <div
            className="glass-modal max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  {editingTaskId ? "Edit Tugas Siswa" : "Buat Tugas Siswa Baru"}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Tambahkan materi PDF, Excel, Word, PowerPoint, gambar, atau link referensi.
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup modal tugas"
                onClick={() => setShowTaskModal(false)}
                className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveTaskMutation.mutate();
              }}
              className="mt-4 space-y-4"
            >
              {!editingTaskId &&
                (metaQuery.data?.myTeachingAssignments.length ?? 0) > 0 && (
                  <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3">
                    <label className="block text-[11px] font-semibold text-[var(--text-secondary)]">
                      Pilih Cepat dari Jadwal Mengajar Anda (Opsional)
                    </label>
                    <select
                      onChange={(e) => {
                        const found = metaQuery.data?.myTeachingAssignments.find(
                          (a) => a.id === e.target.value,
                        );
                        if (found) {
                          setClassRoomId(found.classRoomId);
                          setSubjectId(found.subjectId);
                        }
                      }}
                      defaultValue=""
                      className="mt-1 h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-2.5 text-xs text-[var(--text-primary)]"
                    >
                      <option value="">-- Pilih Manual Kelas &amp; Mapel di Bawah --</option>
                      {metaQuery.data?.myTeachingAssignments.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.className} — {a.subjectName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

              <div>
                <label className="block text-xs font-semibold text-[var(--text-primary)]">
                  Judul Tugas
                </label>
                <input
                  required
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Contoh: Latihan ERD & Normalisasi Basis Data Pertemuan 4"
                  className="mt-1 h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-3 text-sm text-[var(--text-primary)]"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-primary)]">
                    Kelas Tujuan
                  </label>
                  <select
                    required
                    value={classRoomId}
                    onChange={(e) => setClassRoomId(e.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-3 text-sm text-[var(--text-primary)]"
                  >
                    <option value="">Pilih Kelas</option>
                    {(metaQuery.data?.classRooms ?? []).map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-primary)]">
                    Mata Pelajaran (Opsional)
                  </label>
                  <select
                    value={subjectId}
                    onChange={(e) => setSubjectId(e.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-3 text-sm text-[var(--text-primary)]"
                  >
                    <option value="">Umum / Lintas Mapel</option>
                    {(metaQuery.data?.subjects ?? []).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-primary)]">
                    Tenggat Waktu (WIB)
                  </label>
                  <input
                    required
                    type="datetime-local"
                    value={dueLocal}
                    onChange={(e) => setDueLocal(e.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-3 text-sm text-[var(--text-primary)]"
                  />
                </div>
                {editingTaskId && (
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-primary)]">
                      Status Tugas
                    </label>
                    <select
                      value={taskStatus}
                      onChange={(e) =>
                        setTaskStatus(e.target.value as "OPEN" | "CLOSED")
                      }
                      className="mt-1 h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-3 text-sm text-[var(--text-primary)]"
                    >
                      <option value="OPEN">Aktif (Open)</option>
                      <option value="CLOSED">Ditutup (Closed)</option>
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-primary)]">
                  Instruksi Pengerjaan
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Tuliskan langkah pengerjaan, format jawaban yang diharapkan (foto/PDF/link), dll."
                  className="mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)] p-3 text-sm text-[var(--text-primary)]"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={allowLateSubmission}
                  onChange={(e) => setAllowLateSubmission(e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--border-default)] accent-[var(--accent)]"
                />
                Izinkan pengumpulan melewati tenggat (tetap ditandai status{" "}
                <strong>Terlambat</strong>)
              </label>

              {/* Upload Materi Files + Link */}
              <div className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-4">
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  Materi &amp; Lampiran Guru (PDF, Excel, Word, PPT, Gambar, atau Link)
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="btn-secondary cursor-pointer text-xs">
                    {materialUploading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    Upload File Materi
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.xlsx,.xls,.csv,.docx,.pptx,.png,.jpg,.jpeg,.webp"
                      className="hidden"
                      onChange={(e) => {
                        handleMaterialFilesUpload(e.target.files);
                        e.currentTarget.value = "";
                      }}
                    />
                  </label>
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    Maks 4 MB dokumen / 2 MB gambar
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
                  <input
                    type="text"
                    value={newMaterialLinkTitle}
                    onChange={(e) => setNewMaterialLinkTitle(e.target.value)}
                    placeholder="Judul link (opsional)"
                    className="h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-2.5 text-xs sm:col-span-2"
                  />
                  <input
                    type="url"
                    value={newMaterialLinkUrl}
                    onChange={(e) => setNewMaterialLinkUrl(e.target.value)}
                    placeholder="https://drive.google.com/... atau https://..."
                    className="h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-2.5 text-xs sm:col-span-2"
                  />
                  <button
                    type="button"
                    onClick={handleAddMaterialLink}
                    className="btn-secondary min-h-9 px-3 text-xs"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    Tambah Link
                  </button>
                </div>

                {materials.length > 0 && (
                  <ul className="space-y-1.5">
                    {materials.map((m) => (
                      <li
                        key={m.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-3 py-2 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {renderAttachmentIcon(m.kind === "LINK" ? "LINK" : m.mimeType)}
                          <a
                            href={m.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="truncate font-medium text-[var(--text-primary)] hover:underline"
                          >
                            {m.title}
                          </a>
                          <span className="shrink-0 rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--text-secondary)]">
                            {m.kind}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setMaterials((prev) => prev.filter((item) => item.id !== m.id))
                          }
                          className="text-red-500 hover:text-red-600"
                          aria-label={`Hapus materi ${m.title}`}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowTaskModal(false)}
                  className="btn-secondary"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saveTaskMutation.isPending || materialUploading}
                  className="btn-primary"
                >
                  {saveTaskMutation.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  {editingTaskId ? "Simpan Perubahan" : "Terbitkan Tugas"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Task Detail (Student Submission OR Teacher Review/Grading) */}
      {activeTaskId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Detail Tugas Siswa"
          onClick={() => setActiveTaskId(null)}
        >
          <div
            className="glass-modal max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl p-6"
            onClick={(e) => e.stopPropagation()}
          >
            {detailQuery.isLoading || !detailQuery.data ? (
              <TableSkeleton rows={4} columns={3} />
            ) : (
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-3 border-b border-[var(--border-default)] pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--accent)]">
                        {detailQuery.data.task.className}
                      </span>
                      <span className="rounded-full border border-[var(--border-default)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                        {detailQuery.data.task.subjectName}
                      </span>
                      <span className="text-xs text-[var(--text-secondary)]">
                        Oleh {detailQuery.data.task.teacherName}
                      </span>
                    </div>
                    <h2 className="mt-1.5 font-display text-lg font-bold text-[var(--text-primary)]">
                      {detailQuery.data.task.title}
                    </h2>
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">
                      Tenggat: {formatWibDateTime(detailQuery.data.task.dueAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Tutup detail tugas"
                    onClick={() => setActiveTaskId(null)}
                    className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {detailQuery.data.task.description && (
                  <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3.5 text-sm whitespace-pre-wrap text-[var(--text-primary)]">
                    {detailQuery.data.task.description}
                  </div>
                )}

                {/* Materials */}
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    Materi dari Guru ({detailQuery.data.task.materials.length})
                  </h3>
                  {detailQuery.data.task.materials.length === 0 ? (
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">
                      Tidak ada file/tautan materi terlampir.
                    </p>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {detailQuery.data.task.materials.map((m) => (
                        <a
                          key={m.id}
                          href={m.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
                        >
                          {renderAttachmentIcon(
                            m.kind === "LINK" ? "LINK" : m.mimeType,
                          )}
                          <span>{m.title}</span>
                          <ExternalLink className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>

                {/* STUDENT VIEW: Submit photo, PDF, file, link, or unsubmit to double-check */}
                {isSiswa && (
                  <div className="space-y-4 border-t border-[var(--border-default)] pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">
                        Pengumpulan Jawaban Anda
                      </h3>
                      {detailQuery.data.mySubmission?.status === "GRADED" && (
                        <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                          Nilai: {detailQuery.data.mySubmission.score}/100
                        </span>
                      )}
                      {detailQuery.data.mySubmission?.status === "REJECTED" && (
                        <span className="rounded-full bg-red-500/15 px-3 py-1 text-xs font-bold text-red-600 dark:text-red-400">
                          Ditolak (Perlu Revisi)
                        </span>
                      )}
                      {detailQuery.data.mySubmission?.status === "DRAFT" && (
                        <span className="rounded-full bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-700 dark:text-amber-300">
                          Draf • Pengiriman Dibatalkan Sementara
                        </span>
                      )}
                    </div>

                    {detailQuery.data.mySubmission?.status === "REJECTED" && (
                      <div className="rounded-xl border border-red-500/35 bg-red-500/10 p-3 text-xs text-red-800 dark:text-red-200">
                        <strong>Tugas Ditolak Guru — Silakan Perbaiki:</strong>{" "}
                        {detailQuery.data.mySubmission.teacherFeedback ||
                          "Periksa kembali kelengkapan jawaban Anda lalu kirim ulang."}
                      </div>
                    )}

                    {detailQuery.data.mySubmission?.status === "DRAFT" && (
                      <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
                        <strong>Pengiriman Dibatalkan untuk Dicek Kembali:</strong>{" "}
                        File, tautan, dan catatan Anda sebelumnya masih tersimpan di bawah. Periksa kembali lalu klik <strong>Kirim Ulang Tugas</strong> saat sudah yakin.
                      </div>
                    )}

                    {detailQuery.data.mySubmission?.status === "GRADED" &&
                      detailQuery.data.mySubmission.teacherFeedback && (
                        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-900 dark:text-emerald-200">
                          <strong>Catatan Guru:</strong>{" "}
                          {detailQuery.data.mySubmission.teacherFeedback}
                        </div>
                      )}

                    {(() => {
                      const subStatus = detailQuery.data.mySubmission?.status;
                      const isLockedGraded = subStatus === "GRADED";
                      const isTaskClosed = detailQuery.data.task.status !== "OPEN";
                      const isDisabledEdit = isLockedGraded || isTaskClosed;
                      const canUnsubmit =
                        !isTaskClosed &&
                        (subStatus === "SUBMITTED" || subStatus === "LATE");

                      return (
                        <div className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-4">
                          {!isDisabledEdit && (
                            <>
                              <div className="flex flex-wrap items-center gap-2">
                                <label className="btn-secondary cursor-pointer text-xs">
                                  {subUploading ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Paperclip className="h-3.5 w-3.5" />
                                  )}
                                  Upload Foto / PDF / Dokumen
                                  <input
                                    type="file"
                                    multiple
                                    accept=".jpg,.jpeg,.png,.webp,.pdf,.xlsx,.xls,.docx,.pptx,.csv"
                                    className="hidden"
                                    onChange={(e) => {
                                      handleStudentFilesUpload(e.target.files);
                                      e.currentTarget.value = "";
                                    }}
                                  />
                                </label>
                                <span className="text-[11px] text-[var(--text-secondary)]">
                                  Mendukung Foto (JPG/PNG/WEBP), PDF, Excel, Word (maks 4 MB)
                                </span>
                              </div>

                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
                                <input
                                  type="text"
                                  value={newSubLinkTitle}
                                  onChange={(e) => setNewSubLinkTitle(e.target.value)}
                                  placeholder="Judul link (opsional)"
                                  className="h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-2.5 text-xs sm:col-span-2"
                                />
                                <input
                                  type="url"
                                  value={newSubLinkUrl}
                                  onChange={(e) => setNewSubLinkUrl(e.target.value)}
                                  placeholder="https://drive.google.com/... / GitHub / Canva"
                                  className="h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-2.5 text-xs sm:col-span-2"
                                />
                                <button
                                  type="button"
                                  onClick={handleAddSubmissionLink}
                                  className="btn-secondary min-h-9 px-3 text-xs"
                                >
                                  <Link2 className="h-3.5 w-3.5" />
                                  Tambah Link
                                </button>
                              </div>
                            </>
                          )}

                          {subAttachments.length > 0 && (
                            <ul className="space-y-1.5">
                              {subAttachments.map((att) => (
                                <li
                                  key={att.id}
                                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-3 py-2 text-xs"
                                >
                                  <div className="flex min-w-0 items-center gap-2">
                                    {renderAttachmentIcon(
                                      att.kind === "LINK" ? "LINK" : att.mimeType ?? att.kind,
                                    )}
                                    <a
                                      href={att.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="truncate font-medium text-[var(--text-primary)] hover:underline"
                                    >
                                      {att.title}
                                    </a>
                                    <span className="shrink-0 rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--text-secondary)]">
                                      {att.kind}
                                    </span>
                                  </div>
                                  {!isDisabledEdit && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setSubAttachments((prev) =>
                                          prev.filter((item) => item.id !== att.id),
                                        )
                                      }
                                      className="text-red-500 hover:text-red-600"
                                      aria-label={`Hapus lampiran ${att.title}`}
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}

                          <div>
                            <label className="block text-xs font-semibold text-[var(--text-primary)]">
                              Catatan Pengerjaan (Opsional)
                            </label>
                            <textarea
                              rows={2}
                              disabled={isDisabledEdit}
                              value={subNotes}
                              onChange={(e) => setSubNotes(e.target.value)}
                              placeholder="Tambahkan keterangan atau ringkasan pekerjaan Anda..."
                              className="mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)] p-2.5 text-sm text-[var(--text-primary)] disabled:opacity-70"
                            />
                          </div>

                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {canUnsubmit && (
                              <button
                                type="button"
                                disabled={cancelSubmissionMutation.isPending || subUploading}
                                onClick={() => cancelSubmissionMutation.mutate()}
                                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-300"
                              >
                                {cancelSubmissionMutation.isPending ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <RotateCcw className="h-3.5 w-3.5" />
                                )}
                                Batal Mengirim (Cek Ulang)
                              </button>
                            )}

                            {!isLockedGraded && (
                              <button
                                type="button"
                                disabled={
                                  submitAnswerMutation.isPending ||
                                  cancelSubmissionMutation.isPending ||
                                  subUploading ||
                                  isTaskClosed
                                }
                                onClick={() => submitAnswerMutation.mutate()}
                                className="btn-primary"
                              >
                                {submitAnswerMutation.isPending ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <Send className="h-4 w-4" />
                                )}
                                {isTaskClosed
                                  ? "Tugas Ditutup"
                                  : subStatus === "REJECTED" || subStatus === "DRAFT"
                                    ? "Kirim Ulang Tugas"
                                    : detailQuery.data.mySubmission
                                      ? "Perbarui Pengumpulan"
                                      : "Kirim Tugas"}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* TEACHER / ADMIN VIEW: Roster of Submissions & Grading */}
                {!isSiswa && detailQuery.data.submissions && (
                  <div className="space-y-3 border-t border-[var(--border-default)] pt-4">
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                      Daftar Pengumpulan Siswa ({detailQuery.data.submissions.length} siswa)
                    </h3>

                    <div className="space-y-2.5">
                      {detailQuery.data.submissions.map((row) => {
                        const s = row.submission;
                        const draft = s
                          ? gradeDrafts[s.id] ?? { score: "", feedback: "" }
                          : null;

                        return (
                          <div
                            key={row.studentId}
                            className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="text-sm font-semibold text-[var(--text-primary)]">
                                  {row.fullName}{" "}
                                  <span className="font-mono text-xs text-[var(--text-secondary)]">
                                    (NIS: {row.nis})
                                  </span>
                                </p>
                                {s && (
                                  <p className="text-[11px] text-[var(--text-secondary)]">
                                    Dikumpulkan: {formatWibDateTime(s.submittedAt)}
                                  </p>
                                )}
                              </div>
                              <span
                                className={cn(
                                  "rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                                  !s
                                    ? "bg-slate-500/12 text-slate-600 dark:text-slate-300"
                                    : s.status === "GRADED"
                                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                      : s.status === "REJECTED"
                                        ? "bg-red-500/15 text-red-600 dark:text-red-400"
                                        : s.isLate
                                          ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                          : "bg-sky-500/15 text-sky-700 dark:text-sky-300",
                                )}
                              >
                                {!s
                                  ? "Belum Mengumpulkan"
                                  : s.status === "GRADED"
                                    ? `Dinilai (${s.score}/100)`
                                    : s.status === "REJECTED"
                                      ? "Ditolak (Perlu Revisi)"
                                      : s.isLate
                                        ? "Terlambat"
                                        : "Tepat Waktu"}
                              </span>
                            </div>

                            {s && (
                              <div className="mt-2.5 space-y-2">
                                {s.notes && (
                                  <p className="text-xs text-[var(--text-secondary)]">
                                    Catatan siswa: {s.notes}
                                  </p>
                                )}

                                {s.attachments.length > 0 && (
                                  <div className="flex flex-wrap gap-1.5">
                                    {s.attachments.map((att) => (
                                      <a
                                        key={att.id}
                                        href={att.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]"
                                      >
                                        {renderAttachmentIcon(
                                          att.kind === "LINK"
                                            ? "LINK"
                                            : att.mimeType ?? att.kind,
                                        )}
                                        <span>{att.title}</span>
                                        <ExternalLink className="h-3 w-3 opacity-60" />
                                      </a>
                                    ))}
                                  </div>
                                )}

                                {detailQuery.data.task.canManage && draft && (
                                  <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-[var(--border-default)] pt-2">
                                    <input
                                      type="number"
                                      min={0}
                                      max={100}
                                      step="0.5"
                                      placeholder="Nilai (0-100)"
                                      value={draft.score}
                                      onChange={(e) =>
                                        setGradeDrafts((prev) => ({
                                          ...prev,
                                          [s.id]: {
                                            ...draft,
                                            score: e.target.value,
                                          },
                                        }))
                                      }
                                      className="h-8 w-28 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-2 text-xs"
                                    />
                                    <input
                                      type="text"
                                      placeholder="Catatan guru / alasan penolakan (wajib jika ditolak)"
                                      value={draft.feedback}
                                      onChange={(e) =>
                                        setGradeDrafts((prev) => ({
                                          ...prev,
                                          [s.id]: {
                                            ...draft,
                                            feedback: e.target.value,
                                          },
                                        }))
                                      }
                                      className="h-8 min-w-[200px] flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-2.5 text-xs"
                                    />
                                    <button
                                      type="button"
                                      disabled={gradeSubmissionMutation.isPending}
                                      onClick={() => {
                                        const numericScore = Number(draft.score);
                                        if (
                                          draft.score.trim() === "" ||
                                          Number.isNaN(numericScore) ||
                                          numericScore < 0 ||
                                          numericScore > 100
                                        ) {
                                          toast.error("Masukkan nilai antara 0 hingga 100");
                                          return;
                                        }
                                        gradeSubmissionMutation.mutate({
                                          taskId: detailQuery.data.task.id,
                                          submissionId: s.id,
                                          decision: "GRADED",
                                          score: numericScore,
                                          teacherFeedback: draft.feedback,
                                        });
                                      }}
                                      className="btn-primary min-h-8 px-3 py-1 text-xs"
                                    >
                                      Simpan Nilai
                                    </button>
                                    <button
                                      type="button"
                                      disabled={gradeSubmissionMutation.isPending}
                                      onClick={() => {
                                        if (draft.feedback.trim().length < 3) {
                                          toast.error(
                                            "Isi alasan penolakan / catatan perbaikan (minimal 3 karakter).",
                                          );
                                          return;
                                        }
                                        gradeSubmissionMutation.mutate({
                                          taskId: detailQuery.data.task.id,
                                          submissionId: s.id,
                                          decision: "REJECTED",
                                          teacherFeedback: draft.feedback,
                                        });
                                      }}
                                      className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-500/20 disabled:opacity-50 dark:text-red-300"
                                    >
                                      <Ban className="h-3.5 w-3.5" />
                                      Tolak
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
