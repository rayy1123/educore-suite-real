"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  GraduationCap,
  Layers,
  MessageCircle,
  School,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
} from "lucide-react";
import { ThemeSwitcher } from "@/components/layout/ThemeSwitcher";
import {
  buildSubscriptionWhatsappUrl,
  calculateSubscriptionQuote,
  DEFAULT_SUBSCRIPTION_CONFIG,
  DEFAULT_SYSTEM_PORTAL_ORIGIN,
  formatRupiah,
  formatWhatsappDisplay,
  isSubscriptionOnlyHost,
  type BillingCycle,
  type InstitutionType,
  type SubscriptionAddOnId,
  type SubscriptionPlanId,
  type SubscriptionPublicConfig,
} from "@/lib/subscription/config";
import { cn } from "@/lib/utils";

const USER_SCALE_PRESETS = [250, 500, 1000, 2500, 5000] as const;
const SYSTEM_PORTAL_LOGIN_URL = `${DEFAULT_SYSTEM_PORTAL_ORIGIN}/login`;

interface SubscriptionConfiguratorProps {
  variant?: "portal" | "embedded";
  initialConfig?: SubscriptionPublicConfig;
}

export function SubscriptionConfigurator({
  variant = "portal",
  initialConfig,
}: SubscriptionConfiguratorProps) {
  const { data: liveConfig } = useQuery<SubscriptionPublicConfig>({
    queryKey: ["public-subscription-config"],
    queryFn: async () => {
      const res = await fetch("/api/v1/public/subscription");
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json?.data) {
        return DEFAULT_SUBSCRIPTION_CONFIG;
      }
      return json.data as SubscriptionPublicConfig;
    },
    initialData: initialConfig ?? DEFAULT_SUBSCRIPTION_CONFIG,
    staleTime: 60_000,
    retry: 1,
  });

  const config = liveConfig ?? DEFAULT_SUBSCRIPTION_CONFIG;

  const [institutionType, setInstitutionType] =
    useState<InstitutionType>("SCHOOL");
  const [planId, setPlanId] = useState<SubscriptionPlanId>("PRO_AI");
  const [billingCycle, setBillingCycle] = useState<BillingCycle>("ANNUAL");
  const [userCount, setUserCount] = useState<number>(500);
  const [addOnIds, setAddOnIds] = useState<SubscriptionAddOnId[]>([
    "CBT_PROCTORING_6X6",
    "AI_VOICE_AGENT",
  ]);
  const [institutionName, setInstitutionName] = useState("");
  const [contactName, setContactName] = useState("");
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [systemLoginHref, setSystemLoginHref] = useState("/login");

  useEffect(() => {
    if (typeof window === "undefined") return;
    setSystemLoginHref(
      isSubscriptionOnlyHost(window.location.hostname)
        ? SYSTEM_PORTAL_LOGIN_URL
        : "/login",
    );
  }, []);

  const toggleAddOn = (id: SubscriptionAddOnId) => {
    setAddOnIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const selection = useMemo(
    () => ({
      institutionType,
      planId,
      billingCycle,
      userCount,
      addOnIds,
      institutionName,
      contactName,
    }),
    [
      institutionType,
      planId,
      billingCycle,
      userCount,
      addOnIds,
      institutionName,
      contactName,
    ],
  );

  const quote = useMemo(
    () => calculateSubscriptionQuote(config, selection),
    [config, selection],
  );

  const whatsappUrl = useMemo(
    () => buildSubscriptionWhatsappUrl(config, selection),
    [config, selection],
  );

  if (!config.enabled && variant === "embedded") {
    return null;
  }

  const handleSelectInstitution = (nextType: InstitutionType) => {
    setInstitutionType(nextType);
    if (nextType === "UNIVERSITY") {
      setPlanId("ENTERPRISE");
      setUserCount((prev) => (prev < 1500 ? 1500 : prev));
      setAddOnIds((prev) =>
        prev.includes("CAMPUS_PMB_SIAKAD")
          ? prev
          : [...prev, "CAMPUS_PMB_SIAKAD"],
      );
    } else {
      setPlanId((prev) => (prev === "ENTERPRISE" ? "PRO_AI" : prev));
    }
  };

  const waDisplay = formatWhatsappDisplay(config.whatsappNumber);

  const handleCopyPhone = async () => {
    try {
      await navigator.clipboard.writeText(config.whatsappNumber);
      setCopiedPhone(true);
      setTimeout(() => setCopiedPhone(false), 2200);
    } catch {
      setCopiedPhone(false);
    }
  };

  const isPortal = variant === "portal";

  const configuratorBody = (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-default)] bg-[var(--accent-soft)] px-3 py-1 text-xs font-bold text-[var(--accent)]">
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Konfigurator Langganan Fleksibel</span>
          </div>
          <h2
            className={cn(
              "font-display mt-2 font-bold tracking-tight text-[var(--text-primary)]",
              isPortal ? "text-2xl sm:text-3xl" : "text-lg sm:text-xl",
            )}
          >
            {config.headline}
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[var(--text-secondary)] sm:text-sm">
            {config.subheadline}
          </p>
        </div>

        {/* Billing Cycle Switch */}
        <div
          role="group"
          aria-label="Siklus tagihan"
          className="inline-flex rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-1"
        >
          <button
            type="button"
            onClick={() => setBillingCycle("MONTHLY")}
            aria-pressed={billingCycle === "MONTHLY"}
            className={cn(
              "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
              billingCycle === "MONTHLY"
                ? "bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
            )}
          >
            Bulanan
          </button>
          <button
            type="button"
            onClick={() => setBillingCycle("ANNUAL")}
            aria-pressed={billingCycle === "ANNUAL"}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
              billingCycle === "ANNUAL"
                ? "bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
            )}
          >
            <span>Tahunan</span>
            <span className="rounded bg-emerald-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
              Hemat {config.annualDiscountPercent}%
            </span>
          </button>
        </div>
      </div>

      {/* Step 1: Institution & User Capacity */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          {/* Institution Type */}
          <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
            <span className="block text-xs font-bold text-[var(--text-primary)]">
              1. Pilih Tipe Institusi
            </span>
            <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => handleSelectInstitution("SCHOOL")}
                aria-pressed={institutionType === "SCHOOL"}
                className={cn(
                  "flex items-center gap-3 rounded-xl border p-3 text-left transition-all",
                  institutionType === "SCHOOL"
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] shadow-xs"
                    : "border-[var(--border-default)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)]",
                )}
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent)] text-[var(--accent-foreground)]">
                  <School className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-[var(--text-primary)]">
                    Sekolah (SMP / SMA / SMK)
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    CBT 6×6, Absensi Vermuk GPS, E-Poin &amp; E-Rapor
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleSelectInstitution("UNIVERSITY")}
                aria-pressed={institutionType === "UNIVERSITY"}
                className={cn(
                  "flex items-center gap-3 rounded-xl border p-3 text-left transition-all",
                  institutionType === "UNIVERSITY"
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] shadow-xs"
                    : "border-[var(--border-default)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)]",
                )}
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent)] text-[var(--accent-foreground)]">
                  <GraduationCap className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-[var(--text-primary)]">
                    Universitas / Perguruan Tinggi
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    PMB Terpadu, KRS/KHS, UKT, Surat &amp; BKD Dosen
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Plans Tier Grid */}
          <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
            <span className="block text-xs font-bold text-[var(--text-primary)]">
              2. Pilih Paket Layanan
            </span>
            <div className="mt-2.5 grid gap-3 sm:grid-cols-3">
              {config.plans.map((plan) => {
                const selected = planId === plan.id;
                const priceView =
                  billingCycle === "ANNUAL"
                    ? Math.round(
                        plan.monthlyBasePrice *
                          (1 - config.annualDiscountPercent / 100),
                      )
                    : plan.monthlyBasePrice;

                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setPlanId(plan.id)}
                    aria-pressed={selected}
                    className={cn(
                      "flex flex-col justify-between rounded-xl border p-3.5 text-left transition-all",
                      selected
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]"
                        : "border-[var(--border-default)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)]",
                    )}
                  >
                    <div>
                      <div className="min-h-[22px]">
                        {plan.badge && (
                          <span className="inline-block rounded-md bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent-foreground)]">
                            {plan.badge}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-xs font-bold text-[var(--text-primary)]">
                        {plan.name}
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-[var(--text-secondary)]">
                        {plan.tagline}
                      </p>
                      <div className="mt-2.5 text-base font-extrabold text-[var(--text-primary)]">
                        {formatRupiah(priceView)}
                        <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                          /bln
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        Termasuk {plan.includedUsers.toLocaleString("id-ID")} pengguna
                      </div>
                    </div>

                    <ul className="mt-3 space-y-1 border-t border-[var(--border-default)] pt-2.5">
                      {plan.highlights.slice(0, 3).map((item) => (
                        <li
                          key={item}
                          className="flex items-start gap-1.5 text-[11px] text-[var(--text-secondary)]"
                        >
                          <Check className="mt-0.5 h-3 w-3 shrink-0 text-[var(--accent)]" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Capacity & Add-ons */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={`user-scale-${variant}`}
                  className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]"
                >
                  <Users className="h-3.5 w-3.5 text-[var(--accent)]" />
                  3. Kapasitas Peserta
                </label>
                <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-xs font-bold text-[var(--accent)]">
                  {userCount.toLocaleString("id-ID")} akun
                </span>
              </div>
              <input
                id={`user-scale-${variant}`}
                type="range"
                min={100}
                max={5000}
                step={100}
                value={userCount}
                onChange={(e) => setUserCount(Number(e.target.value))}
                className="mt-3 w-full accent-[var(--accent)]"
              />
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {USER_SCALE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setUserCount(preset)}
                    className={cn(
                      "rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors",
                      userCount === preset
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                        : "border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                    )}
                  >
                    {preset.toLocaleString("id-ID")}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
              <span className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                <Layers className="h-3.5 w-3.5 text-[var(--accent)]" />
                4. Modul Tambahan (Opsional)
              </span>
              <div className="mt-2.5 space-y-2">
                {config.addons.map((addon) => {
                  const checked = addOnIds.includes(addon.id);
                  return (
                    <button
                      key={addon.id}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      onClick={() => toggleAddOn(addon.id)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors",
                        checked
                          ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                          : "border-[var(--border-default)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)]",
                      )}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-[var(--text-primary)]">
                          {addon.label}
                        </div>
                        <div className="truncate text-[11px] text-[var(--text-secondary)]">
                          +{formatRupiah(addon.monthlyPrice)}/bln
                        </div>
                      </div>
                      <span
                        className={cn(
                          "flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-[11px]",
                          checked
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                            : "border-[var(--border-default)] bg-[var(--bg-surface)] text-transparent",
                        )}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Right Summary & Direct WhatsApp CTA Card */}
        <div className="flex flex-col justify-between rounded-2xl border border-[var(--accent)]/40 bg-[var(--bg-surface)] p-5 shadow-md lg:col-span-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-default)] pb-3">
              <span className="text-xs font-bold tracking-wide text-[var(--text-primary)] uppercase">
                Ringkasan Langganan
              </span>
              <Sparkles className="h-4 w-4 text-[var(--accent)]" />
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between text-[var(--text-secondary)]">
                <span>Paket ({quote.plan.name})</span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {formatRupiah(quote.baseMonthly)}
                </span>
              </div>
              {quote.extraUsersMonthly > 0 && (
                <div className="flex items-center justify-between text-[var(--text-secondary)]">
                  <span>Tambahan kapasitas</span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    +{formatRupiah(quote.extraUsersMonthly)}
                  </span>
                </div>
              )}
              {quote.addOnsMonthly > 0 && (
                <div className="flex items-center justify-between text-[var(--text-secondary)]">
                  <span>{quote.addons.length} modul aktif</span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    +{formatRupiah(quote.addOnsMonthly)}
                  </span>
                </div>
              )}
              {quote.annualSavings > 0 && (
                <div className="flex items-center justify-between font-semibold text-emerald-700 dark:text-emerald-400">
                  <span>Hemat paket tahunan</span>
                  <span>-{formatRupiah(quote.annualSavings)}/thn</span>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5">
              <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                Estimasi Investasi Bulanan
              </div>
              <div className="mt-1 text-2xl font-black tracking-tight text-[var(--text-primary)]">
                {formatRupiah(quote.effectiveMonthly)}
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  /bulan
                </span>
              </div>
              {billingCycle === "ANNUAL" && (
                <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                  Total tahunan: {formatRupiah(quote.annualTotal)}
                </div>
              )}
            </div>

            {/* Optional Instansi / PIC fields for clean WhatsApp prefill */}
            <div className="space-y-2.5">
              <div>
                <label
                  htmlFor={`sub-inst-${variant}`}
                  className="mb-1 block text-[11px] font-semibold text-[var(--text-primary)]"
                >
                  Nama Sekolah / Kampus (Opsional)
                </label>
                <input
                  id={`sub-inst-${variant}`}
                  type="text"
                  value={institutionName}
                  onChange={(e) => setInstitutionName(e.target.value)}
                  placeholder="Contoh: SMK Nusantara / Univ. Harapan"
                  className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor={`sub-pic-${variant}`}
                  className="mb-1 block text-[11px] font-semibold text-[var(--text-primary)]"
                >
                  Nama Penanggung Jawab (Opsional)
                </label>
                <input
                  id={`sub-pic-${variant}`}
                  type="text"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Nama Kepsek / Wakasek / BAAK"
                  className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="mt-5 space-y-2.5">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-emerald-800 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
            >
              <MessageCircle className="h-4 w-4 shrink-0" />
              <span>Langganan via WhatsApp</span>
              <ArrowUpRight className="h-4 w-4 shrink-0" />
            </a>

            <button
              type="button"
              onClick={handleCopyPhone}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
            >
              {copiedPhone ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                  <span>Nomor {waDisplay} disalin</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                  <span>Kontak WA Resmi: {waDisplay}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (!isPortal) {
    return (
      <section
        aria-label="Pengaturan Paket Langganan EduCore Suite"
        className="border-t border-[var(--border-default)] bg-[var(--bg-subtle)]/45 p-6 backdrop-blur-xl sm:p-8"
      >
        {configuratorBody}
      </section>
    );
  }

  return (
    <div className="educore-canvas-bg min-h-screen px-4 py-6 sm:px-8 sm:py-10">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Top Portal Navigation Bar */}
        <header className="glass-elevated flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-4">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/educore-logo.png"
              alt="Logo EduCore Suite"
              className="h-10 w-10 rounded-xl bg-white p-1 object-contain shadow-xs"
            />
            <div>
              <h1 className="font-display text-base font-extrabold tracking-tight text-[var(--text-primary)] sm:text-lg">
                EduCore Suite
              </h1>
              <p className="font-mono text-[11px] font-semibold text-[var(--accent)]">
                SUBSCRIPTION &amp; LICENSING PORTAL
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <ThemeSwitcher />
            <a
              href={systemLoginHref}
              className="btn-primary inline-flex min-h-10 items-center gap-1.5 px-4 py-2 text-xs font-bold"
            >
              <Building2 className="h-3.5 w-3.5" />
              <span>Masuk ke EduCore Suite System</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </header>

        {/* Main Configurator Card */}
        <main className="glass-elevated rounded-3xl p-6 shadow-2xl sm:p-8">
          {configuratorBody}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-default)] pt-4 text-xs text-[var(--text-secondary)]">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
              <span>
                Infrastruktur siap produksi: CBT Proctoring 6×6, EduCore-AI v1,
                Vermuk GPS &amp; AuditLog SHA-256.
              </span>
            </div>
            <a
              href={systemLoginHref}
              className="font-semibold text-[var(--accent)] hover:underline"
            >
              Sudah berlangganan? Login di EduCore Suite System &rarr;
            </a>
          </div>
        </main>
      </div>
    </div>
  );
}
