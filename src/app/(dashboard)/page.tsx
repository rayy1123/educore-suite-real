"use client";

import React from "react";
import dynamic from "next/dynamic";
import { useQuery } from "@tanstack/react-query";
import { AppShell, useWorkspaceSession } from "@/components/layout/AppShell";
import { SchoolAgenda } from "@/components/dashboard/SchoolAgenda";
import {
  CardSkeleton,
  EmptyState,
  ErrorBanner,
  Skeleton,
} from "@/components/ui/states";
import type { DashboardSummary } from "@/components/dashboard/types";

const StudentDashboard = dynamic(
  () =>
    import("@/components/dashboard/StudentDashboard").then(
      (m) => m.StudentDashboard,
    ),
  { loading: () => <DashboardLoadingSkeleton /> },
);

const StaffDashboard = dynamic(
  () =>
    import("@/components/dashboard/StaffDashboard").then(
      (m) => m.StaffDashboard,
    ),
  { loading: () => <DashboardLoadingSkeleton /> },
);

interface DashboardSummaryResponse {
  success: boolean;
  data?: DashboardSummary;
  error?: { message?: string };
}

function DashboardLoadingSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="mt-2 h-6 w-56" />
          <Skeleton className="mt-5 h-10 w-24" />
          <Skeleton className="mt-5 h-3 w-full rounded-full" />
          <Skeleton className="mt-5 h-16 w-full" />
        </div>
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="mt-2 h-6 w-48" />
          <div className="mt-5 flex items-center gap-5">
            <Skeleton className="h-40 w-40 rounded-full" />
            <div className="grid flex-1 grid-cols-2 gap-2.5">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <CardSkeleton />
        <CardSkeleton />
        <CardSkeleton />
        <CardSkeleton />
      </div>
    </div>
  );
}

export default function DashboardHomePage() {
  const { data: session } = useWorkspaceSession();
  const { data, isLoading, isError, error, refetch } =
    useQuery<DashboardSummary>({
      queryKey: ["dashboard-summary"],
      queryFn: async () => {
        const res = await fetch("/api/v1/dashboard/summary");
        const json = (await res.json()) as DashboardSummaryResponse;
        if (!res.ok || !json.success || !json.data) {
          throw new Error(
            json.error?.message ?? "Gagal memuat ringkasan dashboard",
          );
        }
        return json.data;
      },
      staleTime: 60 * 1000,
    });

  const schoolAgenda = (
    <SchoolAgenda
      data={data}
      modules={session?.data?.allowedModules ?? []}
      canApprove={session?.data?.permissions?.some(({ module, action }) => module === "EPOIN" && action === "APPROVE") ?? false}
    />
  );
  const isStaffView = data?.roleScope === "STAFF";

  return (
    <AppShell breadcrumbs={[{ label: "Beranda" }]}>
      <div className="mx-auto max-w-[96rem] space-y-6">
        {!isStaffView && schoolAgenda}

        {isLoading ? (
          <DashboardLoadingSkeleton />
        ) : isError && !data ? (
          <ErrorBanner
            title="Ringkasan belum bisa dimuat"
            message={
              error instanceof Error
                ? error.message
                : "Tidak dapat memuat data dashboard."
            }
            onRetry={() => void refetch()}
          />
        ) : !data ? (
          <EmptyState
            title="Data dashboard belum tersedia"
            description="Silakan muat ulang halaman untuk mencoba kembali."
            actionLabel="Muat Ulang"
            onAction={() => void refetch()}
          />
        ) : data.roleScope === "SISWA" ? (
          <StudentDashboard data={data} />
        ) : (
          <StaffDashboard data={data} />
        )}
        {isStaffView && schoolAgenda}
      </div>
    </AppShell>
  );
}
