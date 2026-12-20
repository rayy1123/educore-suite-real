"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Menu,
  Search,
  Bell,
  LogOut,
  User as UserIcon,
  ChevronDown,
  CheckCheck,
  Compass,
} from "lucide-react";
import { useUiStore } from "@/stores/ui-store";
import { ThemeSwitcher } from "@/components/layout/ThemeSwitcher";
import type { NavGroup } from "@/components/layout/Sidebar";

interface TopbarProps {
  navigation?: NavGroup[];
  breadcrumbs?: { label: string; href?: string }[];
  user?: {
    name: string;
    roleLabel: string;
    initials?: string;
  };
  unreadNotifications?: number;
  onLogout?: () => void;
  isHome?: boolean;
  subtitle?: string;
}

function getJakartaGreeting(now: Date): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      hour12: false,
      timeZone: "Asia/Jakarta",
    }).format(now),
  );
  if (hour < 11) return "Selamat Pagi";
  if (hour < 15) return "Selamat Siang";
  if (hour < 18) return "Selamat Sore";
  return "Selamat Malam";
}

function formatJakartaLongDate(now: Date): string {
  return new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(now);
}

export function Topbar({
  navigation = [],
  breadcrumbs = [{ label: "Dashboard" }],
  user = { name: "Akun", roleLabel: "", initials: "?" },
  unreadNotifications = 0,
  onLogout,
  isHome = false,
  subtitle,
}: TopbarProps) {
  const [clock, setClock] = useState<Date | null>(null);
  useEffect(() => {
    setClock(new Date());
    const timer = window.setInterval(() => setClock(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const firstName = (user.name ?? "").trim().split(/\s+/)[0] ?? "";
  const pageTitle = isHome
    ? `${clock ? getJakartaGreeting(clock) : "Selamat Datang"}${firstName ? `, ${firstName}` : ""}`
    : (breadcrumbs[breadcrumbs.length - 1]?.label ?? "EduCore Suite");
  const subtitleLine = [clock ? formatJakartaLongDate(clock) : null, subtitle]
    .filter(Boolean)
    .join(" • ");
  const router = useRouter();
  const queryClient = useQueryClient();
  const { mobileMenuOpen, setMobileMenuOpen } = useUiStore();
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [searchValue, setSearchValue] = useState("");
  const searchTerm = searchValue.trim().toLocaleLowerCase("id-ID");
  const searchResults = navigation.flatMap((group) => group.items)
    .filter((item) => item.label.toLocaleLowerCase("id-ID").includes(searchTerm))
    .slice(0, 5);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const notifMenuRef = useRef<HTMLDivElement>(null);

  const { data: notifQuery } = useQuery<{
    success: boolean;
    data?: {
      items: {
        id: string;
        title: string;
        message: string;
        isRead: boolean;
        actionUrl: string | null;
        createdAt: string;
      }[];
      unreadCount: number;
    };
  }>({
    queryKey: ["topbar-notifications"],
    enabled: !loggingOut,
    queryFn: async () => {
      const res = await fetch("/api/v1/notifications?limit=5");
      if (!res.ok) return { success: false };
      return res.json();
    },
    staleTime: 30 * 1000,
    retry: false,
  });

  const markAllReadMutation = useMutation({
    mutationFn: async () => {
      await fetch("/api/v1/notifications/read-all", { method: "PATCH" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["topbar-notifications"] });
      queryClient.invalidateQueries({ queryKey: ["notifications-list"] });
    },
  });

  const resolvedUnread =
    notifQuery?.data?.unreadCount ?? unreadNotifications;
  const recentNotifications = notifQuery?.data?.items ?? [];

  async function handleLogoutClick() {
    setUserMenuOpen(false);
    if (onLogout) {
      onLogout();
      return;
    }
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await queryClient.cancelQueries();
      await fetch("/api/v1/auth/logout", { method: "POST" });
    } finally {
      queryClient.clear();
      window.location.assign("/login");
    }
  }

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && searchInputRef.current?.offsetWidth) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        userMenuRef.current &&
        !userMenuRef.current.contains(e.target as Node)
      ) {
        setUserMenuOpen(false);
      }
      if (
        notifMenuRef.current &&
        !notifMenuRef.current.contains(e.target as Node)
      ) {
        setNotifMenuOpen(false);
      }
    }
    if (userMenuOpen || notifMenuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [userMenuOpen, notifMenuOpen]);

  return (
    <header className="glass-elevated sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-x-0 border-t-0 px-4 sm:px-6 md:top-4 md:h-[4.25rem] md:rounded-3xl md:border md:px-5">
      {/* Left: Mobile Menu Trigger + Page Title (greeting on Beranda) */}
      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
        <button
          type="button"
          aria-label="Buka menu navigasi"
          aria-controls="mobile-navigation"
          aria-expanded={mobileMenuOpen}
          onClick={() => setMobileMenuOpen(true)}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] md:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="min-w-0">
          <p className="truncate font-display text-base font-extrabold tracking-tight text-[var(--text-primary)] sm:text-lg">
            {pageTitle}
          </p>
        <nav aria-label="Jejak navigasi" className="flex min-w-0 items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
          {subtitleLine && (
            <span className="truncate">{subtitleLine}</span>
          )}
          {!isHome && breadcrumbs.length > 1 && breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <React.Fragment key={crumb.label}>
                <span aria-hidden="true" className="hidden text-[var(--text-secondary)] lg:inline">{idx === 0 ? "•" : "/"}</span>
                {crumb.href && !isLast ? (
                  <Link
                    href={crumb.href}
                    className="hidden text-[var(--text-secondary)] hover:text-[var(--text-primary)] lg:inline"
                  >
                    {crumb.label}
                  </Link>
                ) : (
                  <span
                    className={
                      isLast
                        ? "hidden truncate font-semibold text-[var(--text-primary)] lg:inline"
                        : "hidden text-[var(--text-secondary)] lg:inline"
                    }
                  >
                    {crumb.label}
                  </span>
                )}
              </React.Fragment>
            );
          })}
        </nav>
        </div>
      </div>

      {/* Right: Quick Search, ThemeSwitcher, Notifications, User */}
      <div className="flex items-center gap-2.5">
        <div className="relative hidden md:block" onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setSearchValue("");
        }}>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
          <input
            ref={searchInputRef}
            type="search"
            placeholder="Cari menu…"
            aria-label="Cari menu"
            value={searchValue}
            onChange={(event) => setSearchValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setSearchValue("");
              if (event.key === "Enter" && searchTerm && searchResults[0]) {
                router.push(searchResults[0].href);
                setSearchValue("");
              }
            }}
            className="h-10 w-48 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface-solid)]/70 pr-14 pl-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none lg:w-72"
          />
          <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
            Ctrl+K
          </kbd>
          {searchTerm && (
            <ul aria-label="Hasil pencarian menu" className="glass-modal animate-blow-in absolute top-12 right-0 z-40 w-64 rounded-2xl p-1.5 shadow-xl">
              {searchResults.length === 0 ? (
                <li role="status" className="px-3 py-2 text-sm text-[var(--text-secondary)]">Tidak ada menu yang cocok.</li>
              ) : searchResults.map(({ href, label, icon: Icon }) => (
                <li key={href}><Link href={href} onClick={() => setSearchValue("")} className="flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium hover:bg-[var(--bg-subtle)]"><Icon className="size-4 shrink-0" />{label}</Link></li>
              ))}
            </ul>
          )}
        </div>

        <ThemeSwitcher />

        <button
          type="button"
          onClick={() => {
            if (typeof window !== "undefined") {
              window.dispatchEvent(new CustomEvent("educore:open-onboarding"));
            }
          }}
          aria-label="Panduan Pengguna Dashboard"
          title="Buka Panduan Dashboard"
          className="hidden h-10 items-center gap-1.5 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface-solid)]/70 px-3.5 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--text-primary)] sm:inline-flex"
        >
          <Compass className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span>Panduan</span>
        </button>

        <div ref={notifMenuRef} className="relative">
          <button
            type="button"
            aria-label="Notifikasi"
            aria-expanded={notifMenuOpen}
            onClick={() => setNotifMenuOpen((v) => !v)}
            className="relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-default)] bg-[var(--bg-surface-solid)]/70 text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--text-primary)] active:scale-95"
          >
            <Bell className="h-4 w-4" />
            {resolvedUnread > 0 && (
              <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--accent)] px-1 font-mono text-[10px] font-bold text-white shadow-xs ring-2 ring-white dark:ring-slate-900">
                {resolvedUnread > 99 ? "99+" : resolvedUnread}
              </span>
            )}
          </button>

          {notifMenuOpen && (
            <div className="glass-modal animate-blow-in absolute right-0 z-40 mt-2 w-72 max-w-[calc(100vw-5rem)] rounded-2xl p-2.5 shadow-xl sm:w-80">
              <div className="flex items-center justify-between border-b border-[var(--border-default)] px-2 pb-2">
                <span className="text-xs font-bold text-[var(--text-primary)]">
                  Notifikasi ({resolvedUnread})
                </span>
                {resolvedUnread > 0 && (
                  <button
                    type="button"
                    onClick={() => markAllReadMutation.mutate()}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline"
                  >
                    <CheckCheck className="h-3 w-3" />
                    Tandai dibaca
                  </button>
                )}
              </div>

              <div className="max-h-64 divide-y divide-[var(--border-default)] overflow-y-auto">
                {recentNotifications.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--text-secondary)]">
                    Belum ada notifikasi terbaru
                  </p>
                ) : (
                  recentNotifications.map((item) => (
                    <Link
                      key={item.id}
                      href={item.actionUrl ?? "/notifications"}
                      onClick={() => setNotifMenuOpen(false)}
                      className="block rounded-lg px-2 py-2 transition-colors hover:bg-[var(--bg-subtle)]"
                    >
                      <div className="flex items-center gap-1.5">
                        {!item.isRead && (
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                        )}
                        <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                          {item.title}
                        </p>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--text-secondary)]">
                        {item.message}
                      </p>
                    </Link>
                  ))
                )}
              </div>

              <div className="border-t border-[var(--border-default)] pt-1.5">
                <Link
                  href="/notifications"
                  onClick={() => setNotifMenuOpen(false)}
                  className="block rounded-lg py-1.5 text-center text-xs font-semibold text-[var(--accent)] hover:bg-[var(--bg-subtle)]"
                >
                  Lihat Semua Notifikasi
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* User Dropdown */}
        <div ref={userMenuRef} className="relative">
          <button
            type="button"
            aria-label="Menu akun"
            aria-expanded={userMenuOpen}
            onClick={() => setUserMenuOpen((v) => !v)}
            className="flex h-10 items-center gap-2 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface-solid)]/70 py-1 pr-3 pl-1 transition-colors hover:border-[var(--accent)] active:scale-[0.98]"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent)] font-display text-xs font-bold text-[var(--accent-foreground)]">
              {user.initials ?? user.name.slice(0, 2).toUpperCase()}
            </div>
            <div className="hidden text-left md:block">
              <p className="max-w-[120px] truncate text-xs font-semibold text-[var(--text-primary)]">
                {user.name}
              </p>
              <p className="font-mono text-[10px] text-[var(--text-secondary)]">
                {user.roleLabel}
              </p>
            </div>
            <ChevronDown className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
          </button>

          {userMenuOpen && (
            <div className="glass-modal animate-blow-in absolute right-0 z-40 mt-2 w-48 rounded-2xl p-1.5 shadow-xl">
              <Link
                href="/profile"
                onClick={() => setUserMenuOpen(false)}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <UserIcon className="h-3.5 w-3.5" />
                Profil & Preferensi
              </Link>
              <button
                type="button"
                disabled={loggingOut}
                onClick={handleLogoutClick}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-[#EF4444] hover:bg-red-500/10 disabled:opacity-60"
              >
                <LogOut className="h-3.5 w-3.5" />
                {loggingOut ? "Keluar..." : "Keluar"}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
