"use client";

import React from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  User,
  GraduationCap,
  Phone,
  MapPin,
  Calendar,
  Users,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PdfDownloadButton } from "@/components/shared/PdfDownloadButton";
import { CardSkeleton, ErrorBanner } from "@/components/ui/states";

interface StudentDetail {
  id: string;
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
  guardians: {
    id: string;
    relation: string;
    fullName: string;
    phone: string;
    email: string | null;
    occupation: string | null;
  }[];
  enrollments: {
    id: string;
    isActive: boolean;
    classRoom: {
      id: string;
      name: string;
      gradeLevel: number;
      major: { id: string; code: string; name: string };
    };
    academicYear: {
      id: string;
      name: string;
    };
  }[];
}

const RELATION_LABELS: Record<string, string> = {
  FATHER: "Ayah",
  MOTHER: "Ibu",
  GUARDIAN: "Wali",
};

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Aktif",
  GRADUATED: "Lulus",
  TRANSFERRED: "Pindah",
  SUSPENDED: "Non-Aktif",
};

export default function StudentDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const studentId = params?.id ?? "";

  const {
    data: student,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<StudentDetail>({
    queryKey: ["student-detail", studentId],
    enabled: Boolean(studentId),
    queryFn: async () => {
      const res = await fetch(`/api/v1/students/${studentId}`);
      const json = (await res.json()) as {
        success: boolean;
        data?: StudentDetail;
        error?: { message?: string };
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error?.message ?? "Gagal memuat detail siswa");
      }
      return json.data;
    },
  });

  const activeEnrollment = student?.enrollments.find((e) => e.isActive);
  const statusClass = student?.status === "ACTIVE"
    ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
    : "border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300";

  return (
    <AppShell
      breadcrumbs={[
        { label: "Akademik & Kesiswaan" },
        { label: "Data Siswa", href: "/students" },
        { label: student?.fullName ?? "Detail Siswa" },
      ]}
    >
      <div className="mx-auto max-w-[96rem] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => router.push("/students")}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            <ArrowLeft className="h-4 w-4" />
            Kembali ke Daftar Siswa
          </button>
          {student ? (
            <PdfDownloadButton
              url={`/api/v1/students/${student.id}/pdf`}
              fallbackFilename={`profil-siswa-${student.nis}.pdf`}
              label="Unduh Biodata PDF"
              variant="primary"
            />
          ) : null}
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
        ) : isError ? (
          <ErrorBanner
            message={
              error instanceof Error
                ? error.message
                : "Gagal memuat detail siswa"
            }
            onRetry={() => void refetch()}
          />
        ) : student ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            {/* Profile Card */}
            <div className="rounded-[1.25rem] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-sm lg:col-span-2">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-default)] pb-5">
                <div className="flex items-center gap-4">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
                    <User className="h-7 w-7" />
                  </div>
                  <div>
                    <h1 className="font-display text-xl font-bold text-[var(--text-primary)]">
                      {student.fullName}
                    </h1>
                    <p className="font-mono text-xs text-[var(--text-secondary)]">
                      NIS: {student.nis}
                      {student.nisn ? ` • NISN: ${student.nisn}` : ""}
                    </p>
                  </div>
                </div>
                <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium ${statusClass}`}>
                  {STATUS_LABELS[student.status] ?? student.status}
                </span>
              </div>

              <div className="mt-5 school-agenda rounded-xl border px-4 py-3">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0" />
                  <p className="text-sm leading-relaxed text-[var(--agenda-muted)]">Ringkasan ini membantu memeriksa status siswa. Data wali dan kontak berada di panel terpisah karena bersifat sensitif.</p>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex items-start gap-3">
                  <GraduationCap className="mt-0.5 h-4 w-4 text-[var(--text-secondary)]" />
                  <div>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Kelas Saat Ini
                    </p>
                    <p className="text-sm font-medium text-[var(--text-primary)]">
                      {activeEnrollment
                        ? `${activeEnrollment.classRoom.name} (${activeEnrollment.classRoom.major.name})`
                        : "Belum ditempatkan"}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <Calendar className="mt-0.5 h-4 w-4 text-[var(--text-secondary)]" />
                  <div>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Tempat, Tanggal Lahir
                    </p>
                    <p className="text-sm font-medium text-[var(--text-primary)]">
                      {student.birthPlace || "-"}
                      {student.birthDate
                        ? `, ${new Date(student.birthDate).toLocaleDateString("id-ID")}`
                        : ""}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <Phone className="mt-0.5 h-4 w-4 text-[var(--text-secondary)]" />
                  <div>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Telepon
                    </p>
                    <p className="text-sm font-medium text-[var(--text-primary)]">
                      {student.phone || "-"}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <Mail className="mt-0.5 h-4 w-4 text-[var(--text-secondary)]" />
                  <div>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Akun Login
                    </p>
                    <p className="text-sm font-medium text-[var(--text-primary)]">
                      @{student.user.username}
                      {student.user.email ? ` (${student.user.email})` : ""}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3 sm:col-span-2">
                  <MapPin className="mt-0.5 h-4 w-4 text-[var(--text-secondary)]" />
                  <div>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Alamat
                    </p>
                    <p className="text-sm font-medium text-[var(--text-primary)]">
                      {student.address || "-"}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Guardians & Enrollment History */}
            <div className="space-y-6">
              <details open className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
                <summary className="mb-4 flex cursor-pointer list-none items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden">
                  <Users className="h-4 w-4 text-[var(--accent)]" />
                  <h2 className="text-sm text-[var(--text-primary)]">Wali Murid</h2>
                </summary>
                {student.guardians.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Belum ada data wali murid.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {student.guardians.map((g) => (
                      <div
                        key={g.id}
                        className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3"
                      >
                        <div className="flex items-center justify-between">
                          <p className="text-sm font-medium text-[var(--text-primary)]">
                            {g.fullName}
                          </p>
                          <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                            {RELATION_LABELS[g.relation] ?? g.relation}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[var(--text-secondary)]">
                          Telp: {g.phone}
                        </p>
                        {g.occupation && (
                          <p className="text-xs text-[var(--text-secondary)]">
                            Pekerjaan: {g.occupation}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </details>

              <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
                <div className="mb-4 flex items-center gap-2">
                  <GraduationCap className="h-4 w-4 text-[var(--accent)]" />
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Riwayat Penempatan Kelas
                  </h2>
                </div>
                {student.enrollments.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Belum ada riwayat penempatan kelas.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {student.enrollments.map((enr) => (
                      <div
                        key={enr.id}
                        className="flex items-center justify-between rounded-xl border border-[var(--border-default)] px-3 py-2.5 text-xs"
                      >
                        <div>
                          <p className="font-medium text-[var(--text-primary)]">
                            {enr.classRoom.name}
                          </p>
                          <p className="text-[var(--text-secondary)]">
                            TA {enr.academicYear.name}
                          </p>
                        </div>
                        {enr.isActive && (
                          <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                            Aktif
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
