"use client";

import React, { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  User,
  Shield,
  Camera,
  Eye,
  EyeOff,
  CheckCircle2,
  Circle,
  AlertCircle,
  Loader2,
  Lock,
  Info,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { FaceEnrollmentWizard } from "@/components/attendance/FaceEnrollmentWizard";
import { cn } from "@/lib/utils";

interface ProfileData {
  id: string;
  username: string;
  email: string | null;
  roleCode: string;
  fullName: string;
  identifierLabel: string;
  identifierValue: string;
  nis: string | null;
  nisn: string | null;
  nip: string | null;
  nuptk: string | null;
  staffType: string | null;
  phone: string | null;
  photoUrl: string | null;
  className: string | null;
  majorName: string | null;
  majorCode: string | null;
  entryYear: number | null;
  canUploadPhoto: boolean;
}

const ROLE_LABELS: Record<string, string> = {
  SISWA: "Siswa",
  GURU: "Guru",
  STAF_TU: "Staf TU/TAS",
  WAKIL_KEPALA_SEKOLAH: "Wakil Kepala Sekolah",
  PEMBINA_ESKUL: "Pembina Eskul",
  ADMIN: "Administrator",
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export default function ProfilePage() {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<"profil" | "keamanan">("profil");

  // Photo upload state
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoMessage, setPhotoMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Password form state
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showOld, setShowOld] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const {
    data: profile,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<ProfileData>({
    queryKey: ["my-profile"],
    queryFn: async () => {
      const res = await fetch("/api/v1/profile");
      const json = (await res.json()) as {
        success: boolean;
        data?: ProfileData;
        error?: { message?: string };
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error?.message ?? "Gagal memuat profil");
      }
      return json.data;
    },
  });

  const passwordRules = useMemo(
    () => [
      {
        label: "Min 8 karakter",
        passed: newPassword.length >= 8,
      },
      {
        label: "Huruf besar",
        passed: /[A-Z]/.test(newPassword),
      },
      {
        label: "Angka",
        passed: /[0-9]/.test(newPassword),
      },
      {
        label: "Simbol",
        passed: /[^A-Za-z0-9]/.test(newPassword),
      },
    ],
    [newPassword],
  );

  const passedCount = passwordRules.filter((r) => r.passed).length;

  const uploadPhotoMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("folder", "profiles");

      const uploadRes = await fetch("/api/v1/files/upload", {
        method: "POST",
        body: formData,
      });
      const uploadJson = (await uploadRes.json()) as {
        success: boolean;
        data?: { url: string; isImage: boolean };
        error?: { message?: string };
      };
      if (!uploadRes.ok || !uploadJson.success || !uploadJson.data) {
        throw new Error(
          uploadJson.error?.message ?? "Gagal mengunggah foto profil",
        );
      }
      if (!uploadJson.data.isImage) {
        throw new Error("File harus berupa gambar (JPG, PNG, WebP)");
      }

      const patchRes = await fetch("/api/v1/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoUrl: uploadJson.data.url }),
      });
      const patchJson = (await patchRes.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!patchRes.ok || !patchJson.success) {
        throw new Error(
          patchJson.error?.message ?? "Gagal menyimpan foto profil",
        );
      }

      return uploadJson.data.url;
    },
    onSuccess: (url) => {
      setPhotoPreview(url);
      setPhotoMessage({
        type: "success",
        text: "Foto profil berhasil diperbarui.",
      });
      void queryClient.invalidateQueries({ queryKey: ["my-profile"] });
      void queryClient.invalidateQueries({ queryKey: ["auth-me"] });
    },
    onError: (err) => {
      setPhotoMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal memperbarui foto.",
      });
    },
  });

  const changePasswordMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/v1/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          oldPassword,
          newPassword,
          confirmPassword,
        }),
      });
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message ?? "Gagal mengubah kata sandi");
      }
      return json;
    },
    onSuccess: () => {
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordMessage({
        type: "success",
        text: "Kata sandi berhasil diperbarui.",
      });
    },
    onError: (err) => {
      setPasswordMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal mengubah kata sandi.",
      });
    },
  });

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoMessage(null);
    const objectUrl = URL.createObjectURL(file);
    setPhotoPreview(objectUrl);
    uploadPhotoMutation.mutate(file);
  }

  function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPasswordMessage(null);

    if (!oldPassword || !newPassword || !confirmPassword) {
      setPasswordMessage({
        type: "error",
        text: "Semua field kata sandi wajib diisi.",
      });
      return;
    }
    if (newPassword.length < 8) {
      setPasswordMessage({
        type: "error",
        text: "Kata sandi baru minimal 8 karakter.",
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordMessage({
        type: "error",
        text: "Konfirmasi kata sandi tidak cocok.",
      });
      return;
    }

    changePasswordMutation.mutate();
  }

  const displayPhoto = photoPreview ?? profile?.photoUrl ?? null;

  return (
    <AppShell breadcrumbs={[{ label: "Overview" }, { label: "Profil Saya" }]}>
      <div className="mx-auto max-w-4xl space-y-6">
        {isLoading ? (
          <div className="flex h-48 items-center justify-center rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
          </div>
        ) : isError || !profile ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 text-center">
            <AlertCircle className="h-8 w-8 text-rose-500" />
            <p className="text-sm text-[var(--text-secondary)]">
              {error instanceof Error ? error.message : "Gagal memuat profil"}
            </p>
            <button
              type="button"
              onClick={() => void refetch()}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white"
            >
              Coba Lagi
            </button>
          </div>
        ) : (
          <>
            {/* Hero Banner */}
            <div className="relative overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xs">
              <div className="h-24 bg-gradient-to-r from-[var(--accent)]/90 via-[var(--accent)]/70 to-[var(--accent)]/40" />
              <div className="px-6 pb-6">
                <div className="-mt-12 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
                    <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl border-4 border-[var(--bg-surface)] bg-[var(--bg-subtle)] shadow-md">
                      {displayPhoto ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={displayPhoto}
                          alt={profile.fullName}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-[var(--accent-soft)] font-display text-2xl font-bold text-[var(--accent)]">
                          {getInitials(profile.fullName)}
                        </div>
                      )}
                    </div>
                    <div className="space-y-1 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h1 className="font-display text-xl font-bold text-[var(--text-primary)] sm:text-2xl">
                          {profile.fullName}
                        </h1>
                        <span className="inline-flex items-center rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent)]">
                          {ROLE_LABELS[profile.roleCode] ?? profile.roleCode}
                        </span>
                      </div>
                      <p className="font-mono text-xs text-[var(--text-secondary)]">
                        {profile.identifierLabel}: {profile.identifierValue}
                      </p>
                      {profile.roleCode === "SISWA" &&
                        (profile.className || profile.majorName) && (
                          <p className="text-xs font-medium text-[var(--text-secondary)]">
                            {profile.className ?? "-"}
                            {profile.majorName ? ` • ${profile.majorName}` : ""}
                          </p>
                        )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Tabs */}
            <div
              data-tour="profile-tabs"
              className="flex gap-2 border-b border-[var(--border-default)]"
            >
              <button
                type="button"
                onClick={() => setActiveTab("profil")}
                className={cn(
                  "inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors",
                  activeTab === "profil"
                    ? "border-[var(--accent)] text-[var(--accent)]"
                    : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                )}
              >
                <User className="h-4 w-4" />
                Profil
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("keamanan")}
                className={cn(
                  "inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors",
                  activeTab === "keamanan"
                    ? "border-[var(--accent)] text-[var(--accent)]"
                    : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                )}
              >
                <Shield className="h-4 w-4" />
                Keamanan
              </button>
            </div>

            {/* Tab Content */}
            {activeTab === "profil" ? (
              <div className="grid gap-6 md:grid-cols-12">
                {/* Photo Upload Card */}
                <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 md:col-span-4">
                  <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                    Foto Profil
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Unggah foto resmi berformat JPG, PNG, atau WebP.
                  </p>

                  <div className="mt-4 flex flex-col items-center gap-4">
                    <div className="h-32 w-32 overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-subtle)]">
                      {displayPhoto ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={displayPhoto}
                          alt={profile.fullName}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-[var(--accent-soft)] font-display text-3xl font-bold text-[var(--accent)]">
                          {getInitials(profile.fullName)}
                        </div>
                      )}
                    </div>

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleFileChange}
                      className="hidden"
                    />

                    {profile.canUploadPhoto ? (
                      <button
                        type="button"
                        disabled={uploadPhotoMutation.isPending}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-canvas)] disabled:opacity-60"
                      >
                        {uploadPhotoMutation.isPending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Camera className="h-3.5 w-3.5" />
                        )}
                        {uploadPhotoMutation.isPending
                          ? "Mengunggah..."
                          : "Ganti Foto Profil"}
                      </button>
                    ) : (
                      <p className="text-center text-[11px] text-[var(--text-secondary)]">
                        Foto profil tersedia untuk akun Siswa &amp; Guru/Staf.
                      </p>
                    )}

                    {photoMessage && (
                      <p
                        className={cn(
                          "text-center text-xs",
                          photoMessage.type === "success"
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400",
                        )}
                      >
                        {photoMessage.text}
                      </p>
                    )}
                  </div>
                </div>

                {/* Read-only Identity Card */}
                <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 md:col-span-8">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                        Informasi Identitas
                      </h2>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        Data pokok bersifat read-only. Hubungi Staf TU jika ada
                        perubahan data.
                      </p>
                    </div>
                  </div>

                  <dl className="mt-5 grid gap-4 sm:grid-cols-2">
                    <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5">
                      <dt className="text-[11px] font-medium text-[var(--text-secondary)]">
                        Nama Lengkap
                      </dt>
                      <dd className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
                        {profile.fullName}
                      </dd>
                    </div>

                    <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5">
                      <dt className="text-[11px] font-medium text-[var(--text-secondary)]">
                        {profile.identifierLabel}
                      </dt>
                      <dd className="mt-1 font-mono text-sm font-semibold text-[var(--text-primary)]">
                        {profile.identifierValue}
                      </dd>
                    </div>

                    <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5">
                      <dt className="text-[11px] font-medium text-[var(--text-secondary)]">
                        Kelas
                      </dt>
                      <dd className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
                        {profile.className ?? "-"}
                      </dd>
                    </div>

                    <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5">
                      <dt className="text-[11px] font-medium text-[var(--text-secondary)]">
                        Jurusan
                      </dt>
                      <dd className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
                        {profile.majorName ?? "-"}
                      </dd>
                    </div>

                    <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5">
                      <dt className="text-[11px] font-medium text-[var(--text-secondary)]">
                        Email
                      </dt>
                      <dd className="mt-1 break-all text-sm font-semibold text-[var(--text-primary)]">
                        {profile.email ?? "-"}
                      </dd>
                    </div>

                    <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5">
                      <dt className="text-[11px] font-medium text-[var(--text-secondary)]">
                        No. HP
                      </dt>
                      <dd className="mt-1 font-mono text-sm font-semibold text-[var(--text-primary)]">
                        {profile.phone ?? "-"}
                      </dd>
                    </div>
                  </dl>
                </div>

                {profile.roleCode === "SISWA" && (
                  <div data-tour="profile-face-wizard" className="md:col-span-12">
                    <FaceEnrollmentWizard />
                  </div>
                )}
              </div>
            ) : (
              <div className="grid gap-6 md:grid-cols-12">
                {/* Change Password Form */}
                <div
                  data-tour="profile-password-form"
                  className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 md:col-span-7"
                >
                  <div className="flex items-center gap-2">
                    <Lock className="h-4 w-4 text-[var(--accent)]" />
                    <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                      Ubah Kata Sandi
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Perbarui kata sandi akun Anda secara berkala untuk menjaga
                    keamanan.
                  </p>

                  <form
                    onSubmit={handlePasswordSubmit}
                    className="mt-5 space-y-4"
                  >
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-primary)]">
                        Kata Sandi Lama
                      </label>
                      <div className="relative">
                        <input
                          type={showOld ? "text" : "password"}
                          value={oldPassword}
                          onChange={(e) => setOldPassword(e.target.value)}
                          placeholder="Masukkan kata sandi saat ini"
                          className="h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] pr-10 pl-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowOld((p) => !p)}
                          aria-label="Toggle kata sandi lama"
                          className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          {showOld ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-primary)]">
                        Kata Sandi Baru
                      </label>
                      <div className="relative">
                        <input
                          type={showNew ? "text" : "password"}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Minimal 8 karakter"
                          className="h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] pr-10 pl-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNew((p) => !p)}
                          aria-label="Toggle kata sandi baru"
                          className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          {showNew ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>

                      {/* Real-time 4-rule strength indicator */}
                      <div className="mt-2.5 space-y-2">
                        <div className="grid grid-cols-4 gap-1.5">
                          {[0, 1, 2, 3].map((idx) => (
                            <div
                              key={idx}
                              className={cn(
                                "h-1.5 rounded-full transition-colors",
                                idx < passedCount
                                  ? passedCount <= 2
                                    ? "bg-amber-500"
                                    : "bg-emerald-500"
                                  : "bg-[var(--border-default)]",
                              )}
                            />
                          ))}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {passwordRules.map((rule) => (
                            <div
                              key={rule.label}
                              className={cn(
                                "flex items-center gap-1.5 text-[11px]",
                                rule.passed
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-[var(--text-secondary)]",
                              )}
                            >
                              {rule.passed ? (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                              ) : (
                                <Circle className="h-3.5 w-3.5 shrink-0" />
                              )}
                              <span>{rule.label}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-primary)]">
                        Konfirmasi Kata Sandi Baru
                      </label>
                      <div className="relative">
                        <input
                          type={showConfirm ? "text" : "password"}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Ulangi kata sandi baru"
                          className="h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] pr-10 pl-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirm((p) => !p)}
                          aria-label="Toggle konfirmasi kata sandi"
                          className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          {showConfirm ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {passwordMessage && (
                      <div
                        className={cn(
                          "flex items-center gap-2 rounded-lg border px-3 py-2 text-xs",
                          passwordMessage.type === "success"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300"
                            : "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300",
                        )}
                      >
                        {passwordMessage.type === "success" ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                        ) : (
                          <AlertCircle className="h-4 w-4 shrink-0" />
                        )}
                        <span>{passwordMessage.text}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={changePasswordMutation.isPending}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                    >
                      {changePasswordMutation.isPending && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      Simpan Kata Sandi Baru
                    </button>
                  </form>
                </div>

                {/* Security Tips Card */}
                <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 md:col-span-5">
                  <div className="flex items-center gap-2">
                    <Info className="h-4 w-4 text-[var(--accent)]" />
                    <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                      Tips Keamanan Akun
                    </h2>
                  </div>
                  <ul className="mt-4 space-y-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      <span>
                        Gunakan kombinasi minimal 8 karakter dengan huruf besar,
                        angka, dan simbol.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      <span>
                        Jangan gunakan NIS, NIP, atau tanggal lahir sebagai kata
                        sandi.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      <span>
                        Jangan bagikan kata sandi Anda kepada siapapun termasuk
                        teman atau pihak tidak dikenal.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      <span>
                        Selalu keluar (logout) setelah menggunakan komputer
                        bersama atau lab sekolah.
                      </span>
                    </li>
                  </ul>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
