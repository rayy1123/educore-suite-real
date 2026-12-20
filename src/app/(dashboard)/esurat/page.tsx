"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LetterDirection } from "@/lib/enums";
import {
  FileText,
  Loader2,
  Mail,
  Plus,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { AppShell, useWorkspaceSession } from "@/components/layout/AppShell";
import { PageHeroHeader } from "@/components/layout/PageHeroHeader";
import { PdfDownloadButton } from "@/components/shared/PdfDownloadButton";
import {
  EmptyState,
  ErrorBanner,
  TableSkeleton,
  toast,
} from "@/components/ui/states";
import { cn } from "@/lib/utils";

type ESuratTab = "LETTERS" | "TEMPLATES";

interface LetterTemplateItem {
  id: string;
  code: string;
  name: string;
  categoryCode: string;
  bodyHtml: string;
  isActive: boolean;
}

interface LetterItem {
  id: string;
  referenceNumber: string;
  direction: LetterDirection;
  categoryCode: string;
  subject: string;
  recipientOrSender: string;
  letterDate: string;
  contentHtml: string | null;
  relatedStudent?: { id: string; nis: string; fullName: string } | null;
  template?: { id: string; code: string; name: string } | null;
}

interface StudentOption {
  id: string;
  nis: string;
  fullName: string;
  enrollments?: Array<{
    isActive: boolean;
    classRoom?: { name: string } | null;
  }>;
}

interface SanctionOption {
  id: string;
  tier: string;
  status: string;
  student: { id: string; nis: string; fullName: string };
}

function renderClientPlaceholders(
  template: string,
  vars: Record<string, string>,
) {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, k: string) =>
    Object.prototype.hasOwnProperty.call(vars, k)
      ? (vars[k] ?? "")
      : `{{${k}}}`,
  );
}

function formatLetterPreviewText(htmlOrText: string): string {
  return htmlOrText
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<(li)[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export default function ESuratPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<ESuratTab>("LETTERS");
  const [directionFilter, setDirectionFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  const [showCreateLetter, setShowCreateLetter] = useState(false);
  const [showCreateTemplate, setShowCreateTemplate] = useState(false);

  // Create Letter State
  const [direction, setDirection] = useState<LetterDirection>("OUTGOING");
  const [categoryCode, setCategoryCode] = useState("SP");
  const [subject, setSubject] = useState("");
  const [recipientOrSender, setRecipientOrSender] = useState("");
  const [letterDate, setLetterDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [selectedSanctionId, setSelectedSanctionId] = useState("");
  const [spLevel, setSpLevel] = useState("SP_1");
  const [contentHtml, setContentHtml] = useState("");
  const [publishPreviewOpen, setPublishPreviewOpen] = useState(false);

  // Create Template State
  const [tplCode, setTplCode] = useState("");
  const [tplName, setTplName] = useState("");
  const [tplCategory, setTplCategory] = useState("SP");
  const [tplBody, setTplBody] = useState(
    "Kepada Yth. Orang Tua/Wali dari {{studentName}} (NIS: {{nis}}),\n\nDengan ini kami sampaikan Surat Peringatan ({{spLevel}}) tertanggal {{date}}.",
  );

  const { data: sessionData } = useWorkspaceSession();

  const roleCode = sessionData?.data?.user?.roleCode;
  const isSiswa = roleCode === "SISWA";
  const canCreate = useMemo(() => {
    return (
      roleCode === "ADMIN" ||
      roleCode === "STAF_TU" ||
      roleCode === "WAKIL_KEPALA_SEKOLAH"
    );
  }, [roleCode]);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (publishPreviewOpen) {
        setPublishPreviewOpen(false);
        return;
      }
      if (showCreateLetter) {
        setShowCreateLetter(false);
        return;
      }
      if (showCreateTemplate) {
        setShowCreateTemplate(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [publishPreviewOpen, showCreateLetter, showCreateTemplate]);

  const lettersQuery = useQuery<LetterItem[]>({
    queryKey: ["esurat-letters", directionFilter, searchQuery],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: "50" });
      if (directionFilter) params.set("direction", directionFilter);
      if (searchQuery) params.set("search", searchQuery);
      const res = await fetch(`/api/v1/esurat/letters?${params.toString()}`);
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error?.message ?? "Gagal memuat daftar surat");
      }
      return json.data ?? [];
    },
  });

  const templatesQuery = useQuery<LetterTemplateItem[]>({
    queryKey: ["esurat-templates"],
    enabled: Boolean(roleCode && !isSiswa),
    queryFn: async () => {
      const res = await fetch("/api/v1/esurat/templates");
      const json = await res.json();
      if (!json.success) return [];
      return json.data ?? [];
    },
  });

  const studentsQuery = useQuery<StudentOption[]>({
    queryKey: ["students-for-esurat"],
    enabled: canCreate && showCreateLetter,
    queryFn: async () => {
      const res = await fetch("/api/v1/students?limit=100");
      const json = await res.json();
      if (!json.success) return [];
      return json.data ?? [];
    },
  });

  const sanctionsQuery = useQuery<SanctionOption[]>({
    queryKey: ["sanctions-for-esurat"],
    enabled: canCreate && showCreateLetter,
    queryFn: async () => {
      const res = await fetch("/api/v1/epoin/sanctions?limit=50");
      const json = await res.json();
      if (!json.success) return [];
      return json.data ?? [];
    },
  });

  const selectedTemplate = useMemo(
    () =>
      (templatesQuery.data ?? []).find((t) => t.id === selectedTemplateId) ??
      null,
    [templatesQuery.data, selectedTemplateId],
  );

  const selectedStudent = useMemo(
    () =>
      (studentsQuery.data ?? []).find((s) => s.id === selectedStudentId) ??
      null,
    [studentsQuery.data, selectedStudentId],
  );

  const selectedStudentClassName = useMemo(() => {
    if (!selectedStudent) return "-";
    return (
      selectedStudent.enrollments?.find((e) => e.isActive)?.classRoom?.name ??
      selectedStudent.enrollments?.[0]?.classRoom?.name ??
      "-"
    );
  }, [selectedStudent]);

  const livePreview = useMemo(() => {
    const base = selectedTemplate?.bodyHtml ?? contentHtml;
    return renderClientPlaceholders(base, {
      studentName: selectedStudent?.fullName ?? (recipientOrSender || "Siswa"),
      nis: selectedStudent?.nis ?? "-",
      className: selectedStudentClassName,
      spLevel,
      date: letterDate,
    });
  }, [
    selectedTemplate,
    contentHtml,
    selectedStudent,
    selectedStudentClassName,
    recipientOrSender,
    spLevel,
    letterDate,
  ]);

  const formattedLivePreview = useMemo(
    () => formatLetterPreviewText(livePreview),
    [livePreview],
  );

  const createLetterMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/v1/esurat/letters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          direction,
          categoryCode,
          subject,
          recipientOrSender,
          letterDate,
          templateId: selectedTemplateId || null,
          relatedStudentId: selectedStudentId || null,
          sanctionCaseId: selectedSanctionId || null,
          contentHtml: contentHtml || livePreview,
          templateVars: {
            studentName: selectedStudent?.fullName ?? recipientOrSender,
            nis: selectedStudent?.nis ?? "-",
            className: selectedStudentClassName,
            spLevel,
            date: letterDate,
          },
        }),
      });
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error?.message ?? "Gagal menerbitkan surat");
      }
      return json.data;
    },
    onSuccess: () => {
      setPublishPreviewOpen(false);
      toast.success("Surat berhasil diterbitkan");
      setShowCreateLetter(false);
      setSubject("");
      setRecipientOrSender("");
      setContentHtml("");
      queryClient.invalidateQueries({ queryKey: ["esurat-letters"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const createTemplateMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/v1/esurat/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: tplCode,
          name: tplName,
          categoryCode: tplCategory,
          bodyHtml: tplBody,
          isActive: true,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error?.message ?? "Gagal membuat template");
      }
      return json.data;
    },
    onSuccess: () => {
      toast.success("Template surat berhasil dibuat");
      setShowCreateTemplate(false);
      setTplCode("");
      setTplName("");
      queryClient.invalidateQueries({ queryKey: ["esurat-templates"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const letters = lettersQuery.data ?? [];
  const templates = templatesQuery.data ?? [];

  return (
    <AppShell breadcrumbs={[{ label: "Administrasi & Sekolah" }, { label: "E-Surat" }]}>
      <div className="mx-auto max-w-[96rem] space-y-6">
        <PageHeroHeader
          icon={Mail}
          eyebrow="Persuratan Sekolah"
          title="E-Surat Digital"
          description={
            isSiswa
              ? "Informasi surat resmi dan keterangan sekolah yang ditujukan untuk Anda."
              : "Kelola surat masuk dan keluar dengan nomor, template, dan preview yang jelas sebelum diterbitkan."
          }
          accentTone="sky"
          actions={
            !isSiswa ? (
              <>
                <div className="glass-panel flex gap-1.5 rounded-xl p-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab("LETTERS")}
                    className={cn(
                      "min-h-9 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all",
                      activeTab === "LETTERS"
                        ? "bg-[var(--accent)] text-white shadow-xs"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]",
                    )}
                  >
                    Registri Surat
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("TEMPLATES")}
                    className={cn(
                      "min-h-9 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all",
                      activeTab === "TEMPLATES"
                        ? "bg-[var(--accent)] text-white shadow-xs"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]",
                    )}
                  >
                    Template Surat
                  </button>
                </div>
                {canCreate ? (
                  activeTab === "LETTERS" ? (
                    <button
                      type="button"
                      data-tour="esurat-create-btn"
                      onClick={() => setShowCreateLetter(true)}
                      className="btn-primary"
                    >
                      <Sparkles className="h-4 w-4" />
                      Buat / Terbitkan Surat
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowCreateTemplate(true)}
                      className="btn-primary"
                    >
                      <Plus className="h-4 w-4" />
                      Tambah Template
                    </button>
                  )
                ) : null}
              </>
            ) : undefined
          }
        />

        {isSiswa || activeTab === "LETTERS" ? (
          <>
            <div className={cn("glass-panel grid grid-cols-1 gap-3 rounded-2xl p-4", !isSiswa && "md:grid-cols-3")}>
              <div className={cn(!isSiswa && "md:col-span-2", "relative")}>
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-[var(--text-secondary)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    isSiswa
                      ? "Cari nomor surat atau perihal surat Anda..."
                      : "Cari nomor surat, perihal, atau penerima/pengirim..."
                  }
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] py-2 pl-9 pr-3 text-sm"
                />
              </div>
              {!isSiswa && (
                <select
                  value={directionFilter}
                  onChange={(e) => setDirectionFilter(e.target.value)}
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                >
                  <option value="">Semua Arah Surat</option>
                  <option value="OUTGOING">Surat Keluar</option>
                  <option value="INCOMING">Surat Masuk</option>
                </select>
              )}
            </div>

            {lettersQuery.isLoading ? (
              <TableSkeleton rows={5} columns={5} />
            ) : lettersQuery.isError ? (
              <ErrorBanner
                message={(lettersQuery.error as Error).message}
                onRetry={() => lettersQuery.refetch()}
              />
            ) : letters.length === 0 ? (
              <EmptyState
                title="Belum ada surat tercatat"
                description={
                  isSiswa
                    ? "Belum ada surat resmi sekolah yang ditujukan kepada Anda saat ini."
                    : "Terbitkan surat keluar atau catat surat masuk baru."
                }
              />
            ) : (
              <div className="overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-xs font-semibold uppercase text-[var(--text-secondary)]">
                      <tr>
                        <th className="px-4 py-3">Nomor Surat</th>
                        <th className="px-4 py-3">{isSiswa ? "Kategori Dokumen" : "Arah & Kategori"}</th>
                        <th className="px-4 py-3">Perihal</th>
                        <th className="px-4 py-3">{isSiswa ? "Penerima" : "Penerima / Pengirim"}</th>
                        <th className="px-4 py-3">Tanggal</th>
                        <th className="px-4 py-3">PDF</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-default)]">
                      {letters.map((l) => (
                        <tr key={l.id} className="hover:bg-[var(--bg-subtle)]/40">
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-indigo-600">
                            {l.referenceNumber}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5 text-xs font-medium",
                                isSiswa || l.direction === "OUTGOING"
                                  ? "bg-indigo-500/10 text-indigo-600"
                                  : "bg-emerald-500/10 text-emerald-600",
                              )}
                            >
                              {isSiswa
                                ? "Surat Resmi"
                                : l.direction === "OUTGOING"
                                  ? "Surat Keluar"
                                  : "Surat Masuk"}
                            </span>{" "}
                            <span className="text-xs text-[var(--text-secondary)]">
                              ({l.categoryCode})
                            </span>
                          </td>
                          <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                            {l.subject}
                            {l.relatedStudent ? (
                              <div className="text-xs text-[var(--text-secondary)]">
                                Siswa: {l.relatedStudent.fullName} ({l.relatedStudent.nis})
                              </div>
                            ) : null}
                          </td>
                          <td className="px-4 py-3 text-[var(--text-secondary)]">
                            {l.recipientOrSender}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-[var(--text-secondary)]">
                            {l.letterDate.slice(0, 10)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <PdfDownloadButton
                              url={`/api/v1/esurat/letters/${l.id}/pdf`}
                              fallbackFilename={`surat-${l.referenceNumber?.replace(/[^A-Za-z0-9_-]/g, "-") || l.id}.pdf`}
                              label="PDF"
                              variant="compact"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {templates.length === 0 ? (
              <div className="md:col-span-2">
                <EmptyState
                  title="Belum ada template surat"
                  description="Tambahkan template untuk mempercepat pembuatan Surat Peringatan (SP) atau Sertifikat."
                />
              </div>
            ) : (
              templates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-indigo-600">
                      {tpl.code}
                    </span>
                    <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs text-[var(--text-secondary)]">
                      {tpl.categoryCode}
                    </span>
                  </div>
                  <h3 className="font-semibold text-[var(--text-primary)]">
                    {tpl.name}
                  </h3>
                  <p className="line-clamp-3 whitespace-pre-line text-xs text-[var(--text-secondary)]">
                    {tpl.bodyHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()}
                  </p>
                  {canCreate && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTemplateId(tpl.id);
                          setCategoryCode(tpl.categoryCode);
                          setSubject(tpl.name);
                          setDirection("OUTGOING");
                          setShowCreateLetter(true);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)]"
                      >
                        Gunakan Template Ini
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Create Letter Modal with Live Preview */}
      {showCreateLetter ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-letter-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onClick={() => setShowCreateLetter(false)}
        >
          <div
            className="glass-modal max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-[var(--border-default)] p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-3">
              <h2
                id="create-letter-title"
                className="flex items-center gap-2 text-lg font-semibold text-[var(--text-primary)]"
              >
                <FileText className="h-5 w-5 text-indigo-500" />
                Buat / Terbitkan Surat
              </h2>
              <button
                type="button"
                aria-label="Tutup modal buat surat"
                onClick={() => setShowCreateLetter(false)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                 setPublishPreviewOpen(true);
              }}
              className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-2"
            >
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Arah Surat
                    </label>
                    <select
                      value={direction}
                      onChange={(e) =>
                        setDirection(e.target.value as LetterDirection)
                      }
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                    >
                      <option value="OUTGOING">Surat Keluar</option>
                      <option value="INCOMING">Surat Masuk</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Kode Kategori
                    </label>
                    <input
                      type="text"
                      required
                      value={categoryCode}
                      onChange={(e) => setCategoryCode(e.target.value)}
                      placeholder="SP / SK / UND"
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    Template (Opsional)
                  </label>
                  <select
                    value={selectedTemplateId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSelectedTemplateId(id);
                      const found = templates.find((t) => t.id === id);
                      if (found) {
                        setCategoryCode(found.categoryCode);
                        if (!subject) setSubject(found.name);
                      }
                    }}
                    className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                  >
                    <option value="">-- Tanpa Template --</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    Perihal Surat
                  </label>
                  <input
                    type="text"
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Contoh: Surat Peringatan 1"
                    className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Penerima / Pengirim
                    </label>
                    <input
                      type="text"
                      required
                      value={recipientOrSender}
                      onChange={(e) => setRecipientOrSender(e.target.value)}
                      placeholder="Orang Tua / Instansi"
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Tanggal Surat
                    </label>
                    <input
                      type="date"
                      required
                      value={letterDate}
                      onChange={(e) => setLetterDate(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Siswa Terkait (Opsional)
                    </label>
                    <select
                      value={selectedStudentId}
                      onChange={(e) => setSelectedStudentId(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                    >
                      <option value="">-- Tidak Ada --</option>
                      {(studentsQuery.data ?? []).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.fullName} ({s.nis})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Tautkan Kasus Sanksi (Opsional)
                    </label>
                    <select
                      value={selectedSanctionId}
                      onChange={(e) => {
                        const sid = e.target.value;
                        setSelectedSanctionId(sid);
                        const found = (sanctionsQuery.data ?? []).find(
                          (x) => x.id === sid,
                        );
                        if (found) {
                          setSelectedStudentId(found.student.id);
                          setSpLevel(found.tier);
                          setRecipientOrSender(
                            `Orang Tua / Wali ${found.student.fullName}`,
                          );
                        }
                      }}
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                    >
                      <option value="">-- Tidak Ada --</option>
                      {(sanctionsQuery.data ?? []).map((sc) => (
                        <option key={sc.id} value={sc.id}>
                          {sc.tier} — {sc.student.fullName}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {!selectedTemplate ? (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Isi Surat
                    </label>
                    <textarea
                      rows={5}
                      value={contentHtml}
                      onChange={(e) => setContentHtml(e.target.value)}
                      placeholder="Tulis isi surat di sini..."
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                    />
                  </div>
                ) : null}
              </div>

              <div className="flex flex-col justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-4">
                <div>
                   <h3 className="mb-2 text-sm font-semibold text-[var(--text-primary)]">
                     Preview surat
                  </h3>
                  <div className="min-h-[240px] whitespace-pre-line rounded-lg border border-[var(--border-default)] bg-white p-4 text-xs leading-relaxed text-slate-800">
                    {formattedLivePreview || "Isi surat akan tampil di sini..."}
                  </div>
                </div>
                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateLetter(false)}
                    className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm text-[var(--text-secondary)]"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={createLetterMutation.isPending}
                    className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {createLetterMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : null}
                     Tinjau & terbitkan
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {publishPreviewOpen && (
        <div role="alertdialog" aria-modal="true" aria-labelledby="letter-publish-title" className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-xl rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-xl">
            <h2 id="letter-publish-title" className="text-xl font-bold text-[var(--text-primary)]">Tinjau sebelum menerbitkan</h2>
            <p className="mt-2 text-sm text-[var(--text-secondary)]">Periksa data utama dan isi surat. Setelah diterbitkan, nomor surat akan menjadi bagian dari registri resmi.</p>
            <dl className="mt-4 grid grid-cols-2 gap-3 rounded-lg bg-[var(--bg-subtle)] p-4 text-sm">
              <div><dt className="text-[var(--text-secondary)]">Arah</dt><dd className="font-semibold text-[var(--text-primary)]">{direction === "OUTGOING" ? "Surat keluar" : "Surat masuk"}</dd></div>
              <div><dt className="text-[var(--text-secondary)]">Kategori</dt><dd className="font-mono font-semibold text-[var(--text-primary)]">{categoryCode || "—"}</dd></div>
              <div><dt className="text-[var(--text-secondary)]">Perihal</dt><dd className="font-semibold text-[var(--text-primary)]">{subject || "—"}</dd></div>
              <div><dt className="text-[var(--text-secondary)]">Tanggal</dt><dd className="font-semibold text-[var(--text-primary)]">{letterDate}</dd></div>
              <div className="col-span-2"><dt className="text-[var(--text-secondary)]">Penerima / Pengirim</dt><dd className="font-semibold text-[var(--text-primary)]">{recipientOrSender || "—"}</dd></div>
            </dl>
            <div className="mt-4 max-h-40 overflow-y-auto rounded-lg border border-[var(--border-default)] bg-white p-4 text-sm leading-relaxed text-slate-800 whitespace-pre-line">{formattedLivePreview || "Isi surat belum tersedia."}</div>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setPublishPreviewOpen(false)} className="min-h-11 rounded-lg border border-[var(--border-default)] px-4 text-sm font-medium text-[var(--text-primary)]">Periksa lagi</button>
              <button type="button" disabled={createLetterMutation.isPending} onClick={() => createLetterMutation.mutate()} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white disabled:opacity-60">
                {createLetterMutation.isPending && <Loader2 className="size-4 motion-safe:animate-spin" />} Terbitkan surat
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Template Modal */}
      {showCreateTemplate ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-template-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onClick={() => setShowCreateTemplate(false)}
        >
          <div
            className="glass-modal w-full max-w-lg rounded-2xl border border-[var(--border-default)] p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-3">
              <h2
                id="create-template-title"
                className="text-lg font-semibold text-[var(--text-primary)]"
              >
                Tambah Template Surat
              </h2>
              <button
                type="button"
                aria-label="Tutup modal template surat"
                onClick={() => setShowCreateTemplate(false)}
                className="rounded-lg p-1 text-[var(--text-secondary)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createTemplateMutation.mutate();
              }}
              className="mt-4 space-y-3"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    Kode Template
                  </label>
                  <input
                    type="text"
                    required
                    value={tplCode}
                    onChange={(e) => setTplCode(e.target.value)}
                    placeholder="TEMPLATE_SP1"
                    className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    Kode Kategori
                  </label>
                  <input
                    type="text"
                    required
                    value={tplCategory}
                    onChange={(e) => setTplCategory(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Nama Template
                </label>
                <input
                  type="text"
                  required
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  placeholder="Surat Peringatan Level 1"
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Isi Template (gunakan {"{{studentName}}"}, {"{{nis}}"}, {"{{spLevel}}"}, {"{{date}}"})
                </label>
                <textarea
                  rows={6}
                  required
                  value={tplBody}
                  onChange={(e) => setTplBody(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateTemplate(false)}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={createTemplateMutation.isPending}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
                >
                  {createTemplateMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : null}
                  Simpan Template
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
