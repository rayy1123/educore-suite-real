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
import { GET as academicsStructureGet } from "@/app/api/v1/academics/structure/route";
import {
  GET as studentsGet,
  POST as studentsPost,
} from "@/app/api/v1/students/route";
import {
  GET as studentByIdGet,
  PATCH as studentByIdPatch,
  DELETE as studentByIdDelete,
} from "@/app/api/v1/students/[id]/route";
import { POST as studentsImportPost } from "@/app/api/v1/students/import/route";
import {
  GET as teachersGet,
  POST as teachersPost,
} from "@/app/api/v1/teachers/route";
import { POST as teacherAssignmentsPost } from "@/app/api/v1/teachers/[id]/assignments/route";

beforeEach(() => {
  vi.clearAllMocks();
  sbMock.reset();
});

async function createAuthHeaders(params: {
  userId: string;
  username: string;
  roleCode: "ADMIN" | "SISWA" | "STAF_TU";
  studentId?: string | null;
  teacherId?: string | null;
}) {
  const jti = `jti-${params.userId}`;
  const sid = `sid-${params.userId}`;
  const jwt = await signSessionJwt(
    {
      sid,
      jti,
      sub: params.userId,
      roleCode: params.roleCode,
    },
    3600,
  );

  sbMock.setTableHandler("Session", () => ({
    data: {
      id: sid,
      userId: params.userId,
      tokenHash: hashSessionToken(jti),
      expiresAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString(),
      revokedAt: null,
      user: {
        id: params.userId,
        username: params.username,
        roleCode: params.roleCode,
        isActive: true,
        deletedAt: null,
        student: params.studentId ? { id: params.studentId } : null,
        teacherStaff: params.teacherId ? { id: params.teacherId } : null,
      },
    },
    error: null,
  }));

  sbMock.setTableHandler("RolePermission", () => ({
    data: { id: "rp_allowed" },
    error: null,
  }));

  return {
    cookie: `${SESSION_COOKIE_NAME}=${jwt}`,
    origin: "http://localhost:3000",
    host: "localhost:3000",
  };
}

describe("Phase 4 & 5 Students, Teachers & Academic Structure API Tests", () => {
  it("GET /api/v1/academics/structure returns 401 when unauthenticated and 200 when authenticated", async () => {
    const unauthReq = new NextRequest(
      "http://localhost:3000/api/v1/academics/structure",
    );
    const unauthRes = await academicsStructureGet(unauthReq);
    expect(unauthRes.status).toBe(401);

    const headers = await createAuthHeaders({
      userId: "usr_admin",
      username: "admin",
      roleCode: "ADMIN",
    });

    sbMock.setTableHandler("AcademicYear", () => ({
      data: {
        id: "ay_1",
        name: "2026/2027",
        startDate: "2026-07-01T00:00:00.000Z",
        endDate: "2027-06-30T00:00:00.000Z",
        isActive: true,
      },
      error: null,
    }));
    sbMock.setTableHandler("Semester", () => ({
      data: [
        {
          id: "sem_1",
          academicYearId: "ay_1",
          number: 1,
          name: "Ganjil",
          isActive: true,
        },
      ],
      error: null,
    }));
    sbMock.setTableHandler("Major", () => ({
      data: [{ id: "maj_1", code: "RPL", name: "Rekayasa Perangkat Lunak" }],
      error: null,
    }));
    sbMock.setTableHandler("ClassRoom", () => ({
      data: [
        {
          id: "cls_1",
          name: "XI RPL 1",
          gradeLevel: 11,
          majorId: "maj_1",
          academicYearId: "ay_1",
          homeroomTeacherId: null,
          major: { id: "maj_1", code: "RPL", name: "Rekayasa Perangkat Lunak" },
          homeroomTeacher: null,
        },
      ],
      error: null,
    }));
    sbMock.setTableHandler("Subject", () => ({
      data: [
        {
          id: "sub_1",
          code: "PBO",
          name: "Pemrograman Berorientasi Objek",
          kkm: 75,
        },
      ],
      error: null,
    }));

    const authReq = new NextRequest(
      "http://localhost:3000/api/v1/academics/structure",
      { headers },
    );
    const authRes = await academicsStructureGet(authReq);
    expect(authRes.status).toBe(200);
    const json = await authRes.json();
    expect(json.success).toBe(true);
    expect(json.data.activeAcademicYear.name).toBe("2026/2027");
    expect(json.data.classRooms).toHaveLength(1);
    expect(json.data.subjects).toHaveLength(1);
  });

  it("STUDENTS CRUD: list, create, update, soft-delete, and 409 on duplicate NIS", async () => {
    const headers = await createAuthHeaders({
      userId: "usr_admin",
      username: "admin",
      roleCode: "ADMIN",
    });

    // 1. GET /api/v1/students
    sbMock.queueResult("Student", {
      data: [
        {
          id: "stu_1",
          userId: "usr_s1",
          nis: "2026001",
          fullName: "Budi Santoso",
          gender: "MALE",
          entryYear: 2026,
          status: "ACTIVE",
          createdAt: "2026-07-01T00:00:00.000Z",
          updatedAt: "2026-07-01T00:00:00.000Z",
          user: { id: "usr_s1", username: "2026001", email: null, isActive: true },
          guardians: [],
          enrollments: [],
        },
      ],
      count: 1,
      error: null,
    });

    const listReq = new NextRequest(
      "http://localhost:3000/api/v1/students?page=1&limit=10",
      { headers },
    );
    const listRes = await studentsGet(listReq);
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.data).toHaveLength(1);
    expect(listJson.meta.total).toBe(1);

    // 2. POST /api/v1/students -> 409 on duplicate NIS
    sbMock.queueResult("Student", {
      data: { nis: "2026001", nisn: null },
      error: null,
    });
    const dupReq = new NextRequest("http://localhost:3000/api/v1/students", {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({
        nis: "2026001",
        fullName: "Budi Duplikat",
        gender: "MALE",
        entryYear: 2026,
      }),
    });
    const dupRes = await studentsPost(dupReq);
    expect(dupRes.status).toBe(409);
    const dupJson = await dupRes.json();
    expect(dupJson.error.code).toBe("CONFLICT");

    // 3. POST /api/v1/students -> 201 Created
    sbMock.queueResult(
      "Student",
      { data: null, error: null }, // duplicate check
      {
        data: {
          id: "stu_new",
          userId: "usr_new_stu",
          nis: "2026002",
          fullName: "Siti Aminah",
          gender: "FEMALE",
          entryYear: 2026,
          status: "ACTIVE",
          createdAt: "2026-07-01T00:00:00.000Z",
          updatedAt: "2026-07-01T00:00:00.000Z",
          user: {
            id: "usr_new_stu",
            username: "2026002",
            email: null,
            isActive: true,
          },
          guardians: [],
          enrollments: [],
        },
        error: null,
      },
    );
    sbMock.queueResult("User", { data: null, error: null });
    sbMock.queueResult("ClassRoom", {
      data: { id: "cls_1", academicYearId: "ay_1" },
      error: null,
    });

    sbMock.pgQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('INSERT INTO "User"')) {
        return { rows: [{ id: "usr_new_stu" }] };
      }
      if (sql.includes('INSERT INTO "Student"')) {
        return {
          rows: [
            {
              id: "stu_new",
              nis: "2026002",
              fullName: "Siti Aminah",
              entryYear: 2026,
              status: "ACTIVE",
            },
          ],
        };
      }
      return { rows: [] };
    });

    const createReq = new NextRequest("http://localhost:3000/api/v1/students", {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({
        nis: "2026002",
        fullName: "Siti Aminah",
        gender: "FEMALE",
        entryYear: 2026,
        classRoomId: "cls_1",
        guardians: [
          { relation: "MOTHER", fullName: "Ibu Siti", phone: "08123456789" },
        ],
      }),
    });
    const createRes = await studentsPost(createReq);
    expect(createRes.status).toBe(201);
    const createJson = await createRes.json();
    expect(createJson.data.nis).toBe("2026002");
    expect(
      sbMock.pgQuery.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO "Guardian"'),
      ),
    ).toBe(true);
    expect(
      sbMock.pgQuery.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO "ClassEnrollment"'),
      ),
    ).toBe(true);
    expect(
      sbMock.pgQuery.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO "AuditLog"'),
      ),
    ).toBe(true);

    // 4. PATCH /api/v1/students/stu_new -> 200
    sbMock.queueResult(
      "Student",
      {
        data: {
          id: "stu_new",
          nis: "2026002",
          nisn: null,
          fullName: "Siti Aminah",
          status: "ACTIVE",
          entryYear: 2026,
        },
        error: null,
      },
      {
        data: {
          id: "stu_new",
          userId: "usr_new_stu",
          nis: "2026002",
          fullName: "Siti Aminah Updated",
          gender: "FEMALE",
          entryYear: 2026,
          status: "ACTIVE",
          createdAt: "2026-07-01T00:00:00.000Z",
          updatedAt: "2026-07-02T00:00:00.000Z",
          user: null,
          guardians: [],
          enrollments: [],
        },
        error: null,
      },
    );

    const patchReq = new NextRequest(
      "http://localhost:3000/api/v1/students/stu_new",
      {
        method: "PATCH",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ fullName: "Siti Aminah Updated" }),
      },
    );
    const patchRes = await studentByIdPatch(patchReq, {
      params: Promise.resolve({ id: "stu_new" }),
    });
    expect(patchRes.status).toBe(200);

    // 5. DELETE /api/v1/students/stu_new -> 200 soft-delete
    sbMock.pgQuery.mockClear();
    sbMock.queueResult("Student", {
      data: {
        id: "stu_new",
        userId: "usr_new_stu",
        nis: "2026002",
        fullName: "Siti Aminah Updated",
      },
      error: null,
    });
    const delReq = new NextRequest(
      "http://localhost:3000/api/v1/students/stu_new",
      {
        method: "DELETE",
        headers,
      },
    );
    const delRes = await studentByIdDelete(delReq, {
      params: Promise.resolve({ id: "stu_new" }),
    });
    expect(delRes.status).toBe(200);
    expect(
      sbMock.pgQuery.mock.calls.some(([sql]) =>
        String(sql).includes('UPDATE "Student" SET "deletedAt"'),
      ),
    ).toBe(true);
    expect(
      sbMock.pgQuery.mock.calls.some(([sql]) =>
        String(sql).includes('UPDATE "User" SET "isActive" = false'),
      ),
    ).toBe(true);
  });

  it("GET /api/v1/students/[id] returns 403 when SISWA queries another student and 200 for self", async () => {
    const headers = await createAuthHeaders({
      userId: "usr_siswa_1",
      username: "2026001",
      roleCode: "SISWA",
      studentId: "stu_1",
    });

    // Querying another student -> 403
    const otherReq = new NextRequest(
      "http://localhost:3000/api/v1/students/stu_2",
      { headers },
    );
    const otherRes = await studentByIdGet(otherReq, {
      params: Promise.resolve({ id: "stu_2" }),
    });
    expect(otherRes.status).toBe(403);
    const otherJson = await otherRes.json();
    expect(otherJson.error.code).toBe("FORBIDDEN");

    // Querying self -> 200
    sbMock.queueResult("Student", {
      data: {
        id: "stu_1",
        userId: "usr_siswa_1",
        nis: "2026001",
        fullName: "Siswa Satu",
        gender: "MALE",
        entryYear: 2026,
        status: "ACTIVE",
        createdAt: "2026-07-01T00:00:00.000Z",
        updatedAt: "2026-07-01T00:00:00.000Z",
        user: null,
        guardians: [],
        enrollments: [],
      },
      error: null,
    });
    const selfReq = new NextRequest(
      "http://localhost:3000/api/v1/students/stu_1",
      { headers },
    );
    const selfRes = await studentByIdGet(selfReq, {
      params: Promise.resolve({ id: "stu_1" }),
    });
    expect(selfRes.status).toBe(200);
  });

  it("POST /api/v1/students/import?dryRun=true validates CSV rows and reports errors", async () => {
    const headers = await createAuthHeaders({
      userId: "usr_admin",
      username: "admin",
      roleCode: "ADMIN",
    });

    const csvContent = [
      "nis,fullName,gender,entryYear",
      "2026101,Ahmad Fauzi,MALE,2026",
      "2026102,Bunga Lestari,P,2026",
      "20,Invalid Short NIS,INVALID_GENDER,2026",
    ].join("\n");

    const file = new File([csvContent], "students.csv", { type: "text/csv" });
    const formData = new FormData();
    formData.append("file", file);

    sbMock.queueResult("Student", {
      data: [{ nis: "2026102" }],
      error: null,
    });

    const req = new NextRequest(
      "http://localhost:3000/api/v1/students/import?dryRun=true",
      {
        method: "POST",
        headers,
        body: formData,
      },
    );

    const res = await studentsImportPost(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data.dryRun).toBe(true);
    expect(json.data.totalRows).toBe(3);
    expect(json.data.validCount).toBe(1);
    expect(json.data.errorCount).toBe(2);
    expect(sbMock.withPgTransaction).not.toHaveBeenCalled();
  });

  it("TEACHERS: create provisions User, 409 on duplicate NIP, and assignTeaching creates assignment + Wali Kelas", async () => {
    const headers = await createAuthHeaders({
      userId: "usr_admin",
      username: "admin",
      roleCode: "ADMIN",
    });

    // 1. GET /api/v1/teachers
    sbMock.queueResult("TeacherStaff", {
      data: [
        {
          id: "tch_1",
          userId: "usr_t1",
          nip: "198501012010011001",
          fullName: "Pak Hendra",
          staffType: "TEACHER",
          isActive: true,
          createdAt: "2026-07-01T00:00:00.000Z",
          updatedAt: "2026-07-01T00:00:00.000Z",
          user: null,
          homeroomClasses: [],
          teachingAssignments: [],
        },
      ],
      count: 1,
      error: null,
    });
    const listReq = new NextRequest("http://localhost:3000/api/v1/teachers", {
      headers,
    });
    const listRes = await teachersGet(listReq);
    expect(listRes.status).toBe(200);

    // 2. POST /api/v1/teachers -> 409 on duplicate NIP
    sbMock.queueResult("TeacherStaff", {
      data: { nip: "198501012010011001", nuptk: null },
      error: null,
    });
    const dupReq = new NextRequest("http://localhost:3000/api/v1/teachers", {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({
        nip: "198501012010011001",
        fullName: "Guru Duplikat",
        staffType: "TEACHER",
        username: "guru.dup",
        password: "Password123!",
      }),
    });
    const dupRes = await teachersPost(dupReq);
    expect(dupRes.status).toBe(409);

    // 3. POST /api/v1/teachers -> 201 Created
    sbMock.queueResult(
      "TeacherStaff",
      { data: null, error: null },
      {
        data: {
          id: "tch_2",
          userId: "usr_tch_2",
          nip: "199002022015012002",
          fullName: "Bu Rina",
          staffType: "TEACHER",
          isActive: true,
          createdAt: "2026-07-01T00:00:00.000Z",
          updatedAt: "2026-07-01T00:00:00.000Z",
          user: {
            id: "usr_tch_2",
            username: "rina.guru",
            roleCode: "GURU",
            isActive: true,
          },
          homeroomClasses: [],
          teachingAssignments: [],
        },
        error: null,
      },
    );
    sbMock.queueResult("User", { data: null, error: null });

    sbMock.pgQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('INSERT INTO "User"')) {
        return { rows: [{ id: "usr_tch_2" }] };
      }
      if (sql.includes('INSERT INTO "TeacherStaff"')) {
        return {
          rows: [
            {
              id: "tch_2",
              nip: "199002022015012002",
              fullName: "Bu Rina",
              staffType: "TEACHER",
            },
          ],
        };
      }
      return { rows: [] };
    });

    const createReq = new NextRequest("http://localhost:3000/api/v1/teachers", {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({
        nip: "199002022015012002",
        fullName: "Bu Rina",
        staffType: "TEACHER",
        username: "rina.guru",
        password: "Password123!",
      }),
    });
    const createRes = await teachersPost(createReq);
    expect(createRes.status).toBe(201);
    const createJson = await createRes.json();
    expect(createJson.data.user.roleCode).toBe("GURU");

    // 4. POST /api/v1/teachers/tch_2/assignments
    sbMock.pgQuery.mockClear();
    sbMock.pgQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('INSERT INTO "TeachingAssignment"')) {
        return { rows: [{ id: "ta_1" }] };
      }
      return { rows: [] };
    });

    sbMock.queueResult(
      "TeacherStaff",
      { data: { id: "tch_2", fullName: "Bu Rina" }, error: null },
      {
        data: {
          id: "tch_2",
          userId: "usr_tch_2",
          fullName: "Bu Rina",
          staffType: "TEACHER",
          isActive: true,
          createdAt: "2026-07-01T00:00:00.000Z",
          updatedAt: "2026-07-01T00:00:00.000Z",
          user: null,
          homeroomClasses: [{ id: "cls_1", name: "XI RPL 1", gradeLevel: 11 }],
          teachingAssignments: [{ id: "ta_1" }],
        },
        error: null,
      },
    );
    sbMock.queueResult(
      "TeachingAssignment",
      { data: null, error: null }, // duplicate check
      {
        data: {
          id: "ta_1",
          subjectId: "sub_1",
          classRoomId: "cls_1",
          semesterId: "sem_1",
        },
        error: null,
      },
    );
    sbMock.queueResult("ClassRoom", { data: { id: "cls_1" }, error: null });

    const assignReq = new NextRequest(
      "http://localhost:3000/api/v1/teachers/tch_2/assignments",
      {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({
          subjectId: "sub_1",
          classRoomId: "cls_1",
          semesterId: "sem_1",
          homeroomClassRoomId: "cls_1",
        }),
      },
    );
    const assignRes = await teacherAssignmentsPost(assignReq, {
      params: Promise.resolve({ id: "tch_2" }),
    });
    expect(assignRes.status).toBe(201);
    expect(
      sbMock.pgQuery.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO "TeachingAssignment"'),
      ),
    ).toBe(true);
    expect(
      sbMock.pgQuery.mock.calls.some(([sql]) =>
        String(sql).includes('UPDATE "ClassRoom" SET "homeroomTeacherId"'),
      ),
    ).toBe(true);
  });
});
