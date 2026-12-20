"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Award,
  BookOpenCheck,
  Compass,
  FileSpreadsheet,
  HelpCircle,
  QrCode,
  Scale,
  Search,
  UserCircle,
  ChevronDown,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { StudentDashboardSummary } from "./types";

interface StudentReactiveGuidanceProps {
  data: StudentDashboardSummary;
}

interface GuidanceTaskItem {
  id: string;
  category: "ABSENSI" | "EPOIN" | "UJIAN" | "AKADEMIK" | "AKUN";
  title: string;
  where: string;
  steps: string;
  href: string;
  cta: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
}

const STUDENT_TASK_GUIDE: GuidanceTaskItem[] = [
  {
    id: "qr-attendance",
    category: "ABSENSI",
    title: "Absen masuk kelas dengan QR Code",
    where: "Menu Absensi Digital → Absen QR Kelas",
    steps: "Buka halaman Absensi Digital, pindai QR dari guru dengan kamera atau masukkan token kelas untuk tercatat Hadir.",
    href: "/attendance",
    cta: "Buka Absensi QR",
    keywords: "absen hadir qr scan kamera token kelas sakit izin alpha",
    icon: QrCode,
  },
  {
    id: "epoin-appeal",
    category: "EPOIN",
    title: "Ajukan banding jika poin pelanggaran keliru",
    where: "Menu E-Poin → Ringkasan & Ledger",
    steps: "Cari catatan pelanggaran Anda lalu klik tombol Ajukan Banding, tulis alasan yang jelas, dan pantau statusnya di tab Riwayat Banding.",
    href: "/epoin",
    cta: "Buka E-Poin",
    keywords: "banding poin pelanggaran salah sp keberatan protes",
    icon: Scale,
  },
  {
    id: "epoin-pdf",
    category: "EPOIN",
    title: "Cek saldo poin & cetak Rapor Poin PDF",
    where: "Menu E-Poin → Cetak Rapor Poin (PDF)",
    steps: "Lihat rincian prestasi, pelanggaran, status pembinaan, serta unduh ringkasan PDF resmi untuk arsip atau konsultasi wali kelas.",
    href: "/epoin",
    cta: "Lihat Rapor Poin",
    keywords: "cetak pdf rapor poin prestasi teladan sp leaderboard",
    icon: Award,
  },
  {
    id: "cbt-exam",
    category: "UJIAN",
    title: "Kerjakan ujian sekolah berbasis komputer (CBT)",
    where: "Menu CBT / Ujian → Daftar Ujian",
    steps: "Pilih ujian yang berstatus Berlangsung/Terjadwal, baca aturan waktu, lalu klik Mulai Ujian. Jawaban tersimpan otomatis.",
    href: "/cbt",
    cta: "Buka Ujian CBT",
    keywords: "ujian cbt tes ulangan pts pas soal nilai",
    icon: BookOpenCheck,
  },
  {
    id: "erapor-view",
    category: "AKADEMIK",
    title: "Lihat nilai akhir & unduh E-Rapor",
    where: "Menu E-Rapor → Rapor Terbit",
    steps: "Setelah wali kelas menerbitkan rapor semester aktif, Anda dapat melihat rincian nilai per mapel dan mengunduh file PDF.",
    href: "/erapor",
    cta: "Buka E-Rapor",
    keywords: "rapor nilai akhir semester mapel pdf",
    icon: FileSpreadsheet,
  },
  {
    id: "profile-security",
    category: "AKUN",
    title: "Ubah foto profil atau ganti password",
    where: "Menu Profil Saya → Tab Profil / Keamanan",
    steps: "Unggah foto formal di tab Profil atau perbarui kata sandi dengan indikator keamanan di tab Keamanan.",
    href: "/profile",
    cta: "Buka Profil Saya",
    keywords: "profil foto password sandi akun nis kelas",
    icon: UserCircle,
  },
];

export interface ReactiveTip {
  id: string;
  tone: "info" | "warning" | "success";
  badge: string;
  title: string;
  description: string;
  href: string;
  cta: string;
}

export function buildReactiveStudentTips(
  data: StudentDashboardSummary,
): ReactiveTip[] {
  const tips: ReactiveTip[] = [];
  const activeSemesterNum = data.activeSemester?.number === 2 ? 2 : 1;
  const activeAttendance =
    activeSemesterNum === 2
      ? data.attendanceBySemester.semester2
      : data.attendanceBySemester.semester1;

  if (data.upcomingExams.length > 0) {
    const nextExam = data.upcomingExams[0]!;
    tips.push({
      id: "exam-ready",
      tone: "info",
      badge: "Ujian Aktif",
      title: `${data.upcomingExams.length} ujian CBT tersedia (${nextExam.title})`,
      description:
        "Buka menu CBT / Ujian untuk memeriksa jadwal dan mulai mengerjakan sebelum batas waktu berakhir.",
      href: "/cbt",
      cta: "Ke Ruang Ujian",
    });
  }

  if (
    data.epoin.guidanceTier === "SP_1" ||
    data.epoin.guidanceTier === "SP_2" ||
    data.epoin.guidanceTier === "SP_3" ||
    data.epoin.netScore < 0
  ) {
    tips.push({
      id: "epoin-attention",
      tone: "warning",
      badge: "Perlu Perhatian",
      title: `Saldo E-Poin ${data.epoin.netScore} (${data.epoin.guidanceTier.replace("_", " ")})`,
      description:
        "Periksa daftar pelanggaran di halaman E-Poin. Jika ada pencatatan yang tidak sesuai, gunakan tombol Ajukan Banding.",
      href: "/epoin",
      cta: "Cek & Banding",
    });
  } else if (data.epoin.guidanceTier === "TELADAN") {
    tips.push({
      id: "epoin-teladan",
      tone: "success",
      badge: "Predikat Teladan",
      title: `Skor disiplin Anda +${data.epoin.netScore}`,
      description:
        "Pertahankan catatan prestasi Anda. Anda dapat mengunduh Rapor Poin PDF di menu E-Poin kapan saja.",
      href: "/epoin",
      cta: "Cetak Rapor Poin",
    });
  }

  if (activeAttendance.total === 0 || activeAttendance.percentage < 85) {
    tips.push({
      id: "attendance-guide",
      tone: "info",
      badge: "Absensi Kelas",
      title:
        activeAttendance.total === 0
          ? "Belum ada absensi tercatat semester ini"
          : `Kehadiran semester saat ini ${activeAttendance.percentage}%`,
      description:
        "Saat berada di kelas, buka Absensi Digital lalu gunakan Absen QR Kelas agar kehadiran langsung tercatat.",
      href: "/attendance",
      cta: "Buka Absensi QR",
    });
  }

  if (tips.length === 0) {
    tips.push({
      id: "all-good",
      tone: "success",
      badge: "Status Baik",
      title: "Kehadiran & kedisiplinan Anda terjaga",
      description:
        "Gunakan panduan di bawah bila Anda ingin scan QR kelas, cek E-Rapor, atau memperbarui profil akun.",
      href: "/attendance",
      cta: "Cek Absensi QR",
    });
  }

  return tips.slice(0, 2);
}

export function StudentReactiveGuidance({
  data,
}: StudentReactiveGuidanceProps) {
  const [query, setQuery] = useState("");
  const [guideOpen, setGuideOpen] = useState(false);

  const reactiveTips = useMemo(() => buildReactiveStudentTips(data), [data]);

  const filteredTasks = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return STUDENT_TASK_GUIDE;
    return STUDENT_TASK_GUIDE.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.where.toLowerCase().includes(q) ||
        item.steps.toLowerCase().includes(q) ||
        item.keywords.includes(q),
    );
  }, [query]);

  return (
    <section
      aria-labelledby="student-guidance-heading"
      className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
            <Compass className="h-4 w-4" />
          </div>
          <div>
            <h3
              id="student-guidance-heading"
              className="font-display text-sm font-bold text-[var(--text-primary)] sm:text-base"
            >
              Panduan Aksi untuk Anda
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Rekomendasi otomatis sesuai kondisi akun &amp; penunjuk menu cepat
            </p>
          </div>
        </div>

        <button
          type="button"
          data-tour="student-guidance-toggle"
          onClick={() => setGuideOpen((v) => !v)}
          aria-expanded={guideOpen}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)]"
        >
          <HelpCircle className="h-3.5 w-3.5 text-[var(--accent)]" />
          {guideOpen ? "Tutup Petunjuk Menu" : "Mau melakukan apa?"}
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 transition-transform",
              guideOpen && "rotate-180",
            )}
          />
        </button>
      </div>

      {/* Reactive Tips based on current student state */}
      <div className="mt-3.5 grid grid-cols-1 gap-3 md:grid-cols-2">
        {reactiveTips.map((tip) => (
          <div
            key={tip.id}
            className={cn(
              "flex flex-col justify-between gap-3 rounded-lg border p-3.5 sm:flex-row sm:items-center",
              tip.tone === "warning"
                ? "border-amber-500/35 bg-amber-500/10"
                : tip.tone === "success"
                  ? "border-emerald-500/30 bg-emerald-500/10"
                  : "border-[var(--border-default)] bg-[var(--bg-subtle)]/60",
            )}
          >
            <div className="min-w-0">
              <span
                className={cn(
                  "inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                  tip.tone === "warning"
                    ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                    : tip.tone === "success"
                      ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                      : "bg-[var(--accent-soft)] text-[var(--accent)]",
                )}
              >
                {tip.badge}
              </span>
              <p className="mt-1.5 text-sm font-semibold text-[var(--text-primary)]">
                {tip.title}
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                {tip.description}
              </p>
            </div>

            <Link
              href={tip.href}
              className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--accent-foreground)] transition-colors hover:bg-[var(--accent-hover)]"
            >
              {tip.cta}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ))}
      </div>

      {/* Interactive "Where to do what" directory */}
      {(guideOpen || query.trim().length > 0) && (
        <div className="mt-4 border-t border-[var(--border-default)] pt-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (!guideOpen) setGuideOpen(true);
              }}
              placeholder="Cari bantuan cepat (contoh: absen QR, banding, ujian, rapor, password)..."
              aria-label="Cari panduan menu siswa"
              className="min-h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] pr-3 pl-9 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {filteredTasks.length === 0 ? (
              <p className="col-span-full py-3 text-center text-xs text-[var(--text-secondary)]">
                Tidak ada panduan yang cocok dengan kata kunci tersebut.
              </p>
            ) : (
              filteredTasks.map((task) => {
                const Icon = task.icon;
                return (
                  <div
                    key={task.id}
                    className="flex flex-col justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3"
                  >
                    <div>
                      <div className="flex items-start gap-2.5">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--accent-soft)] text-[var(--accent)]">
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[var(--text-primary)]">
                            {task.title}
                          </p>
                          <p className="mt-0.5 text-[11px] font-medium text-[var(--accent)]">
                            {task.where}
                          </p>
                        </div>
                      </div>
                      <p className="mt-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                        {task.steps}
                      </p>
                    </div>

                    <Link
                      href={task.href}
                      className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline"
                    >
                      {task.cta}
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </section>
  );
}
