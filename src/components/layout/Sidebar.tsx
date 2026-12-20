"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { RoleCode } from "@/lib/enums";
import {
  LayoutDashboard,
  Users,
  UserCheck,
  Award,
  CalendarCheck,
  MonitorCheck,
  BookOpen,
  ClipboardList,
  FileSpreadsheet,
  Mail,
  Archive,
  Bell,
  FileBarChart,
  ShieldCheck,
  Settings,
  ChevronLeft,
  ChevronRight,
  X,
  UserCircle,
  School,
  Bot,
  Activity,
} from "lucide-react";
import { useUiStore } from "@/stores/ui-store";
import { cn } from "@/lib/utils";

export interface PermissionEntry {
  module: string;
  action: string;
}

export interface NavItem {
  label: string;
  href: string;
  moduleCode: string;
  icon: React.ComponentType<{ className?: string }>;
  alwaysShow?: boolean;
  allowedRoles?: RoleCode[];
  allowWhenClassOfficer?: boolean;
  requiredAnyPermissions?: PermissionEntry[];
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    title: "Ruang kerja",
    items: [
      {
        label: "Beranda",
        href: "/",
        moduleCode: "DASHBOARD",
        icon: LayoutDashboard,
      },
      {
        label: "EduCore AI",
        href: "/ai",
        moduleCode: "EDUCORE_AI",
        icon: Bot,
      },
      {
        label: "Profil Saya",
        href: "/profile",
        moduleCode: "DASHBOARD",
        icon: UserCircle,
        alwaysShow: true,
      },
    ],
  },
  {
    title: "Akademik & Kesiswaan",
    items: [
      {
        label: "Data Siswa",
        href: "/students",
        moduleCode: "STUDENTS",
        icon: Users,
        requiredAnyPermissions: [
          { module: "STUDENTS", action: "CREATE" },
          { module: "STUDENTS", action: "UPDATE" },
        ],
      },
      {
        label: "Manajemen Kelas",
        href: "/classes",
        moduleCode: "STUDENTS",
        icon: School,
        allowedRoles: ["ADMIN", "STAF_TU", "WAKIL_KEPALA_SEKOLAH", "GURU"],
        allowWhenClassOfficer: true,
      },
      {
        label: "Data Guru & Staf",
        href: "/teachers",
        moduleCode: "TEACHERS",
        icon: UserCheck,
      },
      {
        label: "E-Poin",
        href: "/epoin",
        moduleCode: "EPOIN",
        icon: Award,
      },
      {
        label: "Absensi Digital",
        href: "/attendance",
        moduleCode: "ATTENDANCE",
        icon: CalendarCheck,
      },
      {
        label: "Tugas Siswa",
        href: "/tasks",
        moduleCode: "CBT",
        icon: ClipboardList,
        allowedRoles: ["ADMIN", "WAKIL_KEPALA_SEKOLAH", "GURU", "SISWA"],
      },
      {
        label: "CBT / Ujian",
        href: "/cbt",
        moduleCode: "CBT",
        icon: MonitorCheck,
      },
      {
        label: "Ruang & Pengawas",
        href: "/cbt/proctoring",
        moduleCode: "CBT",
        icon: ShieldCheck,
        allowedRoles: ["ADMIN", "WAKIL_KEPALA_SEKOLAH", "GURU"],
      },
      {
        label: "E-Jurnal",
        href: "/ejournal",
        moduleCode: "EJOURNAL",
        icon: BookOpen,
      },
      {
        label: "E-Rapor",
        href: "/erapor",
        moduleCode: "ERAPOR",
        icon: FileSpreadsheet,
      },
    ],
  },
  {
    title: "Administrasi & Sekolah",
    items: [
      {
        label: "E-Surat",
        href: "/esurat",
        moduleCode: "ESURAT",
        icon: Mail,
      },
      {
        label: "Buku Induk",
        href: "/buku-induk",
        moduleCode: "BUKU_INDUK",
        icon: Archive,
      },
    ],
  },
  {
    title: "Sistem",
    items: [
      {
        label: "Notifikasi & Pengumuman",
        href: "/notifications",
        moduleCode: "NOTIFICATIONS",
        icon: Bell,
      },
      {
        label: "Laporan & Export",
        href: "/reports",
        moduleCode: "REPORTS",
        icon: FileBarChart,
      },
      {
        label: "Manajemen User & Role",
        href: "/users",
        moduleCode: "USERS_ROLES",
        icon: ShieldCheck,
      },
      {
        label: "Pengaturan",
        href: "/settings",
        moduleCode: "SETTINGS",
        icon: Settings,
        allowedRoles: ["ADMIN", "STAF_TU"],
      },
      {
        label: "Event Piket",
        href: "/settings/duty-events",
        moduleCode: "SETTINGS",
        icon: CalendarCheck,
        allowedRoles: ["ADMIN", "WAKIL_KEPALA_SEKOLAH"],
      },
      {
        label: "Monitor Server & Audit",
        href: "/server-monitor",
        moduleCode: "SETTINGS",
        icon: Activity,
        allowedRoles: ["ADMIN"],
      },
    ],
  },
];

interface SidebarProps {
  allowedModules?: string[];
  permissions?: PermissionEntry[];
  roleCode?: RoleCode;
  hasActiveClassOfficer?: boolean;
  activeSemesterLabel?: string;
}

export function getNavigationGroups(
  allowedModules?: string[],
  permissions?: PermissionEntry[],
  roleCode?: RoleCode,
  hasActiveClassOfficer = false,
) {
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => {
      if (item.alwaysShow) return true;
      // Never expose privileged navigation links before session allowedModules finish loading
      if (!allowedModules) {
        return false;
      }
      if (!allowedModules.includes(item.moduleCode)) {
        return false;
      }
      if (item.allowedRoles) {
        const officerAllowed = Boolean(item.allowWhenClassOfficer && hasActiveClassOfficer);
        if ((!roleCode || !item.allowedRoles.includes(roleCode)) && !officerAllowed) {
          return false;
        }
      }
      if (item.requiredAnyPermissions) {
        if (permissions) {
          return item.requiredAnyPermissions.some((req) =>
            permissions.some(
              (p) => p.module === req.module && p.action === req.action,
            ),
          );
        }
        // If allowedModules was provided without permissions, hide privileged items by default
        if (allowedModules) return false;
      }
      return true;
    }),
  })).filter((group) => group.items.length > 0);
}

export function Sidebar({
  allowedModules,
  permissions,
  roleCode,
  hasActiveClassOfficer = false,
  activeSemesterLabel,
}: SidebarProps) {
  const pathname = usePathname();
  const { sidebarCollapsed, toggleSidebar, mobileMenuOpen, setMobileMenuOpen } = useUiStore();
  const filteredGroups = getNavigationGroups(
    allowedModules,
    permissions,
    roleCode,
    hasActiveClassOfficer,
  );

  // Longest matching href wins so /cbt/proctoring does not double-highlight /cbt
  const activeNavHref = React.useMemo(() => {
    let bestHref: string | null = null;
    for (const group of filteredGroups) {
      for (const item of group.items) {
        const matches =
          item.href === "/"
            ? pathname === "/"
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        if (matches && (!bestHref || item.href.length > bestHref.length)) {
          bestHref = item.href;
        }
      }
    }
    return bestHref;
  }, [filteredGroups, pathname]);
  const drawerRef = React.useRef<HTMLDialogElement>(null);

  React.useEffect(() => {
    const drawer = drawerRef.current;
    if (!drawer) return;
    if (mobileMenuOpen && !drawer.open) drawer.showModal();
    if (!mobileMenuOpen && drawer.open) drawer.close();
  }, [mobileMenuOpen]);

  React.useEffect(() => {
    const desktop = window.matchMedia("(min-width: 768px)");
    const closeOnDesktop = () => {
      if (desktop.matches) setMobileMenuOpen(false);
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, [setMobileMenuOpen]);

  const renderNavContent = (isMobile: boolean) => {
    const collapsed = isMobile ? false : sidebarCollapsed;

    return (
      <div
        className={cn(
          "glass-elevated flex h-full flex-col",
          isMobile ? "border-0" : "rounded-3xl",
        )}
      >
        {/* Brand Header */}
        <div className="flex min-h-[4.5rem] shrink-0 items-center justify-between px-3.5 pt-3.5 pb-2">
          <Link
            href="/"
            className="flex items-center gap-2.5 overflow-hidden"
            onClick={() => isMobile && setMobileMenuOpen(false)}
          >
            <div
              className={cn(
                "flex shrink-0 items-center justify-center rounded-2xl bg-[var(--accent)] p-1.5 shadow-[0_10px_22px_-10px_var(--accent-glow)] transition-all",
                collapsed ? "h-10 w-10" : "h-11 w-11",
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/smk-nusantara-logo.svg"
                alt="Logo SMK Nusantara Jakarta"
                className="h-full w-full rounded-xl bg-white/95 object-contain p-0.5"
              />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-extrabold tracking-tight text-[var(--text-primary)]">
                  SMK Nusantara Jakarta
                </p>
                <div className="flex items-center gap-1">
                  <span className="truncate text-[10px] font-medium text-[var(--text-secondary)]">
                    supported by educore-suite
                  </span>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/educore-logo.png"
                    alt="EduCore Suite"
                    className="h-3.5 w-3.5 shrink-0 object-contain"
                  />
                </div>
                {activeSemesterLabel && <span className="mt-0.5 block truncate text-[11px] text-[var(--text-secondary)]">{activeSemesterLabel}</span>}
              </div>
            )}
          </Link>

          {isMobile ? (
            <button
              type="button"
              aria-label="Tutup menu"
              onClick={() => setMobileMenuOpen(false)}
              className="grid size-11 shrink-0 place-items-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-5 w-5" />
            </button>
          ) : (
            <button
              type="button"
              aria-label={collapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
              onClick={toggleSidebar}
              className="hidden rounded-lg p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] lg:inline-flex"
            >
              {collapsed ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
          )}
        </div>

        {/* Navigation Groups */}
        <nav aria-label="Menu utama" className="flex-1 space-y-4 overflow-y-auto px-3 py-3">
          {filteredGroups.map((group) => (
            <div key={group.title}>
              {!collapsed && (
                <p className="mb-1.5 px-3 text-[11px] font-bold tracking-wide text-[var(--text-secondary)]">
                  {group.title}
                </p>
              )}
              <ul className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = item.href === activeNavHref;

                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={isActive ? "page" : undefined}
                        aria-label={collapsed ? item.label : undefined}
                        title={collapsed ? item.label : undefined}
                        onClick={() => isMobile && setMobileMenuOpen(false)}
                        className={cn(
                          "group flex min-h-11 items-center gap-3 rounded-2xl px-3 py-2 text-sm font-medium transition-all duration-150 md:min-h-10",
                          isActive
                            ? "bg-[var(--accent)] font-semibold text-[var(--accent-foreground)] shadow-[0_12px_24px_-12px_var(--accent-glow)]"
                            : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface-solid)]/70 hover:text-[var(--text-primary)]",
                          collapsed && "justify-center px-2",
                        )}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        {!collapsed && (
                          <span className="truncate">{item.label}</span>
                        )}
                        {!collapsed && item.href === "/ai" && (
                          <span
                            aria-hidden="true"
                            className={cn(
                              "ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold",
                              isActive
                                ? "bg-white/20 text-white"
                                : "bg-[var(--accent-soft)] text-[var(--accent)]",
                            )}
                          >
                            AI
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "hidden shrink-0 transition-all duration-200 md:block",
          sidebarCollapsed ? "w-[76px]" : "w-[256px]",
        )}
      >
        <div className="sticky top-4 h-[calc(100vh-2rem)]">{renderNavContent(false)}</div>
      </aside>

      {/* Mobile Drawer */}
      <dialog
        id="mobile-navigation"
        ref={drawerRef}
        aria-label="Navigasi EduCore"
        onClose={() => setMobileMenuOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) setMobileMenuOpen(false);
        }}
        className="fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-[min(19rem,calc(100vw-3rem))] max-w-none bg-[var(--bg-surface)] text-[var(--text-primary)] backdrop:bg-black/45 md:hidden"
      >
        {mobileMenuOpen && renderNavContent(true)}
      </dialog>
    </>
  );
}
