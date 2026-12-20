// @vitest-environment jsdom
import React from "react";
import { describe, expect, it, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  StudentReactiveGuidance,
  buildReactiveStudentTips,
} from "@/components/dashboard/StudentReactiveGuidance";
import type { StudentDashboardSummary } from "@/components/dashboard/types";

afterEach(() => {
  cleanup();
});

function makeSummary(
  overrides: Partial<StudentDashboardSummary> = {},
): StudentDashboardSummary {
  return {
    roleScope: "SISWA",
    activeSemester: {
      id: "sem-1",
      number: 1,
      name: "Ganjil",
      academicYearName: "2026/2027",
    },
    student: {
      id: "stu-1",
      nis: "2026001",
      nisn: "0091234567",
      fullName: "Naufal Hidayat",
      photoUrl: null,
      className: "XI RPL 1",
      majorName: "Rekayasa Perangkat Lunak",
    },
    epoin: {
      netScore: 40,
      achievementTotal: 45,
      violationTotal: 5,
      guidanceTier: "NORMAL",
      dailyTip: "Hadir tepat waktu setiap pagi.",
    },
    attendanceBySemester: {
      semester1: { hadir: 18, izin: 1, sakit: 1, alpha: 0, total: 20, percentage: 90 },
      semester2: { hadir: 0, izin: 0, sakit: 0, alpha: 0, total: 0, percentage: 0 },
    },
    upcomingExams: [],
    recentActivities: [],
    pointCategories: { achievements: [], violations: [] },
    announcements: [],
    ...overrides,
  };
}

describe("StudentReactiveGuidance", () => {
  it("reacts to active CBT exams and SP status by prioritizing relevant deep links", () => {
    const tips = buildReactiveStudentTips(
      makeSummary({
        epoin: {
          netScore: -25,
          achievementTotal: 0,
          violationTotal: 25,
          guidanceTier: "SP_1",
          dailyTip: "Jaga kedisiplinan.",
        },
        upcomingExams: [
          {
            id: "exam-1",
            title: "PTS Pemrograman Web",
            subjectName: "Pemrograman Web",
            subjectCode: "PWB",
            startAt: "2026-12-12T08:00:00.000Z",
            endAt: "2026-12-12T10:00:00.000Z",
            durationMinutes: 60,
            status: "ONGOING",
          },
        ],
      }),
    );

    expect(tips).toHaveLength(2);
    expect(tips[0]?.href).toBe("/cbt");
    expect(tips[1]?.href).toBe("/epoin");
    expect(tips[1]?.title).toContain("SP 1");
  });

  it("renders interactive menu finder that filters student actions by keyword", () => {
    render(<StudentReactiveGuidance data={makeSummary()} />);

    expect(screen.getByText("Panduan Aksi untuk Anda")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /mau melakukan apa/i }));

    const searchInput = screen.getByLabelText("Cari panduan menu siswa");
    fireEvent.change(searchInput, { target: { value: "banding" } });

    expect(
      screen.getByText("Ajukan banding jika poin pelanggaran keliru"),
    ).toBeTruthy();
    expect(
      screen.queryByText("Ubah foto profil atau ganti password"),
    ).toBeNull();
  });
});
