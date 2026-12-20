import { AppError } from "@/lib/api-response";
import { supabaseAdmin } from "@/lib/db";
import {
  DEFAULT_SUBSCRIPTION_CONFIG,
  mergeSubscriptionConfig,
  type SubscriptionPublicConfig,
  type UpdateSubscriptionConfigInput,
} from "@/lib/subscription/config";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import { assertServerMonitorAccess } from "@/modules/server-monitor/server-monitor.service";

const DEFAULT_SCHOOL_ID = "default";
const CACHE_TTL_MS = 30_000;

let subscriptionCache: {
  value: SubscriptionPublicConfig;
  expiresAt: number;
} | null = null;

export function invalidateSubscriptionConfigCache() {
  subscriptionCache = null;
}

/**
 * Loads public subscription configuration for /login safely.
 * Gracefully falls back to DEFAULT_SUBSCRIPTION_CONFIG (WhatsApp 085121279699)
 * even if migration 0020 has not been applied to the active database yet.
 */
export async function getPublicSubscriptionConfig(): Promise<SubscriptionPublicConfig> {
  const bypassCache = process.env.VITEST === "true";
  if (
    !bypassCache &&
    subscriptionCache &&
    subscriptionCache.expiresAt > Date.now()
  ) {
    return subscriptionCache.value;
  }

  try {
    const { data, error } = await supabaseAdmin
      .from("SchoolSetting")
      .select("subscriptionConfig")
      .eq("id", DEFAULT_SCHOOL_ID)
      .maybeSingle();

    if (error || !data) {
      return DEFAULT_SUBSCRIPTION_CONFIG;
    }

    const merged = mergeSubscriptionConfig(
      (data as Record<string, unknown>).subscriptionConfig,
    );
    if (!bypassCache) {
      subscriptionCache = {
        value: merged,
        expiresAt: Date.now() + CACHE_TTL_MS,
      };
    }
    return merged;
  } catch {
    return DEFAULT_SUBSCRIPTION_CONFIG;
  }
}

export async function updateSubscriptionConfigSetting(
  auth: AuthenticatedContext,
  input: UpdateSubscriptionConfigInput,
  ipAddress?: string | null,
): Promise<SubscriptionPublicConfig> {
  assertServerMonitorAccess(auth);
  const current = await getPublicSubscriptionConfig();
  const nextConfig = mergeSubscriptionConfig({
    ...current,
    enabled: input.enabled,
    whatsappNumber: input.whatsappNumber,
    headline: input.headline,
    subheadline: input.subheadline,
    annualDiscountPercent: input.annualDiscountPercent,
    plans: input.plans ?? current.plans,
  });

  const { error } = await supabaseAdmin
    .from("SchoolSetting")
    .update({ subscriptionConfig: nextConfig })
    .eq("id", DEFAULT_SCHOOL_ID);

  if (error) {
    if (/subscriptionConfig|column/i.test(error.message ?? "")) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Kolom subscriptionConfig belum tersedia di database. Jalankan migrasi 0020_login_subscription_setting.sql terlebih dahulu.",
      );
    }
    throw error;
  }

  invalidateSubscriptionConfigCache();

  await supabaseAdmin.from("AuditLog").insert({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "SETTINGS",
    action: "SUBSCRIPTION_CONFIG_UPDATE",
    entityType: "SchoolSetting",
    entityId: DEFAULT_SCHOOL_ID,
    ipAddress: ipAddress ?? null,
    newValues: {
      enabled: nextConfig.enabled,
      whatsappNumber: nextConfig.whatsappNumber,
      annualDiscountPercent: nextConfig.annualDiscountPercent,
    },
  });

  return nextConfig;
}
