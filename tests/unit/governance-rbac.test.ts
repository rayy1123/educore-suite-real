import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const sbMock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("../helpers/supabase-mock");
  return createSupabaseMock();
});

vi.mock("@/lib/db", () => ({
  supabaseAdmin: sbMock.supabaseAdmin,
  withPgTransaction: sbMock.withPgTransaction,
}));

import {
  SESSION_COOKIE_NAME,
  hashSessionToken,
  signSessionJwt,
} from "@/modules/auth/jwt.service";
import { AppError } from "@/lib/api-response";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import {
  createAnnouncement,
  getAllowedAnnouncementTargetRoles,
} from "@/modules/notifications/notification.service";
import { getNavigationGroups } from "@/components/layout/Sidebar";
import {
  getClassById,
  listClassOfficers,
  listClasses,
  upsertClassOfficer,
} from "@/modules/classes/class.service";
import {
  createSchoolAgenda,
  listSchoolAgendas,
} from "@/modules/agendas/agenda.service";
import { recordPiketLateness } from "@/modules/attendance/attendance.service";
import { GET as leaderboardGet } from "@/app/api/v1/epoin/leaderboard/route";

function makeAuth(
  roleCode: AuthenticatedContext["roleCode"],
  extra: Partial<AuthenticatedContext> = {},
): AuthenticatedContext {
  return {
    userId: `user-${roleCode.toLowerCase()}`,
    username: `u_${roleCode.toLowerCase()}`,
    roleCode,
    sessionId: "sess-1",
    studentId: roleCode === "SISWA" ? "stu-1" : null,
    teacherId: roleCode === "GURU" ? "tch-1" : null,
    ...extra,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  sbMock.reset();
});

describe("School Governance & RBAC Security Guards", () => {
  describe("Announcements Target Hierarchy", () => {
    it("restricts GURU and PEMBINA_ESKUL targets strictly to SISWA", () => {
      expect(getAllowedAnnouncementTargetRoles("GURU")).toEqual(["SISWA"]);
      expect(getAllowedAnnouncementTargetRoles("PEMBINA_ESKUL")).toEqual(["SISWA"]);
      expect(getAllowedAnnouncementTargetRoles("SISWA")).toEqual([]);
      expect(getAllowedAnnouncementTargetRoles("WAKIL_KEPALA_SEKOLAH")).toContain(
        "ADMIN",
      );
    });

    it("rejects GURU creating announcement addressed to WAKIL_KEPALA_SEKOLAH or ADMIN", async () => {
      const guruAuth = makeAuth("GURU");
      await expect(
        createAnnouncement(guruAuth, {
          title: "Pengumuman ke Pimpinan",
          body: "Harusnya ditolak oleh backend guard",
          targetRoles: ["WAKIL_KEPALA_SEKOLAH", "SISWA"],
          isPinned: false,
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("allows GURU creating announcement strictly addressed to SISWA", async () => {
      const guruAuth = makeAuth("GURU");
      sbMock.setTableHandler("Announcement", () => ({
        data: { id: "ann-1", title: "Info Tugas", targetRoles: ["SISWA"] },
        error: null,
      }));
      sbMock.setTableHandler("User", () => ({ data: [], error: null }));
      sbMock.setTableHandler("AuditLog", () => ({ data: null, error: null }));

      const created = await createAnnouncement(guruAuth, {
        title: "Info Tugas Kelas",
        body: "Kumpulkan tugas sebelum pukul 15.00 WIB",
        targetRoles: ["SISWA"],
        isPinned: false,
      });
      expect(created.id).toBe("ann-1");
    });
  });

  describe("Sidebar Navigation Role Filtering", () => {
    it("hides Ruang & Pengawas from STAF_TU even with CBT:READ and TEACHERS:READ", () => {
      const groups = getNavigationGroups(
        ["DASHBOARD", "TEACHERS", "CBT"],
        [
          { module: "DASHBOARD", action: "READ" },
          { module: "TEACHERS", action: "READ" },
          { module: "CBT", action: "READ" },
        ],
        "STAF_TU",
      );
      const hrefs = groups.flatMap((g) => g.items.map((i) => i.href));
      expect(hrefs).toContain("/teachers");
      expect(hrefs).toContain("/cbt");
      expect(hrefs).not.toContain("/cbt/proctoring");
    });

    it("hides Data Guru & Staf from GURU while keeping Ruang & Pengawas", () => {
      const groups = getNavigationGroups(
        ["DASHBOARD", "CBT", "ATTENDANCE"],
        [
          { module: "DASHBOARD", action: "READ" },
          { module: "CBT", action: "READ" },
          { module: "ATTENDANCE", action: "READ" },
        ],
        "GURU",
      );
      const hrefs = groups.flatMap((g) => g.items.map((i) => i.href));
      expect(hrefs).not.toContain("/teachers");
      expect(hrefs).toContain("/cbt/proctoring");
    });

    it("shows only alwaysShow links before allowedModules finishes loading", () => {
      const groups = getNavigationGroups(undefined, undefined, undefined);
      const hrefs = groups.flatMap((g) => g.items.map((i) => i.href));
      expect(hrefs).toEqual(["/profile"]);
    });
  });

  describe("Student Data Privacy & Class Officer RBAC", () => {
    it("blocks SISWA from reading class rosters, class officers, and peer leaderboard", async () => {
      const siswaAuth = makeAuth("SISWA");
      await expect(listClasses(siswaAuth, {})).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(getClassById(siswaAuth, "cls-1")).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(listClassOfficers(siswaAuth, {})).rejects.toMatchObject({
        code: "FORBIDDEN",
      });

      const jti = "jti-siswa-lb";
      const sid = "sid-siswa-lb";
      const jwt = await signSessionJwt(
        { sid, jti, sub: siswaAuth.userId, roleCode: "SISWA" },
        3600,
      );
      sbMock.setTableHandler("Session", () => ({
        data: {
          id: sid,
          userId: siswaAuth.userId,
          tokenHash: hashSessionToken(jti),
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          revokedAt: null,
          user: {
            id: siswaAuth.userId,
            username: "2026001",
            roleCode: "SISWA",
            isActive: true,
            deletedAt: null,
            student: { id: "stu-1" },
            teacherStaff: null,
          },
        },
        error: null,
      }));
      sbMock.setTableHandler("RolePermission", () => ({
        data: { id: "rp-1" },
        error: null,
      }));

      const req = new NextRequest("http://localhost/api/v1/epoin/leaderboard", {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${jwt}` },
      });
      const res = await leaderboardGet(req);
      expect(res.status).toBe(403);
    });

    it("denies non-homeroom GURU from setting class officers, allows Wali Kelas", async () => {
      const guruAuth = makeAuth("GURU", { teacherId: "tch-other" });
      sbMock.setTableHandler("ClassRoom", () => ({
        data: {
          id: "cls-1",
          name: "XI RPL 1",
          academicYearId: "ay-1",
          homeroomTeacherId: "tch-wali",
        },
        error: null,
      }));

      await expect(
        upsertClassOfficer(guruAuth, {
          classRoomId: "cls-1",
          studentId: "stu-1",
          positionCode: "KETUA_KELAS",
          positionTitle: "Ketua Kelas",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      const waliAuth = makeAuth("GURU", { teacherId: "tch-wali" });
      sbMock.setTableHandler("ClassEnrollment", () => ({
        data: { id: "enr-1", studentId: "stu-1" },
        error: null,
      }));
      sbMock.pgQuery.mockImplementation(async (sql: string) => {
        if (sql.includes("SELECT id")) return { rows: [] };
        return { rows: [{ id: "off-1" }] };
      });

      const created = await upsertClassOfficer(waliAuth, {
        classRoomId: "cls-1",
        studentId: "stu-1",
        positionCode: "KETUA_KELAS",
        positionTitle: "Ketua Kelas",
      });
      expect(created.id).toBe("off-1");
    });
  });

  describe("School Meeting Agenda & Piket Lateness Guards", () => {
    it("denies GURU creating SchoolMeetingAgenda and denies SISWA reading it", async () => {
      await expect(listSchoolAgendas(makeAuth("SISWA"), { limit: 10 })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });

      await expect(
        createSchoolAgenda(makeAuth("GURU"), {
          title: "Rapat Ilegal",
          agendaType: "RAPAT_TEKNIS",
          meetingDate: "2026-12-20",
          startTime: "10:00",
          endTime: "11:00",
          location: "Ruang Guru",
          targetRoles: ["GURU"],
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      sbMock.pgQuery.mockResolvedValue({ rows: [{ id: "ag-1" }] });
      sbMock.setTableHandler("User", () => ({ data: [], error: null }));
      const created = await createSchoolAgenda(makeAuth("WAKIL_KEPALA_SEKOLAH"), {
        title: "Rapat Teknis Persiapan UAS",
        agendaType: "RAPAT_TEKNIS",
        meetingDate: "2026-12-20",
        startTime: "13:00",
        endTime: "14:30",
        location: "Ruang Rapat SMK Nusantara",
        targetRoles: ["GURU", "WAKIL_KEPALA_SEKOLAH"],
      });
      expect(created.id).toBe("ag-1");
    });

    it("denies GURU recording piket lateness without active DutyEvent", async () => {
      sbMock.setTableHandler("DutyEventAssignment", () => ({
        data: [],
        error: null,
      }));

      await expect(
        recordPiketLateness(makeAuth("GURU"), {
          studentId: "stu-1",
          arrivalTime: "07:25",
          date: "2026-12-13",
          notes: "Terlambat masuk gerbang",
        }),
      ).rejects.toBeInstanceOf(AppError);
    });
  });
});
