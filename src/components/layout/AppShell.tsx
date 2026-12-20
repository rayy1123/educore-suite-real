"use client";

import React, { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Sidebar, getNavigationGroups } from "@/components/layout/Sidebar";
import { Topbar } from "@/components/layout/Topbar";
import { DashboardOnboardingGuide } from "@/components/layout/DashboardOnboardingGuide";
import { formatRoleLabel } from "@/lib/enums";
import type { getCurrentSessionUser } from "@/modules/auth/session.service";

export interface AuthMeResponse {
  success: boolean;
  data?: Awaited<ReturnType<typeof getCurrentSessionUser>>;
}

interface AppShellProps {
  children: React.ReactNode;
  breadcrumbs?: { label: string; href?: string }[];
  allowedModules?: string[];
  activeSemesterLabel?: string;
  user?: {
    name: string;
    roleLabel: string;
    initials?: string;
  };
  unreadNotifications?: number;
  onLogout?: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export function useWorkspaceSession(enabled = true) {
  return useQuery<AuthMeResponse>({
    queryKey: ["auth-me"],
    queryFn: async () => {
      const res = await fetch("/api/v1/auth/me", {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!res.ok) return { success: false };
      return res.json();
    },
    enabled,
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    retry: false,
    refetchInterval: 30_000,
  });
}

export function AppShell({
  children,
  breadcrumbs,
  allowedModules,
  activeSemesterLabel,
  user,
  unreadNotifications,
  onLogout,
}: AppShellProps) {
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { data: meData } = useWorkspaceSession(!allowedModules || !user);
  const sessionAnchorRef = useRef<{ userId: string; roleCode: string } | null>(
    null,
  );

  const liveUser = meData?.data?.user;

  useEffect(() => {
    if (!meData) return;

    if (meData.success === false) {
      queryClient.clear();
      if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
        window.location.assign("/login");
      }
      return;
    }

    if (!liveUser) return;

    if (!sessionAnchorRef.current) {
      sessionAnchorRef.current = {
        userId: liveUser.id,
        roleCode: liveUser.roleCode,
      };
      return;
    }

    if (
      sessionAnchorRef.current.userId !== liveUser.id ||
      sessionAnchorRef.current.roleCode !== liveUser.roleCode
    ) {
      // Cookie changed in another browser tab; reload cleanly to avoid mixed role/UI state
      queryClient.clear();
      if (typeof window !== "undefined") {
        window.location.reload();
      }
    }
  }, [meData, liveUser, queryClient]);

  const resolvedAllowedModules =
    allowedModules ?? meData?.data?.allowedModules;
  const resolvedSemesterLabel =
    activeSemesterLabel ?? meData?.data?.activeSemester?.label;
  const resolvedUser =
    user ??
    (meData?.data?.user
      ? {
          name: meData.data.user.displayName,
          roleLabel: formatRoleLabel(meData.data.user.roleCode),
          initials: getInitials(meData.data.user.displayName),
        }
      : undefined);

  const liveClassOfficer = Boolean(meData?.data?.user?.classOfficer);

  return (
    <div className="educore-canvas-bg flex min-h-screen gap-0 text-[var(--text-primary)] md:gap-4 md:p-4">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:rounded-xl focus:bg-[var(--bg-surface-solid)] focus:px-4 focus:py-2 focus:shadow-lg">Lewati ke konten</a>
      <Sidebar
        allowedModules={resolvedAllowedModules}
        permissions={meData?.data?.permissions}
        roleCode={meData?.data?.user?.roleCode}
        hasActiveClassOfficer={liveClassOfficer}
        activeSemesterLabel={resolvedSemesterLabel}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <Topbar
          navigation={getNavigationGroups(
            resolvedAllowedModules,
            meData?.data?.permissions,
            meData?.data?.user?.roleCode,
            liveClassOfficer,
          )}
          breadcrumbs={breadcrumbs}
          user={resolvedUser}
          unreadNotifications={unreadNotifications}
          onLogout={onLogout}
          isHome={pathname === "/"}
          subtitle={
            [
              resolvedSemesterLabel,
              meData?.data?.user ? formatRoleLabel(meData.data.user.roleCode) : null,
            ]
              .filter(Boolean)
              .join(" • ") || undefined
          }
        />
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 px-4 pb-6 sm:px-6 md:px-0">
          <DashboardOnboardingGuide
            userId={liveUser?.id}
            roleCode={liveUser?.roleCode}
            displayName={resolvedUser?.name}
            hasClassOfficer={liveClassOfficer}
          />
          <div key={pathname} className="animate-blow-in">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
