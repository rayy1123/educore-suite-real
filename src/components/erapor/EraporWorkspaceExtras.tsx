"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Calendar,
  Download,
  FileSpreadsheet,
  Loader2,
  PenTool,
  Stamp,
  Upload,
} from "lucide-react";
import { EmptyState, ErrorBanner, toast } from "@/components/ui/states";
import type { RoleCode } from "@/lib/enums";

interface TeachingAssignmentOption {
  id: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  classRoomId: string;
  className: string;
  gradeLevel: number;
}

interface MaterialItem {
  id: string;
  monthNumber: number;
  yearNumber: number;
  title: string;
  fileUrl: string;
  fileName: string;
  summaryNotes: string | null;
  parsedRows: Array<{
    pertemuan: string;
    tanggal: string;
    kompetensi: string;
    ringkasanMateri: string;
    metode: string;
    targetCapaian: string;
  }>;
  teacher: { id: string; fullName: string } | null;
  subject: { id: string; code: string; name: string } | null;
  classRoom: { id: string; name: string } | null;
}

interface EraporTemplateItem {
  id: string;
  name: string;
  fileUrl: string;
  fileName: string;
  headerTitle: string | null;
  footerNote: string | null;
  isActive: boolean;
  updatedAt: string;
}

interface HomeroomEventItem {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  status: string;
  signatureUrl: string | null;
  classRoom: { id: string; name: string } | null;
  academicYear: { id: string; name: string } | null;
  teacher: { id: string; fullName: string; signatureUrl: string | null } | null;
}

const MONTH_NAMES = [
  "",
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

export function EraporMaterialsTab({
  assignments,
}: {
  assignments: TeachingAssignmentOption[];
}) {
  const queryClient = useQueryClient();
  const [teachingAssignmentId, setTeachingAssignmentId] = useState(
    assignments[0]?.id ?? "",
  );
  const [monthNumber, setMonthNumber] = useState<number>(
    new Date().getMonth() + 1,
  );
  const [yearNumber, setYearNumber] = useState<number>(
    new Date().getFullYear(),
  );
  const [title, setTitle] = useState("");
  const [summaryNotes, setSummaryNotes] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const materialsQuery = useQuery<MaterialItem[]>({
    queryKey: ["erapor-monthly-materials"],
    queryFn: async () => {
      const res = await fetch("/api/v1/erapor/materials", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal memuat materi bulanan");
      }
      return json.data as MaterialItem[];
    },
  });

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!selectedFile) throw new Error("Pilih file Excel (.xlsx) terlebih dahulu");
      const targetAssign = teachingAssignmentId || assignments[0]?.id;
      if (!targetAssign) {
        throw new Error("Penugasan mengajar wajib dipilih");
      }
      const fd = new FormData();
      fd.set("teachingAssignmentId", targetAssign);
      fd.set("monthNumber", String(monthNumber));
      fd.set("yearNumber", String(yearNumber));
      fd.set("title", title.trim());
      if (summaryNotes.trim()) fd.set("summaryNotes", summaryNotes.trim());
      fd.set("file", selectedFile);

      const res = await fetch("/api/v1/erapor/materials", {
        method: "POST",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal mengunggah Excel materi");
      }
      return json.data;
    },
    onSuccess: () => {
      toast.success(
        "Excel Materi Bulanan Tersimpan!",
        "Data materi berhasil diparsing dan disimpan ke dashboard mata pelajaran.",
      );
      setTitle("");
      setSummaryNotes("");
      setSelectedFile(null);
      queryClient.invalidateQueries({ queryKey: ["erapor-monthly-materials"] });
    },
    onError: (err: Error) => toast.error("Upload materi gagal", err.message),
  });

  return (
    <div className="space-y-6">
      <div className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
        <div>
          <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
            Excel Materi Pembelajaran Bulanan Guru Mapel
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Unggah rekap rencana & capaian materi bulanan (.xlsx) untuk melengkapi deskripsi kompetensi E-Rapor dan arsip dashboard mata pelajaran Anda.
          </p>
        </div>
        <a
          href="/api/v1/erapor/materials/template"
          download="template-materi-pembelajaran-bulanan-educore.xlsx"
          className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
        >
          <Download className="h-3.5 w-3.5" />
          Unduh Template Excel (.xlsx)
        </a>
      </div>

      {assignments.length > 0 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            uploadMutation.mutate();
          }}
          className="glass-panel space-y-4 rounded-2xl p-5"
        >
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            Unggah Excel Materi Bulanan
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label
                htmlFor="mat-assign"
                className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]"
              >
                Mata Pelajaran & Kelas Diampu
              </label>
              <select
                id="mat-assign"
                value={teachingAssignmentId || assignments[0]?.id || ""}
                onChange={(e) => setTeachingAssignmentId(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
              >
                {assignments.map((a) => (
                  <option key={a.id} value={a.id}>
                    [{a.subjectCode}] {a.subjectName} — {a.className}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="mat-month"
                className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]"
              >
                Bulan
              </label>
              <select
                id="mat-month"
                value={monthNumber}
                onChange={(e) => setMonthNumber(Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
              >
                {MONTH_NAMES.slice(1).map((m, idx) => (
                  <option key={m} value={idx + 1}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="mat-year"
                className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]"
              >
                Tahun
              </label>
              <input
                id="mat-year"
                type="number"
                value={yearNumber}
                onChange={(e) => setYearNumber(Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="mat-title"
                className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]"
              >
                Judul Paket Materi
              </label>
              <input
                id="mat-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Modul REST API & Autentikasi Desember"
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="mat-summary"
                className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]"
              >
                Catatan Singkat untuk E-Rapor
              </label>
              <input
                id="mat-summary"
                type="text"
                value={summaryNotes}
                onChange={(e) => setSummaryNotes(e.target.value)}
                placeholder="Ringkasan pencapaian kompetensi bulan ini..."
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--accent)]">
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              <span>
                {selectedFile ? selectedFile.name : "Pilih atau drop file .xlsx materi bulanan"}
              </span>
              <input
                type="file"
                accept=".xlsx"
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                className="hidden"
              />
            </label>

            <button
              type="submit"
              disabled={uploadMutation.isPending || !selectedFile || !title.trim()}
              className="btn-primary disabled:opacity-50"
            >
              {uploadMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              Simpan Materi Excel
            </button>
          </div>
        </form>
      )}

      <div className="glass-panel rounded-2xl p-5">
        <h3 className="mb-3 text-sm font-bold text-[var(--text-primary)]">
          Arsip Materi Pembelajaran Bulanan ({materialsQuery.data?.length ?? 0})
        </h3>
        {materialsQuery.isLoading ? (
          <p className="py-4 text-xs text-[var(--text-secondary)]">Memuat arsip materi...</p>
        ) : materialsQuery.isError ? (
          <ErrorBanner message={materialsQuery.error.message} />
        ) : !materialsQuery.data?.length ? (
          <EmptyState
            icon={<FileSpreadsheet className="h-6 w-6" />}
            title="Belum ada Excel materi bulanan"
            description="Unduh template .xlsx lalu unggah materi pembelajaran per bulan untuk kelas yang Anda ajar."
          />
        ) : (
          <div className="space-y-3">
            {materialsQuery.data.map((m) => (
              <div
                key={m.id}
                className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 font-semibold text-[var(--accent)]">
                        {MONTH_NAMES[m.monthNumber]} {m.yearNumber}
                      </span>
                      <span className="font-semibold text-[var(--text-primary)]">
                        [{m.subject?.code ?? "-"}] {m.subject?.name ?? "-"} — {m.classRoom?.name ?? "-"}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-bold text-[var(--text-primary)]">{m.title}</p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Guru: {m.teacher?.fullName ?? "-"} • {m.parsedRows?.length ?? 0} pertemuan tercatat
                      {m.summaryNotes ? ` • "${m.summaryNotes}"` : ""}
                    </p>
                  </div>
                  <a
                    href={m.fileUrl}
                    download={m.fileName}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-semibold hover:border-[var(--accent)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {m.fileName}
                  </a>
                </div>
                {Array.isArray(m.parsedRows) && m.parsedRows.length > 0 && (
                  <div className="mt-3 overflow-x-auto rounded-lg border border-[var(--border-default)]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                        <tr>
                          <th className="px-2.5 py-1.5">Pertemuan</th>
                          <th className="px-2.5 py-1.5">Tanggal</th>
                          <th className="px-2.5 py-1.5">Kompetensi / Topik</th>
                          <th className="px-2.5 py-1.5">Target Capaian E-Rapor</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-default)]">
                        {m.parsedRows.slice(0, 5).map((r, i) => (
                          <tr key={i}>
                            <td className="px-2.5 py-1.5 font-medium">{r.pertemuan}</td>
                            <td className="px-2.5 py-1.5 font-mono">{r.tanggal}</td>
                            <td className="px-2.5 py-1.5">{r.kompetensi}</td>
                            <td className="px-2.5 py-1.5 text-[var(--text-secondary)]">
                              {r.targetCapaian}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function EraporGovernanceTab({
  roleCode,
  classRooms,
}: {
  roleCode?: RoleCode;
  classRooms: Array<{ id: string; name: string }>;
}) {
  const queryClient = useQueryClient();
  const isWakasekOrAdmin =
    roleCode === "ADMIN" || roleCode === "WAKIL_KEPALA_SEKOLAH";

  // Template upload state (Wakasek Kurikulum / Admin)
  const [tplName, setTplName] = useState("Template Resmi E-Rapor SMK Nusantara Jakarta");
  const [tplHeaderTitle, setTplHeaderTitle] = useState(
    "Laporan Capaian Kompetensi Peserta Didik (E-Rapor)",
  );
  const [tplFooterNote, setTplFooterNote] = useState(
    "Dokumen resmi diterbitkan melalui EduCore Suite SMK Nusantara Jakarta.",
  );
  const [tplFile, setTplFile] = useState<File | null>(null);

  // Homeroom event state (Wakasek / Admin)
  const [evTitle, setEvTitle] = useState("Penugasan Wali Kelas Tahun Ajaran Aktif");
  const [evClassId, setEvClassId] = useState(classRooms[0]?.id ?? "");
  const [evTeacherId, setEvTeacherId] = useState("");
  const [evStart, setEvStart] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [evEnd, setEvEnd] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 6);
    return d.toISOString().slice(0, 10);
  });

  // Signatures & stamp state
  const [walasSigFile, setWalasSigFile] = useState<File | null>(null);
  const [principalSigFile, setPrincipalSigFile] = useState<File | null>(null);
  const [stampFile, setStampFile] = useState<File | null>(null);

  const templatesQuery = useQuery<EraporTemplateItem[]>({
    queryKey: ["erapor-templates"],
    queryFn: async () => {
      const res = await fetch("/api/v1/erapor/templates", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json?.error?.message ?? "Gagal");
      return json.data as EraporTemplateItem[];
    },
  });

  const homeroomEventsQuery = useQuery<HomeroomEventItem[]>({
    queryKey: ["erapor-homeroom-events"],
    queryFn: async () => {
      const res = await fetch("/api/v1/erapor/homeroom-events", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json?.error?.message ?? "Gagal");
      return json.data as HomeroomEventItem[];
    },
  });

  const teachersQuery = useQuery<Array<{ id: string; fullName: string; nip: string | null }>>({
    queryKey: ["teachers-for-homeroom-events"],
    enabled: isWakasekOrAdmin,
    queryFn: async () => {
      const res = await fetch("/api/v1/teachers?limit=100", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) return [];
      return json.data;
    },
  });

  const uploadTemplateMutation = useMutation({
    mutationFn: async () => {
      if (!tplFile) throw new Error("Pilih file template (.xlsx / .pdf / .png / .jpg)");
      const fd = new FormData();
      fd.set("name", tplName);
      fd.set("headerTitle", tplHeaderTitle);
      fd.set("footerNote", tplFooterNote);
      fd.set("isActive", "true");
      fd.set("file", tplFile);
      const res = await fetch("/api/v1/erapor/templates", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json?.error?.message ?? "Gagal upload template");
      return json.data;
    },
    onSuccess: () => {
      toast.success("Template E-Rapor berhasil diunggah & diaktifkan!");
      setTplFile(null);
      queryClient.invalidateQueries({ queryKey: ["erapor-templates"] });
    },
    onError: (err: Error) => toast.error("Upload template gagal", err.message),
  });

  const createHomeroomEventMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/v1/erapor/homeroom-events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: evTitle,
          classRoomId: evClassId || classRooms[0]?.id,
          teacherId: evTeacherId,
          startsAt: new Date(`${evStart}T00:00:00+07:00`).toISOString(),
          endsAt: new Date(`${evEnd}T23:59:59+07:00`).toISOString(),
          status: "ACTIVE",
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json?.error?.message ?? "Gagal menyimpan event");
      return json.data;
    },
    onSuccess: () => {
      toast.success("Event Wali Kelas ditetapkan & disinkronkan dengan kelas!");
      queryClient.invalidateQueries({ queryKey: ["erapor-homeroom-events"] });
    },
    onError: (err: Error) => toast.error("Gagal menetapkan Event Wali Kelas", err.message),
  });

  const uploadSignatureMutation = useMutation({
    mutationFn: async ({
      kind,
      file,
    }: {
      kind: "WALAS_TEACHER" | "PRINCIPAL" | "SCHOOL_STAMP";
      file: File;
    }) => {
      const fd = new FormData();
      fd.set("kind", kind);
      fd.set("file", file);
      const res = await fetch("/api/v1/erapor/signatures", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json?.error?.message ?? "Upload gagal");
      return json.data;
    },
    onSuccess: (_data, vars) => {
      toast.success(
        vars.kind === "SCHOOL_STAMP"
          ? "Stempel Sekolah Tersimpan!"
          : vars.kind === "PRINCIPAL"
            ? "Tanda Tangan Kepala Sekolah Tersimpan!"
            : "Tanda Tangan Wali Kelas Tersimpan!",
      );
      setWalasSigFile(null);
      setPrincipalSigFile(null);
      setStampFile(null);
      queryClient.invalidateQueries({ queryKey: ["erapor-homeroom-events"] });
    },
    onError: (err: Error) => toast.error("Upload tanda tangan/stempel gagal", err.message),
  });

  return (
    <div className="space-y-6">
      {/* Digital Signatures & School Stamp */}
      <div className="glass-panel space-y-4 rounded-2xl p-5">
        <div className="flex items-center gap-2">
          <PenTool className="h-5 w-5 text-[var(--accent)]" />
          <div>
            <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
              Unggah Tanda Tangan Digital & Stempel Sekolah (PNG/JPG)
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Tanda tangan Wali Kelas, Kepala Sekolah, dan Stempel otomatis dicetak langsung pada PDF E-Rapor siswa.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* Teacher / Walas signature */}
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-2.5">
            <p className="text-xs font-bold text-[var(--text-primary)]">
              Tanda Tangan Saya (Wali Kelas / Guru)
            </p>
            <input
              type="file"
              accept=".png,.jpg,.jpeg"
              onChange={(e) => setWalasSigFile(e.target.files?.[0] ?? null)}
              className="w-full text-xs"
            />
            <button
              type="button"
              disabled={!walasSigFile || uploadSignatureMutation.isPending}
              onClick={() =>
                walasSigFile &&
                uploadSignatureMutation.mutate({ kind: "WALAS_TEACHER", file: walasSigFile })
              }
              className="btn-primary w-full justify-center text-xs disabled:opacity-50"
            >
              Simpan TTD Wali Kelas
            </button>
          </div>

          {isWakasekOrAdmin && (
            <>
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-2.5">
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  Tanda Tangan Kepala Sekolah
                </p>
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg"
                  onChange={(e) => setPrincipalSigFile(e.target.files?.[0] ?? null)}
                  className="w-full text-xs"
                />
                <button
                  type="button"
                  disabled={!principalSigFile || uploadSignatureMutation.isPending}
                  onClick={() =>
                    principalSigFile &&
                    uploadSignatureMutation.mutate({ kind: "PRINCIPAL", file: principalSigFile })
                  }
                  className="btn-secondary w-full justify-center text-xs disabled:opacity-50"
                >
                  Simpan TTD Kepala Sekolah
                </button>
              </div>

              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-2.5">
                <p className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                  <Stamp className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Stempel Resmi Sekolah
                </p>
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg"
                  onChange={(e) => setStampFile(e.target.files?.[0] ?? null)}
                  className="w-full text-xs"
                />
                <button
                  type="button"
                  disabled={!stampFile || uploadSignatureMutation.isPending}
                  onClick={() =>
                    stampFile &&
                    uploadSignatureMutation.mutate({ kind: "SCHOOL_STAMP", file: stampFile })
                  }
                  className="btn-secondary w-full justify-center text-xs disabled:opacity-50"
                >
                  Simpan Stempel Sekolah
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Wakasek Kurikulum Template Upload */}
      {isWakasekOrAdmin && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            uploadTemplateMutation.mutate();
          }}
          className="glass-panel space-y-4 rounded-2xl p-5"
        >
          <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
            Template E-Rapor Sekolah (Wakil Bidang Kurikulum)
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="text"
              value={tplName}
              onChange={(e) => setTplName(e.target.value)}
              placeholder="Nama template..."
              required
              className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
            />
            <input
              type="text"
              value={tplHeaderTitle}
              onChange={(e) => setTplHeaderTitle(e.target.value)}
              placeholder="Judul Header Rapor..."
              className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
            />
            <input
              type="text"
              value={tplFooterNote}
              onChange={(e) => setTplFooterNote(e.target.value)}
              placeholder="Catatan kaki rapor..."
              className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="file"
              accept=".xlsx,.pdf,.png,.jpg,.jpeg"
              onChange={(e) => setTplFile(e.target.files?.[0] ?? null)}
              className="text-xs"
            />
            <button
              type="submit"
              disabled={!tplFile || uploadTemplateMutation.isPending}
              className="btn-primary disabled:opacity-50"
            >
              Unggah & Aktifkan Template
            </button>
          </div>

          {templatesQuery.data && templatesQuery.data.length > 0 && (
            <div className="space-y-2 border-t border-[var(--border-default)] pt-3">
              {templatesQuery.data.map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-[var(--text-primary)]">{tpl.name}</span>{" "}
                    {tpl.isActive && (
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                        AKTIF
                      </span>
                    )}
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Header: {tpl.headerTitle ?? "-"} • File: {tpl.fileName}
                    </p>
                  </div>
                  <a href={tpl.fileUrl} download={tpl.fileName} className="text-[var(--accent)] underline">
                    Unduh
                  </a>
                </div>
              ))}
            </div>
          )}
        </form>
      )}

      {/* Event Wali Kelas (Yearly Rotation) */}
      <div className="glass-panel space-y-4 rounded-2xl p-5">
        <div className="flex items-center gap-2">
          <Calendar className="h-5 w-5 text-[var(--accent)]" />
          <div>
            <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
              Event Penugasan Wali Kelas (Rotasi Kenaikan Kelas)
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Mengatur wali kelas berbasis event periodik agar pergantian wali kelas tiap naik kelas tetap menjaga riwayat tanda tangan rapor sebelumnya.
            </p>
          </div>
        </div>

        {isWakasekOrAdmin && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createHomeroomEventMutation.mutate();
            }}
            className="grid grid-cols-1 gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-4 sm:grid-cols-5"
          >
            <input
              type="text"
              value={evTitle}
              onChange={(e) => setEvTitle(e.target.value)}
              placeholder="Judul Event Wali Kelas"
              required
              className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs sm:col-span-2"
            />
            <select
              value={evClassId || classRooms[0]?.id || ""}
              onChange={(e) => setEvClassId(e.target.value)}
              className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
            >
              {classRooms.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={evTeacherId}
              onChange={(e) => setEvTeacherId(e.target.value)}
              required
              className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
            >
              <option value="">Pilih Wali Kelas...</option>
              {(teachersQuery.data ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.fullName}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={createHomeroomEventMutation.isPending || !evTeacherId}
              className="btn-primary justify-center text-xs disabled:opacity-50"
            >
              Tetapkan Event
            </button>
            <div className="flex items-center gap-2 text-xs sm:col-span-5">
              <span>Periode:</span>
              <input
                type="date"
                value={evStart}
                onChange={(e) => setEvStart(e.target.value)}
                className="rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1"
              />
              <span>s.d.</span>
              <input
                type="date"
                value={evEnd}
                onChange={(e) => setEvEnd(e.target.value)}
                className="rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1"
              />
            </div>
          </form>
        )}

        <div className="space-y-2">
          {(homeroomEventsQuery.data ?? []).map((ev) => (
            <div
              key={ev.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-default)] px-4 py-2.5 text-xs"
            >
              <div>
                <span className="font-bold text-[var(--text-primary)]">
                  {ev.classRoom?.name ?? "-"}
                </span>{" "}
                — Wali Kelas: <strong>{ev.teacher?.fullName ?? "-"}</strong> ({ev.title})
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {new Date(ev.startsAt).toLocaleDateString("id-ID")} s.d.{" "}
                  {new Date(ev.endsAt).toLocaleDateString("id-ID")} • Status:{" "}
                  <strong>{ev.status}</strong> • TTD:{" "}
                  {ev.signatureUrl || ev.teacher?.signatureUrl
                    ? "Tersedia"
                    : "Belum diunggah"}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
