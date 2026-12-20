"use client";

import React, { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Eye,
  EyeOff,
  AlertCircle,
  Loader2,
  ShieldCheck,
  Layers,
  CheckCircle2,
  KeyRound,
  BookOpen,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { ThemeSwitcher } from "@/components/layout/ThemeSwitcher";
import { SubscriptionConfigurator } from "@/components/subscription/SubscriptionConfigurator";
import { useUiStore, type AccentTheme, type ThemeMode } from "@/stores/ui-store";
import { cn } from "@/lib/utils";

type RoleCode =
  | "SISWA"
  | "GURU"
  | "STAF_TU"
  | "WAKIL_KEPALA_SEKOLAH"
  | "PEMBINA_ESKUL"
  | "ADMIN";

interface RoleOption {
  code: RoleCode;
  label: string;
  identifierLabel: string;
  identifierPlaceholder: string;
}

interface DemoAccountPreset {
  roleCode: RoleCode;
  shortLabel: string;
  identifier: string;
  summary: string;
}

const DEMO_PASSWORD_VALUE = "EduCore2026!";

const DEMO_PRESETS: DemoAccountPreset[] = [
  {
    roleCode: "ADMIN",
    shortLabel: "Admin",
    identifier: "admin",
    summary: "Akses penuh 15 modul & Approval Center AI",
  },
  {
    roleCode: "WAKIL_KEPALA_SEKOLAH",
    shortLabel: "Wakil Kepsek",
    identifier: "197905122005011008",
    summary: "Kurikulum, Proctoring & Penyetuju Aksi AI",
  },
  {
    roleCode: "GURU",
    shortLabel: "Guru",
    identifier: "198501012010011001",
    summary: "Wali Kelas XI RPL 1, E-Rapor & Pengawas CBT",
  },
  {
    roleCode: "STAF_TU",
    shortLabel: "Staf TU",
    identifier: "198803152012012003",
    summary: "Data Siswa, E-Surat & Buku Induk",
  },
  {
    roleCode: "PEMBINA_ESKUL",
    shortLabel: "Pembina Eskul",
    identifier: "199011052015031005",
    summary: "E-Poin & Jurnal Kegiatan Ekstrakurikuler",
  },
  {
    roleCode: "SISWA",
    shortLabel: "Siswa",
    identifier: "2026001",
    summary: "CBT, Absensi Wajah/QR & Banding E-Poin",
  },
];

const ROLE_OPTIONS: RoleOption[] = [
  {
    code: "SISWA",
    label: "Siswa",
    identifierLabel: "NIS",
    identifierPlaceholder: "Masukkan NIS siswa (contoh: 2026001)",
  },
  {
    code: "GURU",
    label: "Guru",
    identifierLabel: "NIP / NUPTK / Username",
    identifierPlaceholder: "Masukkan NIP, NUPTK, atau username",
  },
  {
    code: "STAF_TU",
    label: "Staf TU/TAS",
    identifierLabel: "NIP / NUPTK / Username",
    identifierPlaceholder: "Masukkan NIP, NUPTK, atau username",
  },
  {
    code: "WAKIL_KEPALA_SEKOLAH",
    label: "Wakil Kepala Sekolah",
    identifierLabel: "NIP / NUPTK / Username",
    identifierPlaceholder: "Masukkan NIP, NUPTK, atau username",
  },
  {
    code: "PEMBINA_ESKUL",
    label: "Pembina Eskul",
    identifierLabel: "NIP / NUPTK / Username",
    identifierPlaceholder: "Masukkan NIP, NUPTK, atau username",
  },
  {
    code: "ADMIN",
    label: "Admin",
    identifierLabel: "Username",
    identifierPlaceholder: "Masukkan username administrator",
  },
];

export default function LoginPage() {
  const queryClient = useQueryClient();
  const { setThemeMode, setAccent, setMobileMenuOpen } = useUiStore();

  const [roleCode, setRoleCode] = useState<RoleCode>("SISWA");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [demoNotice, setDemoNotice] = useState<string | null>(null);
  const [showJudgeGuide, setShowJudgeGuide] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function applyDemoPreset(preset: DemoAccountPreset) {
    setRoleCode(preset.roleCode);
    setIdentifier(preset.identifier);
    setPassword(DEMO_PASSWORD_VALUE);
    setErrorMsg(null);
    setDemoNotice(
      `Akun demo ${preset.shortLabel} (${preset.identifier}) diisikan. Klik Masuk untuk mencoba.`,
    );
  }

  const selectedRole =
    ROLE_OPTIONS.find((r) => r.code === roleCode) ?? ROLE_OPTIONS[0]!;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg(null);

    if (!identifier.trim() || !password) {
      setErrorMsg("Harap isi identitas dan kata sandi.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roleCode,
          identifier: identifier.trim(),
          password,
        }),
      });

      const json = await res.json().catch(() => null);

      if (!res.ok || !json?.success) {
        setErrorMsg(
          json?.error?.message ?? "Identitas, role, atau kata sandi salah.",
        );
        return;
      }

      const pref = json.data?.user?.themePreference as
        | { mode?: ThemeMode; accent?: AccentTheme }
        | undefined;
      if (pref?.mode === "light" || pref?.mode === "dark") {
        setThemeMode(pref.mode);
      }
      if (
        pref?.accent === "indigo" ||
        pref?.accent === "emerald" ||
        pref?.accent === "sky" ||
        pref?.accent === "amber" ||
        pref?.accent === "rose"
      ) {
        setAccent(pref.accent);
      }

      const params = new URLSearchParams(window.location.search);
      const redirectParam = params.get("redirect");
      const target =
        redirectParam &&
        redirectParam.startsWith("/") &&
        !redirectParam.startsWith("//")
          ? redirectParam
          : "/";

      // Wipe any previous user's React Query / Router cache before entering workspace
      queryClient.clear();
      setMobileMenuOpen(false);
      window.location.assign(target);
    } catch {
      setErrorMsg("Gagal terhubung ke server. Silakan coba lagi.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="educore-canvas-bg flex min-h-screen items-center justify-center p-4 sm:p-6">
      <div className="glass-elevated w-full max-w-5xl overflow-hidden rounded-3xl shadow-2xl">
        <div className="grid md:grid-cols-12">
        {/* Left Brand Panel */}
        <div className="relative flex flex-col justify-between border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/55 p-6 backdrop-blur-xl sm:p-8 md:col-span-5 md:border-r md:border-b-0">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col items-start gap-2.5">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-[var(--border-default)] bg-white p-2 shadow-sm sm:h-24 sm:w-24">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/smk-nusantara-logo.svg"
                    alt="Logo SMK Nusantara Jakarta"
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 shadow-xs">
                  <span className="text-[10px] font-medium tracking-wide text-[var(--text-secondary)]">
                    supported by
                  </span>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/educore-logo.png"
                    alt="Logo EduCore Suite"
                    className="h-7 w-7 object-contain"
                  />
                  <span className="font-mono text-[10px] font-semibold text-[var(--text-primary)]">
                    educore-suite
                  </span>
                </div>
              </div>
              <ThemeSwitcher />
            </div>

            <div className="mt-5">
              <h1 className="font-display text-lg font-bold tracking-tight text-[var(--text-primary)]">
                SMK Nusantara Jakarta
              </h1>
              <p className="font-mono text-[11px] font-medium text-[var(--accent)]">
                UNIFIED SSO PORTAL
              </p>
            </div>

            <div className="mt-6 space-y-3">
              <p className="font-display text-xl leading-snug font-bold tracking-tight text-[var(--text-primary)]">
                Integrasi Akademik, Kedisiplinan &amp; Tata Kelola Sekolah
                Modern
              </p>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Portal terpadu SMK Nusantara Jakarta untuk Siswa, Guru, Staf TU,
                Wakil Kepala Sekolah, Pembina Ekstrakurikuler, dan Administrator.
              </p>
            </div>
          </div>

          <div className="mt-8 space-y-2.5 border-t border-[var(--border-default)] pt-6">
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span>Sesi terenkripsi &amp; kontrol akses berbasis role (RBAC)</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <Layers className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span>Akademik, Absensi, CBT, E-Rapor &amp; E-Surat terpadu</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span>Portal terstruktur untuk Siswa, Guru &amp; Pimpinan Sekolah</span>
            </div>
            <a
              href="#login-subscription-panel"
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-2 text-xs font-bold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)]"
            >
              Atur Paket Subscription &amp; WA Institusi &darr;
            </a>
          </div>
        </div>

        {/* Right Login Form Panel */}
        <div className="p-6 sm:p-8 md:col-span-7">
          <div className="mb-6">
            <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
              Masuk ke Akun Anda
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Pilih peran Anda terlebih dahulu, lalu masukkan identitas dan kata
              sandi.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            {/* Role Selector Pills */}
            <div>
              <span
                id="role-group-label"
                className="mb-2 block text-xs font-semibold text-[var(--text-primary)]"
              >
                Peran / Role
              </span>
              <div
                role="radiogroup"
                aria-labelledby="role-group-label"
                className="grid grid-cols-2 gap-2 sm:grid-cols-3"
              >
                {ROLE_OPTIONS.map((opt) => {
                  const active = roleCode === opt.code;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        setRoleCode(opt.code);
                        setErrorMsg(null);
                      }}
                      className={cn(
                        "rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-all",
                        active
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] shadow-xs"
                          : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]",
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Dynamic Identifier Input */}
            <div>
              <label
                htmlFor="identifier"
                className="mb-1.5 block text-xs font-semibold text-[var(--text-primary)]"
              >
                {selectedRole.identifierLabel}
              </label>
              <input
                id="identifier"
                name="identifier"
                type="text"
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder={selectedRole.identifierPlaceholder}
                className="h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 font-mono text-sm text-[var(--text-primary)] placeholder:font-sans placeholder:text-xs placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] focus:outline-none"
                required
              />
            </div>

            {/* Password Input with Show/Hide Toggle */}
            <div>
              <label
                htmlFor="password"
                className="mb-1.5 block text-xs font-semibold text-[var(--text-primary)]"
              >
                Kata Sandi
              </label>
              <div className="relative">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan kata sandi"
                  className="h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] pr-10 pl-3 text-sm text-[var(--text-primary)] placeholder:text-xs placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] focus:outline-none"
                  required
                />
                <button
                  type="button"
                  aria-label={
                    showPassword
                      ? "Sembunyikan kata sandi"
                      : "Tampilkan kata sandi"
                  }
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Error Alert */}
            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isSubmitting}
              className="btn-primary min-h-11 w-full"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Memproses...
                </>
              ) : (
                "Masuk"
              )}
            </button>
          </form>

          {/* Competition & Sandbox Demo Accounts Panel (Outside <form>) */}
          <div className="mt-6 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-canvas)]/80 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[var(--accent)]" />
                <span className="text-xs font-bold text-[var(--text-primary)]">
                  Akun Demo Pengujian (Data Sintetis)
                </span>
              </div>
              <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                Sandi: {DEMO_PASSWORD_VALUE}
              </span>
            </div>

            <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
              Klik peran di bawah untuk mengisi kredensial demo secara otomatis:
            </p>

            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {DEMO_PRESETS.map((preset) => (
                <button
                  key={preset.roleCode}
                  type="button"
                  onClick={() => applyDemoPreset(preset)}
                  title={preset.summary}
                  className={cn(
                    "flex flex-col items-start overflow-hidden rounded-lg border px-2.5 py-2 text-left transition-colors",
                    roleCode === preset.roleCode &&
                      identifier === preset.identifier
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
                      : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]",
                  )}
                >
                  <span className="w-full truncate text-[11px] font-bold">
                    {preset.shortLabel}
                  </span>
                  <span className="mt-0.5 w-full truncate font-mono text-[10px] text-[var(--text-secondary)]">
                    {preset.identifier}
                  </span>
                </button>
              ))}
            </div>

            {demoNotice && (
              <div
                role="status"
                className="mt-2.5 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-[var(--text-primary)]"
              >
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>{demoNotice}</span>
              </div>
            )}

            <div className="mt-3 border-t border-[var(--border-default)] pt-2.5">
              <button
                type="button"
                onClick={() => setShowJudgeGuide((v) => !v)}
                aria-expanded={showJudgeGuide}
                className="flex w-full items-center justify-between text-xs font-semibold text-[var(--accent)] hover:underline"
              >
                <span className="flex items-center gap-1.5">
                  <BookOpen className="h-3.5 w-3.5" />
                  Panduan Singkat Uji Coba EduCore AI &amp; Human-in-the-Loop
                </span>
                {showJudgeGuide ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>

              {showJudgeGuide && (
                <ol className="mt-2 space-y-1.5 pl-4 text-xs text-[var(--text-secondary)] list-decimal">
                  <li>
                    Pilih akun <strong className="text-[var(--text-primary)]">Wakil Kepsek</strong> atau <strong className="text-[var(--text-primary)]">Admin</strong> lalu masuk dan buka menu <strong className="text-[var(--text-primary)]">EduCore AI</strong> (<span className="font-mono">/ai</span>).
                  </li>
                  <li>
                    Jalankan perintah multi-langkah seperti analisis absensi mingguan &amp; draf notifikasi untuk melihat eksekusi <span className="font-mono">AiTask</span> dan pemanggilan tool database.
                  </li>
                  <li>
                    Buka tab <strong className="text-[var(--text-primary)]">Pusat Persetujuan</strong> untuk menguji gerbang <strong className="text-[var(--text-primary)]">Human-in-the-Loop</strong> sebelum notifikasi benar-benar dikirim.
                  </li>
                  <li>
                    Uji isolasi RBAC dengan masuk sebagai <strong className="text-[var(--text-primary)]">Siswa</strong> (<span className="font-mono">2026001</span>): akses modul AI diblokir otomatis.
                  </li>
                </ol>
              )}
            </div>
          </div>
        </div>
        </div>

        {/* Configurable Subscription Builder + Direct WhatsApp Redirect */}
        <div id="login-subscription-panel">
          <SubscriptionConfigurator variant="embedded" />
        </div>
      </div>
    </div>
  );
}
