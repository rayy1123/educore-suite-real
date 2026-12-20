import { describe, expect, it } from "vitest";
import {
  buildSubscriptionWhatsappUrl,
  calculateSubscriptionQuote,
  DEFAULT_SUBSCRIPTION_CONFIG,
  DEFAULT_SUBSCRIPTION_WHATSAPP,
  formatWhatsappDisplay,
  isSubscriptionOnlyHost,
  mergeSubscriptionConfig,
  normalizeWhatsappDigits,
} from "@/lib/subscription/config";

describe("Subscription configuration & WhatsApp link builder", () => {
  it("routes dedicated edu-core-suite domains to subscription-only mode and keeps system domains full-featured", () => {
    expect(isSubscriptionOnlyHost("edu-core-suite.vercel.app")).toBe(true);
    expect(isSubscriptionOnlyHost("edu-core-suite.vercel.app:443")).toBe(true);
    expect(isSubscriptionOnlyHost("edu-core-suite-system.vercel.app")).toBe(false);
    expect(isSubscriptionOnlyHost("educore-suite-system.vercel.app")).toBe(false);
    expect(isSubscriptionOnlyHost("localhost:3000")).toBe(false);
  });
  it("normalizes Indonesian WhatsApp numbers safely with 085121279699 default", () => {
    expect(DEFAULT_SUBSCRIPTION_WHATSAPP).toBe("085121279699");
    expect(normalizeWhatsappDigits("085121279699")).toBe("6285121279699");
    expect(normalizeWhatsappDigits("+62 851-2127-9699")).toBe("6285121279699");
    expect(normalizeWhatsappDigits("85121279699")).toBe("6285121279699");
    expect(normalizeWhatsappDigits("invalid")).toBe("6285121279699");
    expect(formatWhatsappDisplay("085121279699")).toBe("0851-2127-9699");
  });

  it("calculates customizable subscription quotes across cycles, capacity, and add-ons", () => {
    const monthly = calculateSubscriptionQuote(DEFAULT_SUBSCRIPTION_CONFIG, {
      institutionType: "SCHOOL",
      planId: "PRO_AI",
      billingCycle: "MONTHLY",
      userCount: 700,
      addOnIds: ["CBT_PROCTORING_6X6", "AI_VOICE_AGENT"],
    });

    // Pro AI base 1,450,000 + 2 extra blocks (200 users * 150,000/100) + add-ons 650,000 = 2,400,000
    expect(monthly.extraUserBlocks).toBe(2);
    expect(monthly.extraUsersMonthly).toBe(300_000);
    expect(monthly.addOnsMonthly).toBe(650_000);
    expect(monthly.effectiveMonthly).toBe(2_400_000);
    expect(monthly.annualSavings).toBe(0);

    const annual = calculateSubscriptionQuote(DEFAULT_SUBSCRIPTION_CONFIG, {
      institutionType: "UNIVERSITY",
      planId: "ENTERPRISE",
      billingCycle: "ANNUAL",
      userCount: 1500,
      addOnIds: ["CAMPUS_PMB_SIAKAD"],
    });

    // Enterprise base 2,900,000 + Campus PMB 450,000 = 3,350,000/bln; 20% off = 2,680,000/bln
    expect(annual.extraUserBlocks).toBe(0);
    expect(annual.effectiveMonthly).toBe(2_680_000);
    expect(annual.annualTotal).toBe(2_680_000 * 12);
    expect(annual.annualSavings).toBe((3_350_000 - 2_680_000) * 12);
  });

  it("builds a clean wa.me/6285121279699 URL containing user selections", () => {
    const url = buildSubscriptionWhatsappUrl(DEFAULT_SUBSCRIPTION_CONFIG, {
      institutionType: "UNIVERSITY",
      planId: "ENTERPRISE",
      billingCycle: "ANNUAL",
      userCount: 2500,
      addOnIds: ["CBT_PROCTORING_6X6", "CAMPUS_PMB_SIAKAD"],
      institutionName: "Universitas Merdeka Digital",
      contactName: "Dr. Raka Pratama",
    });

    expect(url.startsWith("https://wa.me/6285121279699?text=")).toBe(true);
    const decoded = decodeURIComponent(url.split("?text=")[1]!);
    expect(decoded).toContain("Universitas / Perguruan Tinggi");
    expect(decoded).toContain("Universitas Merdeka Digital");
    expect(decoded).toContain("Dr. Raka Pratama");
    expect(decoded).toContain("Enterprise Kampus / Yayasan");
    expect(decoded).toContain("2.500");
    expect(decoded).toContain("Live Screen CBT 6×6");
  });

  it("merges partial admin overrides cleanly onto default config", () => {
    const merged = mergeSubscriptionConfig({
      enabled: false,
      whatsappNumber: "081234567890",
      annualDiscountPercent: 25,
      plans: [{ id: "STARTER", monthlyBasePrice: 900_000 }],
    });

    expect(merged.enabled).toBe(false);
    expect(merged.whatsappNumber).toBe("081234567890");
    expect(merged.annualDiscountPercent).toBe(25);
    expect(merged.plans[0]?.monthlyBasePrice).toBe(900_000);
    expect(merged.plans[1]?.monthlyBasePrice).toBe(1_450_000);
  });
});
