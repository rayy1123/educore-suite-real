"use client";

import React, { useState, useRef, useEffect } from "react";
import { Palette, Sun, Moon, Check } from "lucide-react";
import { ACCENT_OPTIONS, useUiStore } from "@/stores/ui-store";
import { cn } from "@/lib/utils";

export function ThemeSwitcher() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const { themeMode, accent, setThemeMode, setAccent } = useUiStore();

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label="Pengaturan Tema & Aksen"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--glass-bg)] text-[var(--text-secondary)] backdrop-blur-md transition-all hover:border-[var(--accent)] hover:text-[var(--text-primary)] active:scale-95"
      >
        <Palette className="h-4 w-4" />
      </button>

      {open && (
        <div className="glass-modal absolute right-0 z-40 mt-2 w-64 rounded-2xl p-3 shadow-xl">
          <div className="mb-3">
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Mode Tampilan
            </p>
            <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[var(--bg-subtle)] p-1">
              <button
                type="button"
                onClick={() => setThemeMode("light")}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                  themeMode === "light"
                    ? "bg-[var(--bg-surface-solid)] text-[var(--text-primary)] shadow-sm ring-1 ring-[var(--border-default)]"
                    : "text-[var(--text-primary)]/75 hover:text-[var(--text-primary)]",
                )}
              >
                <Sun className="h-3.5 w-3.5" />
                Terang
              </button>
              <button
                type="button"
                onClick={() => setThemeMode("dark")}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                  themeMode === "dark"
                    ? "bg-[var(--bg-surface-solid)] text-[var(--text-primary)] shadow-sm ring-1 ring-[var(--border-default)]"
                    : "text-[var(--text-primary)]/75 hover:text-[var(--text-primary)]",
                )}
              >
                <Moon className="h-3.5 w-3.5" />
                Gelap
              </button>
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Tema Aksen
            </p>
            <div className="space-y-1">
              {ACCENT_OPTIONS.map((opt) => {
                const active = accent === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setAccent(opt.key)}
                    className={cn(
                      "flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
                      active
                        ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-black/10"
                        style={{ backgroundColor: opt.color }}
                      />
                      {opt.label}
                    </span>
                    {active && <Check className="h-3.5 w-3.5" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
