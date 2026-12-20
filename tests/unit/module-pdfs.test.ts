import { beforeEach, describe, expect, it, vi } from "vitest";

const sbMock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("../helpers/supabase-mock");
  return createSupabaseMock();
});

vi.mock("@/lib/db", () => ({
  supabaseAdmin: sbMock.supabaseAdmin,
  withPgTransaction: sbMock.withPgTransaction,
}));

import {
  generateAttendancePdf,
  generateBukuIndukPdf,
  generateCbtExamPdf,
  generateClassRosterPdf,
  generateEjournalPdf,
  generateStudentDirectoryPdf,
  generateStudentProfilePdf,
  generateTeachersPdf,
} from "@/lib/pdf/module-pdfs";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";

const adminAuth: AuthenticatedContext = {
  userId: "admin-1",
  username: "admin",
  roleCode: "ADMIN",
  sessionId: "sess-admin",
  studentId: null,
  teacherId: null,
};

const guruAuth: AuthenticatedContext = {
  userId: "guru-1",
  username: "guru1",
  roleCode: "GURU",
  sessionId: "sess-guru",
  studentId: null,
  teacherId: "teacher-1",
};

const siswaAuth: AuthenticatedContext = {
  userId: "siswa-1",
  username: "2026001",
  roleCode: "SISWA",
  sessionId: "sess-siswa",
  studentId: "stu-1",
  teacherId: null,
};

function assertValidPdfBuffer(buffer: Buffer) {
  expect(buffer).toBeInstanceOf(Buffer);
  expect(buffer.subarray(0, 5).toString("utf8")).toBe("%PDF-");
  expect(buffer.length).toBeGreaterThan(800);
}

describe("Akademik, Kesiswaan & Buku Induk PDF generators", () => {
  beforeEach(() => {
    sbMock.reset();
    sbMock.queueResult("SchoolSetting", {
      data: {
        schoolName: "SMK Nusantara Jakarta",
        npsn: "20103784",
        address: "Jl. Raya Kemang No. 88 Jakarta Selatan",
        phone: "021-8088",
        headmasterName: "Kepala Sekolah, M.Pd.",
        headmasterNip: "197001012000011001",
      },
      error: null,
    });
  });

  it("generates Student Profile & Directory PDFs with valid PDF magic bytes", async () => {
    sbMock.queueResult("Student", {
      data: {
        id: "stu-1",
        userId: "u-1",
        nis: "2026001",
        nisn: "0101234501",
        fullName: "Iqbal Maulana",
        gender: "MALE",
        birthPlace: "Jakarta",
        birthDate: "2010-03-14",
        address: "Jl. Mawar No. 1",
        phone: "0812345",
        photoUrl: null,
        entryYear: 2026,
        status: "ACTIVE",
        createdAt: "2026-07-10T00:00:00Z",
        updatedAt: "2026-07-10T00:00:00Z",
        user: { username: "2026001", isActive: true, lastLoginAt: null },
        guardians: [{ relation: "AYAH", fullName: "Hendra", phone: "08111", occupation: "Swasta" }],
        enrollments: [
          {
            id: "enr-1",
            classRoomId: "cls-1",
            academicYearId: "ay-1",
            isActive: true,
            classRoom: { id: "cls-1", name: "X RPL 1", gradeLevel: 10, major: { id: "m-1", code: "RPL", name: "RPL" } },
            academicYear: { id: "ay-1", name: "2026/2027" },
          },
        ],
      },
      error: null,
    });
    sbMock.queueResult("PointRecord", { data: [{ type: "ACHIEVEMENT", pointsSnapshot: 15, status: "APPROVED" }], error: null });
    sbMock.queueResult("AttendanceRecord", { data: [{ status: "HADIR" }], error: null });

    const profilePdf = await generateStudentProfilePdf(adminAuth, "stu-1");
    expect(profilePdf.filename).toBe("profil-siswa-2026001.pdf");
    assertValidPdfBuffer(profilePdf.buffer);

    sbMock.reset();
    sbMock.queueResult("Student", {
      data: [
        {
          id: "stu-1",
          userId: "u-1",
          nis: "2026001",
          nisn: "0101234501",
          fullName: "Iqbal Maulana",
          gender: "MALE",
          birthPlace: null,
          birthDate: null,
          address: null,
          phone: null,
          photoUrl: null,
          entryYear: 2026,
          status: "ACTIVE",
          createdAt: "2026-07-10T00:00:00Z",
          updatedAt: "2026-07-10T00:00:00Z",
          user: { username: "2026001", isActive: true, lastLoginAt: null },
          guardians: [],
          enrollments: [],
        },
      ],
      count: 1,
      error: null,
    });
    sbMock.queueResult("SchoolSetting", { data: { schoolName: "SMK Nusantara Jakarta" }, error: null });
    const dirPdf = await generateStudentDirectoryPdf(adminAuth, { page: 1, limit: 20, sortBy: "createdAt", sortOrder: "desc" });
    expect(dirPdf.filename).toMatch(/^rekap-data-siswa-.*\.pdf$/);
    assertValidPdfBuffer(dirPdf.buffer);
  });

  it("generates Teachers, Class Roster, Attendance, CBT, E-Journal & Buku Induk PDFs and enforces RBAC", async () => {
    // 1. Class Roster RBAC check: GURU blocked from unauthorized class
    sbMock.queueResult("ClassRoom", { data: [], error: null });
    sbMock.queueResult("TeachingAssignment", { data: [], error: null });
    await expect(generateClassRosterPdf(guruAuth, "cls-other")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    // 2. Class Roster Admin PDF
    sbMock.reset();
    sbMock.queueResult("ClassRoom", {
      data: {
        id: "cls-1",
        name: "XI RPL 1",
        gradeLevel: 11,
        majorId: "m-1",
        academicYearId: "ay-1",
        homeroomTeacherId: "t-1",
        createdAt: "2026-07-01T00:00:00Z",
        updatedAt: "2026-07-01T00:00:00Z",
        major: { id: "m-1", code: "RPL", name: "Rekayasa Perangkat Lunak" },
        academicYear: { id: "ay-1", name: "2026/2027", isActive: true },
        homeroomTeacher: { id: "t-1", nip: "1985", fullName: "Budi Santoso, S.Kom." },
        enrollments: [
          {
            id: "e-1",
            isActive: true,
            student: { id: "s-1", nis: "2026001", nisn: "0101", fullName: "Iqbal Maulana", gender: "MALE", status: "ACTIVE" },
          },
        ],
      },
      error: null,
    });
    sbMock.queueResult("SchoolSetting", { data: { schoolName: "SMK Nusantara Jakarta" }, error: null });
    const classPdf = await generateClassRosterPdf(adminAuth, "cls-1");
    expect(classPdf.filename).toBe("daftar-kelas-xi-rpl-1.pdf");
    assertValidPdfBuffer(classPdf.buffer);

    // 3. Teachers PDF
    sbMock.reset();
    sbMock.queueResult("TeacherStaff", {
      data: [
        {
          id: "t-1",
          userId: "u-t1",
          nip: "198501",
          nuptk: null,
          fullName: "Budi Santoso, S.Kom.",
          staffType: "TEACHER",
          phone: null,
          email: null,
          isActive: true,
          createdAt: "2026-07-01T00:00:00Z",
          updatedAt: "2026-07-01T00:00:00Z",
          user: { username: "198501", isActive: true, lastLoginAt: null },
          homeroomClasses: [{ id: "cls-1", name: "XI RPL 1", gradeLevel: 11 }],
          teachingAssignments: [{ id: "ta-1", subject: { id: "sub-1", code: "PBO", name: "PBO" }, classRoom: { id: "cls-1", name: "XI RPL 1" } }],
        },
      ],
      count: 1,
      error: null,
    });
    sbMock.queueResult("SchoolSetting", { data: { schoolName: "SMK Nusantara Jakarta" }, error: null });
    const teachersPdf = await generateTeachersPdf(adminAuth, { page: 1, limit: 20, sortBy: "createdAt", sortOrder: "desc" });
    assertValidPdfBuffer(teachersPdf.buffer);

    // 4. Attendance PDF
    sbMock.reset();
    sbMock.queueResult("AttendanceSession", {
      data: [
        {
          id: "sess-1",
          scope: "DAILY",
          date: "2026-12-10",
          classRoom: { id: "cls-1", name: "XI RPL 1", gradeLevel: 11 },
          records: [
            { id: "r-1", studentId: "s-1", status: "HADIR", notes: null, student: { id: "s-1", nis: "2026001", fullName: "Iqbal" } },
            { id: "r-2", studentId: "s-2", status: "SAKIT", notes: "Demam", student: { id: "s-2", nis: "2026002", fullName: "Aulia" } },
          ],
        },
      ],
      count: 1,
      error: null,
    });
    sbMock.queueResult("SchoolSetting", { data: { schoolName: "SMK Nusantara Jakarta" }, error: null });
    const attPdf = await generateAttendancePdf(adminAuth, { page: 1, limit: 20 });
    assertValidPdfBuffer(attPdf.buffer);

    // 5. CBT Results PDF blocked for SISWA & works for ADMIN
    await expect(generateCbtExamPdf(siswaAuth, "exam-1")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    sbMock.reset();
    sbMock.queueResult("Exam", {
      data: {
        id: "exam-1",
        title: "UTS PBO",
        status: "PUBLISHED",
        durationMinutes: 60,
        startAt: "2026-12-01T08:00:00Z",
        endAt: "2026-12-01T09:00:00Z",
        subject: { id: "sub-1", code: "PBO", name: "PBO" },
        semester: { id: "sem-1", number: 1, name: "Ganjil" },
        examQuestions: [{ orderIndex: 1, pointsOverride: null, question: { id: "q-1", type: "MULTIPLE_CHOICE", prompt: "Q1", points: 100 } }],
        attempts: [
          {
            id: "att-1",
            status: "GRADED",
            startedAt: "2026-12-01T08:00:00Z",
            expiresAt: "2026-12-01T09:00:00Z",
            submittedAt: "2026-12-01T08:40:00Z",
            totalScore: 90,
            tabSwitchCount: 0,
            fullscreenExitCount: 0,
            student: { id: "s-1", nis: "2026001", fullName: "Iqbal" },
            answers: [],
          },
        ],
      },
      error: null,
    });
    sbMock.queueResult("SchoolSetting", { data: { schoolName: "SMK Nusantara Jakarta" }, error: null });
    const cbtPdf = await generateCbtExamPdf(adminAuth, "exam-1");
    assertValidPdfBuffer(cbtPdf.buffer);

    // 6. E-Journal PDF
    sbMock.reset();
    sbMock.queueResult("TeachingJournal", {
      data: [
        {
          id: "j-1",
          date: "2026-12-10",
          topic: "OOP Inheritance",
          learningMethod: "Praktikum",
          absentCount: 1,
          status: "VERIFIED",
          teachingAssignment: {
            teacher: { fullName: "Budi Santoso, S.Kom." },
            subject: { name: "PBO" },
            classRoom: { name: "XI RPL 1" },
          },
        },
      ],
      count: 1,
      error: null,
    });
    sbMock.queueResult("SchoolSetting", { data: { schoolName: "SMK Nusantara Jakarta" }, error: null });
    const ejPdf = await generateEjournalPdf(adminAuth, { page: 1, limit: 20 });
    assertValidPdfBuffer(ejPdf.buffer);

    // 7. Buku Induk PDF RBAC + PDF generation
    await expect(generateBukuIndukPdf(siswaAuth, "stu-other")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    sbMock.reset();
    sbMock.queueResult("StudentArchiveRecord", {
      data: {
        id: "arch-1",
        studentId: "stu-1",
        nis: "2026001",
        nisn: "0101234501",
        fullName: "Iqbal Maulana",
        graduationYear: null,
        certificateNumber: null,
        archivedAt: "2026-12-10T00:00:00Z",
        bioSnapshot: { gender: "MALE", entryYear: 2026 },
        academicHistory: { enrollments: [], reportCards: [] },
        epoinFinalSummary: { totalAchievementPoints: 15, totalViolationPoints: 0, netPoints: 15 },
      },
      error: null,
    });
    sbMock.queueResult("SchoolSetting", { data: { schoolName: "SMK Nusantara Jakarta" }, error: null });
    const biPdf = await generateBukuIndukPdf(siswaAuth, "stu-1");
    expect(biPdf.filename).toBe("buku-induk-2026001.pdf");
    assertValidPdfBuffer(biPdf.buffer);
  });
});
