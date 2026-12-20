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
import { GET as epoinStudentPdfGet } from "@/app/api/v1/epoin/students/[studentId]/pdf/route";

async function makeAuthedRequest(
  url: string,
  opts: {
    roleCode: "SISWA" | "GURU" | "WAKIL_KEPALA_SEKOLAH" | "ADMIN";
    userId?: string;
    studentId?: string | null;
    teacherId?: string | null;
  },
) {
  const jti = "test-jti-pdf";
  const sid = "test-sid-pdf";
  const userId = opts.userId ?? "user-pdf-1";
  const jwt = await signSessionJwt(
    {
      sid,
      jti,
      sub: userId,
      roleCode: opts.roleCode,
    },
    3600,
  );

  sbMock.setTableHandler("Session", () => ({
    data: {
      id: sid,
      userId,
      tokenHash: hashSessionToken(jti),
      expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
      revokedAt: null,
      user: {
        id: userId,
        username: opts.roleCode.toLowerCase(),
        roleCode: opts.roleCode,
        isActive: true,
        deletedAt: null,
        student: opts.studentId ? { id: opts.studentId } : null,
        teacherStaff: opts.teacherId ? { id: opts.teacherId } : null,
      },
    },
    error: null,
  }));

  sbMock.setTableHandler("RolePermission", () => ({
    data: { id: "rp-epoin-read" },
    error: null,
  }));

  return new NextRequest(url, {
    method: "GET",
    headers: {
      cookie: `${SESSION_COOKIE_NAME}=${jwt}`,
      host: "localhost:3000",
    },
  });
}

describe("E-Poin Student Summary PDF API Integration Tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sbMock.reset();
  });

  it("returns 200 PDF buffer for SISWA accessing own Rapor Poin PDF and logs audit", async () => {
    const req = await makeAuthedRequest(
      "http://localhost:3000/api/v1/epoin/students/stu-self/pdf",
      {
        roleCode: "SISWA",
        userId: "user-siswa-1",
        studentId: "stu-self",
      },
    );

    sbMock.queueResult("Student", {
      data: {
        id: "stu-self",
        nis: "2026001",
        fullName: "Aulia Putri",
        enrollments: [
          { isActive: true, classRoom: { id: "cls-1", name: "XI RPL 1" } },
        ],
      },
      error: null,
    });
    sbMock.queueResult("Semester", {
      data: {
        id: "sem-1",
        academicYearId: "ay-1",
        academicYear: { name: "2026/2027" },
      },
      error: null,
    });
    sbMock.queueResult("SchoolSetting", {
      data: {
        schoolName: "SMK Nusantara Jakarta",
        address: "Jl. Pendidikan Merdeka No. 1, Jakarta",
      },
      error: null,
    });
    sbMock.queueResult("PointRecord", {
      data: [
        {
          id: "rec-1",
          type: "ACHIEVEMENT",
          pointsSnapshot: 20,
          occurredAt: "2026-08-15T00:00:00.000Z",
          notes: "Juara 1 LKS Web Design",
          category: { code: "ACH-01", name: "Juara Lomba" },
          recordedByUser: {
            id: "u-guru",
            username: "guru_budi",
            roleCode: "GURU",
            teacherStaff: { fullName: "Budi Hartono, S.Pd." },
            student: null,
          },
        },
        {
          id: "rec-2",
          type: "VIOLATION",
          pointsSnapshot: 5,
          occurredAt: "2026-08-18T00:00:00.000Z",
          notes: "Terlambat masuk kelas",
          category: { code: "VIO-01", name: "Keterlambatan" },
          recordedByUser: {
            id: "u-wakil",
            username: "wakil_siti",
            roleCode: "WAKIL_KEPALA_SEKOLAH",
            teacherStaff: { fullName: "Dra. Siti Aminah" },
            student: null,
          },
        },
      ],
      error: null,
    });
    sbMock.queueResult("SanctionCase", {
      data: [],
      error: null,
    });

    const res = await epoinStudentPdfGet(req, {
      params: Promise.resolve({ studentId: "stu-self" }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Content-Disposition")).toBe(
      'attachment; filename="rapor-poin-2026001.pdf"',
    );

    const bytes = Buffer.from(await res.arrayBuffer());
    expect(bytes.subarray(0, 5).toString("utf8")).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(500);

    const auditCall = sbMock.calls.find(
      (c) => c.table === "AuditLog" && c.op === "insert",
    );
    expect(auditCall).toBeDefined();
    expect(auditCall?.payload).toEqual(
      expect.objectContaining({
        actorUserId: "user-siswa-1",
        actorRole: "SISWA",
        module: "EPOIN",
        action: "EXPORT_EPOIN_PDF",
        entityType: "Student",
        entityId: "stu-self",
      }),
    );
  });

  it("returns 403 FORBIDDEN when SISWA tries to access another student's Rapor Poin PDF", async () => {
    const req = await makeAuthedRequest(
      "http://localhost:3000/api/v1/epoin/students/stu-other/pdf",
      {
        roleCode: "SISWA",
        userId: "user-siswa-1",
        studentId: "stu-self",
      },
    );

    const res = await epoinStudentPdfGet(req, {
      params: Promise.resolve({ studentId: "stu-other" }),
    });
    const json = await res.json();

    expect(res.status).toBe(403);
    expect(json.success).toBe(false);
    expect(json.error.code).toBe("FORBIDDEN");
  });

  it("allows staff (WAKIL_KEPALA_SEKOLAH) to export any student's Rapor Poin PDF", async () => {
    const req = await makeAuthedRequest(
      "http://localhost:3000/api/v1/epoin/students/stu-target/pdf",
      {
        roleCode: "WAKIL_KEPALA_SEKOLAH",
        userId: "user-wakil-1",
        teacherId: "t-wakil-1",
      },
    );

    sbMock.queueResult("Student", {
      data: {
        id: "stu-target",
        nis: "2026099",
        fullName: "Bima Sakti",
        enrollments: [
          { isActive: true, classRoom: { id: "cls-2", name: "XII TKJ 2" } },
        ],
      },
      error: null,
    });
    sbMock.queueResult("Semester", {
      data: {
        id: "sem-1",
        academicYearId: "ay-1",
        academicYear: { name: "2026/2027" },
      },
      error: null,
    });
    sbMock.queueResult("SchoolSetting", {
      data: null,
      error: null,
    });
    sbMock.queueResult("PointRecord", { data: [], error: null });
    sbMock.queueResult("SanctionCase", {
      data: [
        {
          id: "sc-1",
          tier: "SP_1",
          netScoreAtTrigger: -25,
          status: "IN_GUIDANCE",
          guidanceNotes: "Pembinaan wali kelas terjadwal.",
          createdAt: "2026-08-20T00:00:00.000Z",
        },
      ],
      error: null,
    });

    const res = await epoinStudentPdfGet(req, {
      params: Promise.resolve({ studentId: "stu-target" }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    const bytes = Buffer.from(await res.arrayBuffer());
    expect(bytes.subarray(0, 5).toString("utf8")).toBe("%PDF-");
  });
});
