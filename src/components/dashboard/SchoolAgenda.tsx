import Link from "next/link";
import {
  BookOpen,
  BookOpenCheck,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  QrCode,
  Scale,
} from "lucide-react";
import type { DashboardSummary } from "./types";

const STUDENT_QUICK_ACTIONS = [
  { href: "/attendance", label: "Absensi QR", icon: QrCode },
  { href: "/tasks", label: "Tugas Siswa", icon: ClipboardList },
  { href: "/epoin", label: "Banding E-Poin", icon: Scale },
  { href: "/cbt", label: "Ujian CBT", icon: BookOpenCheck },
] as const;

const examDate = new Intl.DateTimeFormat("id-ID", {
  day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

type AgendaAction = {
  module: string;
  href: string;
  label: string;
  detail: string;
  guide: string;
};

export function SchoolAgenda({ data, modules, canApprove }: {
  data?: DashboardSummary;
  modules: readonly string[];
  canApprove: boolean;
}) {
  const student = data?.roleScope === "SISWA" ? data : null;
  const staff = data?.roleScope === "STAFF" ? data : null;
  const nextExam = student?.upcomingExams[0];
  const pending = staff?.kpis.pendingEpoinApprovals ?? 0;
  const actions: AgendaAction[] = student ? [
    {
      module: "CBT", href: "/cbt", label: "Jadwal ujian",
      detail: nextExam ? `${nextExam.title} — ${examDate.format(new Date(nextExam.startAt))} WIB` : "Belum ada ujian terjadwal.",
      guide: "Buka jadwal ujian untuk memeriksa waktu mulai dan durasi sebelum masuk ke ruang ujian.",
    },
    {
      module: "ATTENDANCE", href: "/attendance", label: "Cek kehadiran",
      detail: "Lihat catatan hadir, izin, sakit, dan alpa.",
      guide: "Pilih semester yang ingin dilihat. Jika ada catatan yang keliru, sampaikan tanggalnya kepada wali kelas.",
    },
  ] : staff ? [
    ...(canApprove ? [{
      module: "EPOIN", href: "/epoin", label: "Tinjau catatan E-Poin",
      detail: pending ? `${pending} catatan menunggu persetujuan.` : "Tidak ada catatan yang menunggu persetujuan.",
      guide: "Cocokkan kategori, poin, dan bukti sebelum menyetujui catatan.",
    }] : []),
    ...(staff.roleCode === "STAF_TU" ? [{
      module: "ESURAT", href: "/esurat", label: "Buka agenda surat",
      detail: "Kelola surat masuk dan surat keluar.",
      guide: "Periksa tujuan surat dan isi templat sebelum menerbitkan surat keluar.",
    }] : []),
    {
      module: "ATTENDANCE", href: "/attendance", label: "Buka absensi",
      detail: staff.kpis.todayTotalCount
        ? `${staff.kpis.todayPresentCount} dari ${staff.kpis.todayTotalCount} entri tercatat hadir hari ini.`
        : "Belum ada entri kehadiran hari ini.",
      guide: "Periksa semester, kelas, dan tanggal sebelum membaca atau mencatat kehadiran.",
    },
    {
      module: "EJOURNAL", href: "/ejournal", label: "Buka jurnal mengajar",
      detail: "Lihat catatan pembelajaran per kelas.",
      guide: "Gunakan kelas dan mata pelajaran yang sesuai saat mengisi jurnal.",
    },
  ] : [];
  const visible = actions.filter(({ module }) => modules.includes(module)).slice(0, 2);

  return (
    <section className="school-agenda rounded-2xl border p-5 sm:p-6" aria-labelledby="agenda-title">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-8">
        <div className="flex min-w-0 items-start gap-4 self-center">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-white/70 bg-white/95 p-1.5 shadow-sm sm:h-16 sm:w-16">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/smk-nusantara-logo.svg"
              alt="Logo SMK Nusantara Jakarta"
              className="h-full w-full object-contain"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-[var(--accent)] sm:text-sm">
              <CalendarDays aria-hidden="true" className="size-4 shrink-0" />
              {data?.activeSemester
                ? `${data.activeSemester.academicYearName} / ${data.activeSemester.name}`
                : data ? "Belum ada semester aktif" : "Ringkasan sekolah"}
            </p>
            <h1 id="agenda-title" className="mt-1 break-words font-display text-2xl leading-tight font-bold sm:text-3xl">
              {student ? `Halo, ${student.student.fullName.trim().split(/\s+/)[0]}` : "Agenda sekolah"}
            </h1>
            <p className="mt-1 max-w-sm text-sm leading-relaxed text-[var(--agenda-muted)]">
              {student ? "Cek jadwal ujian, kehadiran, dan catatan E-Poin kamu." : "Mulai dari kegiatan yang perlu kamu cek hari ini."}
            </p>
          </div>
        </div>
        {visible.length > 0 && (
          <div className="min-w-0 border-t border-[var(--agenda-rule)] pt-1 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
            <ul className="divide-y divide-[var(--agenda-rule)]">
              {visible.map(({ href, label, detail }) => (
                <li key={href}>
                  <Link href={href} className="group flex min-h-14 items-center justify-between gap-4 rounded-md py-2.5 hover:underline">
                    <span className="min-w-0 break-words"><span className="block font-semibold">{label}</span><span className="block text-sm text-[var(--agenda-muted)]">{detail}</span></span>
                    <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
            <details className="group mt-1 border-t border-[var(--agenda-rule)]">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md text-sm font-semibold [&::-webkit-details-marker]:hidden">
                <BookOpen aria-hidden="true" className="size-4" /> Panduan singkat
                <ChevronDown aria-hidden="true" className="size-4 motion-safe:transition-transform group-open:rotate-180" />
              </summary>
              <ul className="space-y-2 pb-2 text-sm leading-relaxed text-[var(--agenda-muted)]">
                {visible.map(({ href, guide }) => <li key={href}>{guide}</li>)}
              </ul>
            </details>
          </div>
        )}
      </div>
      {student && (
        <div
          data-tour="student-quick-actions"
          className="mt-4 border-t border-[var(--agenda-rule)] pt-4"
        >
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--agenda-muted)]">
            Aksi Cepat
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {STUDENT_QUICK_ACTIONS.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                className="flex min-h-11 items-center gap-2.5 rounded-xl border border-[var(--agenda-rule)] bg-[var(--glass-bg)] px-3.5 py-2.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] active:scale-[0.98] sm:text-sm"
              >
                <Icon aria-hidden="true" className="size-4 shrink-0 text-[var(--accent)]" />
                <span className="truncate">{label}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
