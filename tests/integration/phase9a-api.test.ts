import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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
import { POST as createJournalPost } from "@/app/api/v1/ejournal/route";
import { PATCH as verifyJournalPatch } from "@/app/api/v1/ejournal/[id]/verify/route";
import { POST as upsertComponentsPost } from "@/app/api/v1/erapor/components/route";
import { PATCH as publishCardPatch } from "@/app/api/v1/erapor/cards/[id]/publish/route";
import { POST as createLetterPost } from "@/app/api/v1/esurat/letters/route";
import { GET as listArchivesGet } from "@/app/api/v1/buku-induk/route";
import { POST as createSnapshotPost } from "@/app/api/v1/buku-induk/[studentId]/snapshot/route";

describe("Phase 9A Academic & Document Modules Integration Tests", () => {
  let guruToken = "";
  let wakilToken = "";
  let adminToken = "";
  let tuToken = "";
  let studentToken = "";

  const jtis = {
    GURU: "jti-9a-guru",
    WAKIL_KEPALA_SEKOLAH: "jti-9a-wakil",
    ADMIN: "jti-9a-admin",
    STAF_TU: "jti-9a-tu",
    SISWA: "jti-9a-siswa",
  };

  beforeAll(async () => {
    process.env.DATABASE_URL =
      process.env.DATABASE_URL || "postgresql://user:pass@localhost:5432/educore";
    process.env.AUTH_SECRET =
      process.env.AUTH_SECRET || "test-auth-secret-at-least-32-chars-long!!";
    process.env.CRON_SECRET = process.env.CRON_SECRET || "test-cron-secret";

    const exp = 3600;
    guruToken = await signSessionJwt(
      { sid: "s-guru", jti: jtis.GURU, sub: "u-guru", roleCode: "GURU" },
      exp,
    );
    wakilToken = await signSessionJwt(
      { sid: "s-wakil", jti: jtis.WAKIL_KEPALA_SEKOLAH, sub: "u-wakil", roleCode: "WAKIL_KEPALA_SEKOLAH" },
      exp,
    );
    adminToken = await signSessionJwt(
      { sid: "s-admin", jti: jtis.ADMIN, sub: "u-admin", roleCode: "ADMIN" },
      exp,
    );
    tuToken = await signSessionJwt(
      { sid: "s-tu", jti: jtis.STAF_TU, sub: "u-tu", roleCode: "STAF_TU" },
      exp,
    );
    studentToken = await signSessionJwt(
      { sid: "s-siswa", jti: jtis.SISWA, sub: "u-siswa", roleCode: "SISWA" },
      exp,
    );
  });

  function mockSessionFor(role: keyof typeof jtis, allowPermission = true) {
    const userMap = {
      GURU: {
        id: "u-guru",
        username: "guru1",
        roleCode: "GURU",
        student: null,
        teacherStaff: { id: "t-1" },
      },
      WAKIL_KEPALA_SEKOLAH: {
        id: "u-wakil",
        username: "wakil1",
        roleCode: "WAKIL_KEPALA_SEKOLAH",
        student: null,
        teacherStaff: { id: "t-2" },
      },
      ADMIN: {
        id: "u-admin",
        username: "admin1",
        roleCode: "ADMIN",
        student: null,
        teacherStaff: null,
      },
      STAF_TU: {
        id: "u-tu",
        username: "tu1",
        roleCode: "STAF_TU",
        student: null,
        teacherStaff: { id: "t-3" },
      },
      SISWA: {
        id: "u-siswa",
        username: "siswa1",
        roleCode: "SISWA",
        student: { id: "stu-1" },
        teacherStaff: null,
      },
    };
    sbMock.setTableHandler("Session", () => ({
      data: {
        id: role === "WAKIL_KEPALA_SEKOLAH" ? "s-wakil" : `s-${role.toLowerCase()}`,
        userId: userMap[role].id,
        tokenHash: hashSessionToken(jtis[role]),
        revokedAt: null,
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        user: {
          ...userMap[role],
          isActive: true,
          deletedAt: null,
        },
      },
      error: null,
    }));

    sbMock.setTableHandler("RolePermission", () => ({
      data: allowPermission ? { id: "rp-1" } : null,
      error: null,
    }));
  }

  beforeEach(() => {
    vi.clearAllMocks();
    sbMock.reset();
    sbMock.pgQuery.mockResolvedValue({ rows: [] });
  });

  it("EJOURNAL: GURU creates journal and WAKIL verifies it", async () => {
    mockSessionFor("GURU", true);
    sbMock.queueResult("TeachingAssignment", {
      data: { id: "ta-1", teacherId: "t-1" },
      error: null,
    });
    sbMock.queueResult("TeachingJournal", {
      data: {
        id: "j-1",
        teachingAssignmentId: "ta-1",
        topic: "Aljabar Linear",
        absentCount: 2,
        status: "SUBMITTED",
      },
      error: null,
    });

    const createReq = new NextRequest("http://localhost:3000/api/v1/ejournal", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:3000",
        Cookie: `${SESSION_COOKIE_NAME}=${guruToken}`,
      },
      body: JSON.stringify({
        teachingAssignmentId: "ta-1",
        date: "2026-03-15",
        topic: "Aljabar Linear",
        learningMethod: "Diskusi Kelompok",
        absentStudentIds: ["stu-1", "stu-2"],
      }),
    });
    const createRes = await createJournalPost(createReq);
    expect(createRes.status).toBe(201);
    const createJson = await createRes.json();
    expect(createJson.data.status).toBe("SUBMITTED");
    expect(
      sbMock.calls.filter((c) => c.table === "AuditLog" && c.op === "insert")
        .length,
    ).toBe(1);

    // Now WAKIL verifies
    mockSessionFor("WAKIL_KEPALA_SEKOLAH", true);
    sbMock.queueResult(
      "TeachingJournal",
      {
        data: { id: "j-1", status: "SUBMITTED", verifierNotes: null },
        error: null,
      },
      {
        data: {
          id: "j-1",
          status: "VERIFIED",
          verifierNotes: "Lengkap",
        },
        error: null,
      },
    );

    const verifyReq = new NextRequest(
      "http://localhost:3000/api/v1/ejournal/j-1/verify",
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
          Cookie: `${SESSION_COOKIE_NAME}=${wakilToken}`,
        },
        body: JSON.stringify({
          status: "VERIFIED",
          verifierNotes: "Lengkap",
        }),
      },
    );
    const verifyRes = await verifyJournalPatch(verifyReq, {
      params: Promise.resolve({ id: "j-1" }),
    });
    expect(verifyRes.status).toBe(200);
    const verifyJson = await verifyRes.json();
    expect(verifyJson.data.status).toBe("VERIFIED");
  });

  it("ERAPOR: rejects component weights != 100% with 400 and publishes ReportCard with Notification", async () => {
    mockSessionFor("GURU", true);

    const invalidReq = new NextRequest(
      "http://localhost:3000/api/v1/erapor/components",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
          Cookie: `${SESSION_COOKIE_NAME}=${guruToken}`,
        },
        body: JSON.stringify({
          subjectId: "sub-1",
          semesterId: "sem-1",
          components: [
            { name: "TUGAS", weightPercent: 40 },
            { name: "PAS", weightPercent: 40 },
          ],
        }),
      },
    );
    const invalidRes = await upsertComponentsPost(invalidReq);
    expect(invalidRes.status).toBe(400);
    const invalidJson = await invalidRes.json();
    expect(invalidJson.error.code).toBe("VALIDATION_ERROR");

    // ADMIN publishes report card
    mockSessionFor("ADMIN", true);
    sbMock.queueResult(
      "ReportCard",
      {
        data: {
          id: "rc-1",
          status: "DRAFT",
          student: { id: "stu-1", userId: "u-siswa", fullName: "Budi" },
          semester: { id: "sem-1", name: "Ganjil" },
        },
        error: null,
      },
      {
        data: {
          id: "rc-1",
          status: "PUBLISHED",
          homeroomNotes: "Tingkatkan prestasi",
        },
        error: null,
      },
    );

    const pubReq = new NextRequest(
      "http://localhost:3000/api/v1/erapor/cards/rc-1/publish",
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
          Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
        },
        body: JSON.stringify({ homeroomNotes: "Tingkatkan prestasi" }),
      },
    );
    const pubRes = await publishCardPatch(pubReq, {
      params: Promise.resolve({ id: "rc-1" }),
    });
    expect(pubRes.status).toBe(200);
    const pubJson = await pubRes.json();
    expect(pubJson.data.status).toBe("PUBLISHED");
    expect(sbMock.pgQuery).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "Notification"'),
      expect.any(Array),
    );
    expect(sbMock.pgQuery).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "AuditLog"'),
      expect.any(Array),
    );
  });

  it("ESURAT: STAF_TU creates letter with auto-numbered reference and links SanctionCase", async () => {
    mockSessionFor("STAF_TU", true);
    sbMock.queueResult("SchoolSetting", {
      data: { npsn: "20260099", schoolName: "SMK EduCore" },
      error: null,
    });
    sbMock.queueResult(
      "Letter",
      { data: null, error: null, count: 4 },
      {
        data: {
          id: "let-1",
          referenceNumber: "005/SP/20260099/III/2026",
          direction: "OUTGOING",
          categoryCode: "SP",
        },
        error: null,
      },
    );
    sbMock.queueResult("LetterTemplate", {
      data: {
        id: "tpl-sp1",
        bodyHtml: "Surat untuk {{studentName}} ({{nis}}) - {{spLevel}}",
      },
      error: null,
    });
    sbMock.queueResult("SanctionCase", {
      data: { id: "sc-1" },
      error: null,
    });

    sbMock.pgQuery.mockResolvedValueOnce({ rows: [{ id: "let-1" }] });

    const req = new NextRequest(
      "http://localhost:3000/api/v1/esurat/letters",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
          Cookie: `${SESSION_COOKIE_NAME}=${tuToken}`,
        },
        body: JSON.stringify({
          direction: "OUTGOING",
          categoryCode: "SP",
          subject: "Surat Peringatan 1",
          recipientOrSender: "Orang Tua Budi",
          letterDate: "2026-03-15",
          templateId: "tpl-sp1",
          sanctionCaseId: "sc-1",
          relatedStudentId: "stu-1",
          templateVars: {
            studentName: "Budi",
            nis: "2026001",
            spLevel: "SP_1",
          },
        }),
      },
    );
    const res = await createLetterPost(req);
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.data.referenceNumber).toBe("005/SP/20260099/III/2026");
    expect(sbMock.pgQuery).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE "SanctionCase" SET "letterId" = $1'),
      ["let-1", "sc-1"],
    );
  });

  it("BUKU_INDUK: blocks SISWA with 403 FORBIDDEN and allows STAF_TU snapshot + search", async () => {
    mockSessionFor("SISWA", false);

    const blockedGet = new NextRequest(
      "http://localhost:3000/api/v1/buku-induk",
      {
        method: "GET",
        headers: { Cookie: `${SESSION_COOKIE_NAME}=${studentToken}` },
      },
    );
    const blockedGetRes = await listArchivesGet(blockedGet);
    expect(blockedGetRes.status).toBe(403);

    const blockedPost = new NextRequest(
      "http://localhost:3000/api/v1/buku-induk/stu-1/snapshot",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
        body: JSON.stringify({ graduationYear: 2027 }),
      },
    );
    const blockedPostRes = await createSnapshotPost(blockedPost, {
      params: Promise.resolve({ studentId: "stu-1" }),
    });
    expect(blockedPostRes.status).toBe(403);

    // STAF_TU creates snapshot
    mockSessionFor("STAF_TU", true);
    sbMock.queueResult("Student", {
      data: {
        id: "stu-1",
        nis: "2026001",
        nisn: "0099887766",
        fullName: "Budi Santoso",
        gender: "L",
        birthPlace: "Jakarta",
        birthDate: "2009-05-01T00:00:00.000Z",
        address: "Jl. Merdeka",
        phone: "08123456789",
        entryYear: 2024,
        status: "ACTIVE",
        guardians: [],
        enrollments: [],
        reportCards: [],
        pointRecords: [
          { type: "ACHIEVEMENT", pointsSnapshot: 20, status: "APPROVED" },
        ],
        sanctionCases: [],
      },
      error: null,
    });
    sbMock.pgQuery.mockResolvedValueOnce({
      rows: [
        {
          id: "arch-1",
          graduationYear: 2027,
          certificateNumber: "DN-01/2027",
        },
      ],
    });
    sbMock.queueResult("StudentArchiveRecord", {
      data: {
        id: "arch-1",
        studentId: "stu-1",
        nis: "2026001",
        fullName: "Budi Santoso",
        graduationYear: 2027,
        certificateNumber: "DN-01/2027",
      },
      error: null,
    });

    const snapReq = new NextRequest(
      "http://localhost:3000/api/v1/buku-induk/stu-1/snapshot",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
          Cookie: `${SESSION_COOKIE_NAME}=${tuToken}`,
        },
        body: JSON.stringify({
          graduationYear: 2027,
          certificateNumber: "DN-01/2027",
        }),
      },
    );
    const snapRes = await createSnapshotPost(snapReq, {
      params: Promise.resolve({ studentId: "stu-1" }),
    });
    expect(snapRes.status).toBe(201);
    const snapJson = await snapRes.json();
    expect(snapJson.data.nis).toBe("2026001");
    expect(sbMock.pgQuery).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "AuditLog"'),
      expect.any(Array),
    );
  });
});
