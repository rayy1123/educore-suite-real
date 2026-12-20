"use client";

import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, MessageCircle, Save, SlidersHorizontal } from "lucide-react";
import { toast } from "@/components/ui/states";
import {
  DEFAULT_SUBSCRIPTION_CONFIG,
  formatWhatsappDisplay,
  type SubscriptionPlanConfig,
  type SubscriptionPublicConfig,
} from "@/lib/subscription/config";

export function SubscriptionConfigCard() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery<SubscriptionPublicConfig>({
    queryKey: ["server-monitor-subscription"],
    queryFn: async () => {
      const res = await fetch("/api/v1/server-monitor/subscription");
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json?.data) {
        return DEFAULT_SUBSCRIPTION_CONFIG;
      }
      return json.data as SubscriptionPublicConfig;
    },
  });

  const [enabled, setEnabled] = useState(true);
  const [whatsappNumber, setWhatsappNumber] = useState("085121279699");
  const [headline, setHeadline] = useState(DEFAULT_SUBSCRIPTION_CONFIG.headline);
  const [subheadline, setSubheadline] = useState(
    DEFAULT_SUBSCRIPTION_CONFIG.subheadline,
  );
  const [annualDiscountPercent, setAnnualDiscountPercent] = useState(20);
  const [plans, setPlans] = useState<SubscriptionPlanConfig[]>(
    DEFAULT_SUBSCRIPTION_CONFIG.plans,
  );

  useEffect(() => {
    if (!data) return;
    setEnabled(data.enabled);
    setWhatsappNumber(data.whatsappNumber);
    setHeadline(data.headline);
    setSubheadline(data.subheadline);
    setAnnualDiscountPercent(data.annualDiscountPercent);
    setPlans(data.plans);
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/v1/server-monitor/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled,
          whatsappNumber: whatsappNumber.trim(),
          headline: headline.trim(),
          subheadline: subheadline.trim(),
          annualDiscountPercent,
          plans,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(
          json?.error?.message ?? "Gagal menyimpan pengaturan subscription",
        );
      }
      return json.data as SubscriptionPublicConfig;
    },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({
        queryKey: ["server-monitor-subscription"],
      });
      queryClient.invalidateQueries({
        queryKey: ["public-subscription-config"],
      });
      toast.success(
        "Pengaturan Subscription Disimpan",
        `Kontak WA aktif: ${formatWhatsappDisplay(updated.whatsappNumber)}`,
      );
    },
    onError: (err) => {
      toast.error(
        "Gagal menyimpan pengaturan subscription",
        err instanceof Error ? err.message : "Terjadi kesalahan",
      );
    },
  });

  const updatePlanPrice = (id: SubscriptionPlanConfig["id"], nextPrice: number) => {
    setPlans((prev) =>
      prev.map((p) =>
        p.id === id ? { ...p, monthlyBasePrice: Math.max(0, nextPrice) } : p,
      ),
    );
  };

  return (
    <div className="glass-panel space-y-4 rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
            <SlidersHorizontal className="h-4 w-4 text-[var(--accent)]" />
            <span>Pengaturan Subscription &amp; Kontak WhatsApp (`/login` &amp; `/subscription`)</span>
          </h3>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Atur visibilitas panel subscription pada halaman login, nomor WhatsApp tujuan, diskon tahunan, dan harga dasar paket.
          </p>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)]">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="h-4 w-4 rounded accent-[var(--accent)]"
          />
          Tampilkan Subscription di `/login`
        </label>
      </div>

      {isLoading ? (
        <p className="text-xs text-[var(--text-secondary)]">Memuat pengaturan...</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label
              htmlFor="sub-cfg-wa"
              className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]"
            >
              <MessageCircle className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              Nomor Kontak WhatsApp
            </label>
            <input
              id="sub-cfg-wa"
              type="text"
              value={whatsappNumber}
              onChange={(e) => setWhatsappNumber(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 font-mono text-xs text-[var(--text-primary)]"
            />
          </div>

          <div>
            <label
              htmlFor="sub-cfg-discount"
              className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
            >
              Diskon Paket Tahunan (%)
            </label>
            <input
              id="sub-cfg-discount"
              type="number"
              min={0}
              max={50}
              value={annualDiscountPercent}
              onChange={(e) => setAnnualDiscountPercent(Number(e.target.value))}
              className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 font-mono text-xs text-[var(--text-primary)]"
            />
          </div>

          <div>
            <label
              htmlFor="sub-cfg-headline"
              className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
            >
              Judul Panel Subscription
            </label>
            <input
              id="sub-cfg-headline"
              type="text"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)]"
            />
          </div>

          <div>
            <label
              htmlFor="sub-cfg-subheadline"
              className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
            >
              Deskripsi Singkat
            </label>
            <input
              id="sub-cfg-subheadline"
              type="text"
              value={subheadline}
              onChange={(e) => setSubheadline(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)]"
            />
          </div>

          <div className="md:col-span-2">
            <span className="mb-1.5 block text-xs font-semibold text-[var(--text-primary)]">
              Harga Dasar Bulanan per Paket (Rp)
            </span>
            <div className="grid gap-2.5 sm:grid-cols-3">
              {plans.map((p) => (
                <div
                  key={p.id}
                  className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3"
                >
                  <label
                    htmlFor={`sub-plan-price-${p.id}`}
                    className="block text-xs font-bold text-[var(--text-primary)]"
                  >
                    {p.name}
                  </label>
                  <input
                    id={`sub-plan-price-${p.id}`}
                    type="number"
                    min={0}
                    step={50000}
                    value={p.monthlyBasePrice}
                    onChange={(e) =>
                      updatePlanPrice(p.id, Number(e.target.value))
                    }
                    className="mt-1.5 h-8 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 font-mono text-xs text-[var(--text-primary)]"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => saveMutation.mutate()}
          disabled={saveMutation.isPending}
          className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold"
        >
          {saveMutation.isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          Simpan Pengaturan Subscription
        </button>
      </div>
    </div>
  );
}
