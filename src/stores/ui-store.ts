"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

export type ThemeMode = "light" | "dark";
export type AccentTheme = "indigo" | "emerald" | "sky" | "amber" | "rose";

export const ACCENT_OPTIONS: {
  key: AccentTheme;
  label: string;
  color: string;
}[] = [
  { key: "indigo", label: "EduCore Royal Blue", color: "#1D4ED8" },
  { key: "emerald", label: "Scholar Emerald", color: "#047857" },
  { key: "sky", label: "Campus Sky", color: "#0369A1" },
  { key: "amber", label: "Warm Amber", color: "#B45309" },
  { key: "rose", label: "Crimson Rose", color: "#E11D48" },
];

interface UiState {
  sidebarCollapsed: boolean;
  mobileMenuOpen: boolean;
  themeMode: ThemeMode;
  accent: AccentTheme;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setMobileMenuOpen: (open: boolean) => void;
  setThemeMode: (mode: ThemeMode) => void;
  toggleThemeMode: () => void;
  setAccent: (accent: AccentTheme) => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      sidebarCollapsed: false,
      mobileMenuOpen: false,
      themeMode: "light",
      accent: "indigo",
      toggleSidebar: () =>
        set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
      setMobileMenuOpen: (open) => set({ mobileMenuOpen: open }),
      setThemeMode: (themeMode) => set({ themeMode }),
      toggleThemeMode: () =>
        set((state) => ({
          themeMode: state.themeMode === "light" ? "dark" : "light",
        })),
      setAccent: (accent) => set({ accent }),
    }),
    {
      name: "educore-ui-preferences",
      partialize: (state) => ({
        sidebarCollapsed: state.sidebarCollapsed,
        themeMode: state.themeMode,
        accent: state.accent,
      }),
    },
  ),
);
