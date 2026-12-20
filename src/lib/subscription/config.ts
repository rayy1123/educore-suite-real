import { z } from "zod";

export const DEFAULT_SUBSCRIPTION_WHATSAPP = "085121279699";

export type SubscriptionPlanId = "STARTER" | "PRO_AI" | "ENTERPRISE";
export type InstitutionType = "SCHOOL" | "UNIVERSITY";
export type BillingCycle = "MONTHLY" | "ANNUAL";
export type SubscriptionAddOnId =
  | "CBT_PROCTORING_6X6"
  | "AI_VOICE_AGENT"
  | "VERMUK_GPS_RAPOR"
  | "CAMPUS_PMB_SIAKAD";

export interface SubscriptionPlanConfig {
  id: SubscriptionPlanId;
  name: string;
  badge?: string;
  tagline: string;
  monthlyBasePrice: number;
  includedUsers: number;
  extraPer100Users: number;
  highlights: string[];
}

export interface SubscriptionAddOnConfig {
  id: SubscriptionAddOnId;
  label: string;
  description: string;
  monthlyPrice: number;
  recommendedFor?: InstitutionType;
}

export interface SubscriptionPublicConfig {
  enabled: boolean;
  whatsappNumber: string;
  headline: string;
  subheadline: string;
  annualDiscountPercent: number;
  plans: SubscriptionPlanConfig[];
  addons: SubscriptionAddOnConfig[];
}

export interface SubscriptionUserSelection {
  institutionType: InstitutionType;
  planId: SubscriptionPlanId;
  billingCycle: BillingCycle;
  userCount: number;
  addOnIds: SubscriptionAddOnId[];
  institutionName?: string;
  contactName?: string;
}

export interface SubscriptionQuote {
  plan: SubscriptionPlanConfig;
  addons: SubscriptionAddOnConfig[];
  baseMonthly: number;
  extraUserBlocks: number;
  extraUsersMonthly: number;
  addOnsMonthly: number;
  subtotalMonthly: number;
  effectiveMonthly: number;
  annualTotal: number;
  annualSavings: number;
}

export const DEFAULT_SUBSCRIPTION_CONFIG: SubscriptionPublicConfig = {
  enabled: true,
  whatsappNumber: DEFAULT_SUBSCRIPTION_WHATSAPP,
  headline: "Atur Paket Langganan EduCore Suite",
  subheadline:
    "Sesuaikan jenjang Sekolah atau Universitas, kapasitas peserta, dan modul AI/CBT — lalu konsultasi & aktivasi langsung lewat WhatsApp.",
  annualDiscountPercent: 20,
  plans: [
    {
      id: "STARTER",
      name: "Starter Akademik",
      tagline: "Absensi, E-Poin, Manajemen Kelas & E-Surat inti",
      monthlyBasePrice: 750_000,
      includedUsers: 300,
      extraPer100Users: 120_000,
      highlights: [
        "RBAC 6 Role & AuditLog SHA-256",
        "Absensi Harian, E-Poin & Pengaduan Siswa",
        "Manajemen Kelas, Agenda & E-Surat PDF",
      ],
    },
    {
      id: "PRO_AI",
      name: "Pro AI + CBT 6×6",
      badge: "Direkomendasikan",
      tagline: "Akademik lengkap + CBT Proctoring 6×6 + EduCore-AI",
      monthlyBasePrice: 1_450_000,
      includedUsers: 500,
      extraPer100Users: 150_000,
      highlights: [
        "Ruang Pengawas CBT 6×6 & Deteksi Tab Real-Time",
        "EduCore-AI v1 Voice Note & Approval Center",
        "E-Jurnal, Tugas Siswa & E-Rapor / KHS",
      ],
    },
    {
      id: "ENTERPRISE",
      name: "Enterprise Kampus / Yayasan",
      badge: "Multi-Unit",
      tagline: "Skala penuh universitas, PMB/SIAKAD, atau grup sekolah",
      monthlyBasePrice: 2_900_000,
      includedUsers: 1500,
      extraPer100Users: 175_000,
      highlights: [
        "PMB Terpadu, KRS/KHS, UKT & Rekap BKD Dosen",
        "LiveKit SFU Proctoring & Server-Ops Monitor",
        "SLA Prioritas, Onboarding & Impor Excel Massal",
      ],
    },
  ],
  addons: [
    {
      id: "CBT_PROCTORING_6X6",
      label: "Live Screen CBT 6×6",
      description: "Pantau 36 layar ujian serentak via WebRTC SFU",
      monthlyPrice: 350_000,
    },
    {
      id: "AI_VOICE_AGENT",
      label: "EduCore-AI Voice & Agent",
      description: "Asisten perintah suara & penyusun E-Jurnal otomatis",
      monthlyPrice: 300_000,
    },
    {
      id: "VERMUK_GPS_RAPOR",
      label: "Vermuk GPS & E-Rapor",
      description: "Verifikasi wajah 3 arah, geofence & e-rapor/transkrip",
      monthlyPrice: 250_000,
    },
    {
      id: "CAMPUS_PMB_SIAKAD",
      label: "Paket PMB, KRS & UKT Kampus",
      description: "Alur mahasiswa baru, KRS anti-bentrok & keuangan UKT",
      monthlyPrice: 450_000,
      recommendedFor: "UNIVERSITY",
    },
  ],
};

export const subscriptionPlanSchema = z.object({
  id: z.enum(["STARTER", "PRO_AI", "ENTERPRISE"]),
  name: z.string().trim().min(2).max(60),
  badge: z.string().trim().max(30).optional(),
  tagline: z.string().trim().min(4).max(140),
  monthlyBasePrice: z.coerce.number().int().min(0).max(100_000_000),
  includedUsers: z.coerce.number().int().min(50).max(100_000),
  extraPer100Users: z.coerce.number().int().min(0).max(20_000_000),
  highlights: z.array(z.string().trim().min(2).max(120)).min(1).max(6),
});

export const updateSubscriptionConfigSchema = z
  .object({
    enabled: z.boolean(),
    whatsappNumber: z
      .string()
      .trim()
      .min(9, "Nomor WhatsApp minimal 9 digit")
      .max(20, "Nomor WhatsApp maksimal 20 karakter")
      .regex(/^[0-9+\-\s()]+$/, "Nomor WhatsApp hanya boleh angka dan +, -, spasi"),
    headline: z.string().trim().min(3).max(100),
    subheadline: z.string().trim().min(5).max(260),
    annualDiscountPercent: z.coerce.number().int().min(0).max(50),
    plans: z.array(subscriptionPlanSchema).min(1).max(3).optional(),
  })
  .strict();

export type UpdateSubscriptionConfigInput = z.infer<
  typeof updateSubscriptionConfigSchema
>;

export const DEFAULT_SYSTEM_PORTAL_ORIGIN =
  process.env.NEXT_PUBLIC_SYSTEM_URL?.trim().replace(/\/+$/, "") ||
  "https://edu-core-suite-system.vercel.app";

const SUBSCRIPTION_HOST_ALLOWLIST = new Set([
  "edu-core-suite.vercel.app",
  "educore-suite.vercel.app",
  "educore-suite-id.vercel.app",
  "educore-suite-portal.vercel.app",
  "educore-suite-cloud.vercel.app",
]);

/** Identifies dedicated public subscription domains vs the full system domain. */
export function isSubscriptionOnlyHost(hostHeader: string | null | undefined): boolean {
  const cleanHost = (hostHeader ?? "").split(":")[0]?.trim().toLowerCase() ?? "";
  if (!cleanHost) return false;
  const customSubHost = process.env.NEXT_PUBLIC_SUBSCRIPTION_HOST?.trim().toLowerCase();
  if (customSubHost && cleanHost === customSubHost) {
    return true;
  }
  return SUBSCRIPTION_HOST_ALLOWLIST.has(cleanHost);
}

/** Normalizes Indonesian phone numbers into pure WhatsApp international digits (`62...`). */
export function normalizeWhatsappDigits(raw: string): string {
  const digitsOnly = raw.replace(/\D/g, "");
  if (digitsOnly.length < 9) {
    return "6285121279699";
  }
  if (digitsOnly.startsWith("0")) {
    return `62${digitsOnly.slice(1)}`;
  }
  if (digitsOnly.startsWith("62")) {
    return digitsOnly;
  }
  if (digitsOnly.startsWith("8")) {
    return `62${digitsOnly}`;
  }
  return digitsOnly;
}

/** Formats local Indonesian number for clean UI display (e.g. `0851-2127-9699`). */
export function formatWhatsappDisplay(raw: string): string {
  const intl = normalizeWhatsappDigits(raw);
  const local = intl.startsWith("62") ? `0${intl.slice(2)}` : intl;
  return local.replace(/(\d{4})(\d{4})(\d+)/, "$1-$2-$3");
}

export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.round(amount)));
}

export function calculateSubscriptionQuote(
  config: SubscriptionPublicConfig,
  selection: SubscriptionUserSelection,
): SubscriptionQuote {
  const plan =
    config.plans.find((p) => p.id === selection.planId) ??
    config.plans[0] ??
    DEFAULT_SUBSCRIPTION_CONFIG.plans[1]!;

  const safeUsers = Math.max(50, Math.min(50_000, Math.round(selection.userCount)));
  const excessUsers = Math.max(0, safeUsers - plan.includedUsers);
  const extraUserBlocks = Math.ceil(excessUsers / 100);
  const extraUsersMonthly = extraUserBlocks * plan.extraPer100Users;

  const uniqueAddOnIds = new Set(selection.addOnIds);
  const addons = config.addons.filter((a) => uniqueAddOnIds.has(a.id));
  const addOnsMonthly = addons.reduce((acc, a) => acc + a.monthlyPrice, 0);

  const subtotalMonthly = plan.monthlyBasePrice + extraUsersMonthly + addOnsMonthly;
  const discountRate = Math.max(0, Math.min(50, config.annualDiscountPercent)) / 100;
  const effectiveMonthly =
    selection.billingCycle === "ANNUAL"
      ? Math.round(subtotalMonthly * (1 - discountRate))
      : subtotalMonthly;
  const annualTotal = effectiveMonthly * 12;
  const annualSavings =
    selection.billingCycle === "ANNUAL" ? subtotalMonthly * 12 - annualTotal : 0;

  return {
    plan,
    addons,
    baseMonthly: plan.monthlyBasePrice,
    extraUserBlocks,
    extraUsersMonthly,
    addOnsMonthly,
    subtotalMonthly,
    effectiveMonthly,
    annualTotal,
    annualSavings,
  };
}

export function buildSubscriptionWhatsappUrl(
  config: SubscriptionPublicConfig,
  selection: SubscriptionUserSelection,
): string {
  const intlDigits = normalizeWhatsappDigits(config.whatsappNumber);
  const quote = calculateSubscriptionQuote(config, selection);
  const instLabel =
    selection.institutionType === "UNIVERSITY"
      ? "Universitas / Perguruan Tinggi"
      : "Sekolah (SMP / SMA / SMK)";
  const cycleLabel =
    selection.billingCycle === "ANNUAL"
      ? `Tahunan (Hemat ${config.annualDiscountPercent}%)`
      : "Bulanan";
  const addOnLabel =
    quote.addons.length > 0
      ? quote.addons.map((a) => a.label).join(", ")
      : "Tidak ada modul tambahan";

  const lines = [
    "Halo Tim EduCore Suite, saya ingin berkonsultasi & berlangganan:",
    "",
    `* Jenjang Institusi: ${instLabel}`,
    ...(selection.institutionName?.trim()
      ? [`* Nama Instansi: ${selection.institutionName.trim()}`]
      : []),
    ...(selection.contactName?.trim()
      ? [`* Nama PIC: ${selection.contactName.trim()}`]
      : []),
    `* Paket Pilihan: ${quote.plan.name}`,
    `* Kapasitas Peserta: ${Math.max(50, Math.round(selection.userCount)).toLocaleString("id-ID")} pengguna`,
    `* Siklus Tagihan: ${cycleLabel}`,
    `* Modul Tambahan: ${addOnLabel}`,
    `* Estimasi Biaya: ${formatRupiah(quote.effectiveMonthly)}/bulan`,
    "",
    "Mohon informasi aktivasi & penawaran resminya. Terima kasih!",
  ];

  return `https://wa.me/${intlDigits}?text=${encodeURIComponent(lines.join("\n"))}`;
}

export function mergeSubscriptionConfig(
  raw: unknown,
): SubscriptionPublicConfig {
  if (!raw || typeof raw !== "object") {
    return DEFAULT_SUBSCRIPTION_CONFIG;
  }
  const obj = raw as Record<string, unknown>;
  const mergedPlans = Array.isArray(obj.plans)
    ? DEFAULT_SUBSCRIPTION_CONFIG.plans.map((def) => {
        const match = (obj.plans as Array<Record<string, unknown>>).find(
          (p) => p && p.id === def.id,
        );
        if (!match) return def;
        return {
          ...def,
          name:
            typeof match.name === "string" && match.name.trim().length >= 2
              ? match.name.trim()
              : def.name,
          badge: typeof match.badge === "string" ? match.badge.trim() : def.badge,
          tagline:
            typeof match.tagline === "string" && match.tagline.trim().length >= 4
              ? match.tagline.trim()
              : def.tagline,
          monthlyBasePrice:
            typeof match.monthlyBasePrice === "number" && match.monthlyBasePrice >= 0
              ? Math.round(match.monthlyBasePrice)
              : def.monthlyBasePrice,
          includedUsers:
            typeof match.includedUsers === "number" && match.includedUsers >= 50
              ? Math.round(match.includedUsers)
              : def.includedUsers,
          extraPer100Users:
            typeof match.extraPer100Users === "number" && match.extraPer100Users >= 0
              ? Math.round(match.extraPer100Users)
              : def.extraPer100Users,
        };
      })
    : DEFAULT_SUBSCRIPTION_CONFIG.plans;

  return {
    enabled:
      typeof obj.enabled === "boolean"
        ? obj.enabled
        : DEFAULT_SUBSCRIPTION_CONFIG.enabled,
    whatsappNumber:
      typeof obj.whatsappNumber === "string" && obj.whatsappNumber.trim().length >= 9
        ? obj.whatsappNumber.trim()
        : DEFAULT_SUBSCRIPTION_CONFIG.whatsappNumber,
    headline:
      typeof obj.headline === "string" && obj.headline.trim().length >= 3
        ? obj.headline.trim()
        : DEFAULT_SUBSCRIPTION_CONFIG.headline,
    subheadline:
      typeof obj.subheadline === "string" && obj.subheadline.trim().length >= 5
        ? obj.subheadline.trim()
        : DEFAULT_SUBSCRIPTION_CONFIG.subheadline,
    annualDiscountPercent:
      typeof obj.annualDiscountPercent === "number" &&
      obj.annualDiscountPercent >= 0 &&
      obj.annualDiscountPercent <= 50
        ? Math.round(obj.annualDiscountPercent)
        : DEFAULT_SUBSCRIPTION_CONFIG.annualDiscountPercent,
    plans: mergedPlans,
    addons: DEFAULT_SUBSCRIPTION_CONFIG.addons,
  };
}
