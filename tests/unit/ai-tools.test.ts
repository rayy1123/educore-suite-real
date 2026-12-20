import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock } from "../helpers/supabase-mock";

const db = vi.hoisted(() => ({
  value: null as ReturnType<typeof createSupabaseMock> | null,
}));

vi.mock("@/lib/db", () => ({
  get supabaseAdmin() {
    return db.value!.supabaseAdmin;
  },
}));

import { AppError } from "@/lib/api-response";
import {
  AI_PHASE2_TOOL_NAMES,
  AI_TOOL_DECLARATIONS,
  AI_TOOL_SCHEMAS,
  assertValidDateRange,
  parseAiToolInput,
} from "@/lib/validators/ai-tools";
import {
  ANOMALY_VERIFICATION_NOTE,
  calculateAttendanceStats,
  detectAttendanceAnomalies,
} from "@/modules/ai/analytics";
import {
  AI_TOOL_REGISTRY,
  compareClassAttendanceTool,
  draftNotificationTool,
  executeAiTool,
  generateAttendanceReportTool,
  generateClassComparisonReportTool,
  generateSchoolSummaryTool,
  getAttendanceDataTool,
  getAttendanceSummaryTool,
  getClassInformationTool,
  getClassScheduleTool,
  getStudentInformationTool,
  getTeacherInformationTool,
  identifyAttendanceAnomaliesTool,
} from "@/modules/ai/tools";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";

const adminAuth: AuthenticatedContext = {
  userId: "user-admin-1",
  username: "admin",
  roleCode: "ADMIN",
  sessionId: "sess-admin-1",
  studentId: null,
  teacherId: null,
};

const guruAuth: AuthenticatedContext = {
  userId: "user-guru-1",
  username: "guru1",
  roleCode: "GURU",
  sessionId: "sess-guru-1",
  studentId: null,
  teacherId: "teacher-1",
};

const siswaAuth: AuthenticatedContext = {
  userId: "user-siswa-1",
  username: "siswa1",
  roleCode: "SISWA",
  sessionId: "sess-siswa-1",
  studentId: "student-1",
  teacherId: null,
};

describe("EduCore AI Phase 2 — Analytics, Validators, Tools & RBAC", () => {
  beforeEach(() => {
    db.value = createSupabaseMock();
  });

  describe("calculateAttendanceStats (pure deterministic analytics)", () => {
    it("handles zero records safely without NaN", () => {
      const stats = calculateAttendanceStats([]);
      expect(stats).toEqual({
        total_records: 0,
        present_count: 0,
        absent_count: 0,
        late_count: 0,
        excused_count: 0,
        sick_count: 0,
        attendance_percentage: 0,
        formula: expect.stringContaining("attendance_percentage"),
      });
    });

    it("computes counts, rounds percentage to 1 decimal place, and preserves late_count", () => {
      const stats = calculateAttendanceStats(
        [
          { status: "HADIR" },
          { status: "HADIR" },
          { status: "ALPHA" },
          { status: "HADIR" },
          { status: "IZIN" },
          { status: "SAKIT" },
        ],
        2,
      );

      // 3 present out of 6 = 50.0%
      expect(stats.total_records).toBe(6);
      expect(stats.present_count).toBe(3);
      expect(stats.absent_count).toBe(1);
      expect(stats.excused_count).toBe(1);
      expect(stats.sick_count).toBe(1);
      expect(stats.late_count).toBe(2);
      expect(stats.attendance_percentage).toBe(50);

      // Rounding check: 2/3 = 66.7%
      const partial = calculateAttendanceStats(
        [{ status: "HADIR" }, { status: "HADIR" }, { status: "SAKIT" }],
        -5,
      );
      expect(partial.attendance_percentage).toBe(66.7);
      expect(partial.late_count).toBe(0);
    });
  });

  describe("detectAttendanceAnomalies (pure deterministic anomaly detector)", () => {
    it("returns no anomalies when weekdays Mon-Fri have complete unique DAILY sessions", () => {
      // 2026-12-07 (Mon) .. 2026-12-08 (Tue)
      const anomalies = detectAttendanceAnomalies({
        classes: [{ id: "cls-1", name: "X RPL 1" }],
        enrollmentsByClass: { "cls-1": 2 },
        sessions: [
          { id: "s-mon", classRoomId: "cls-1", scope: "DAILY", date: "2026-12-07" },
          { id: "s-tue", classRoomId: "cls-1", scope: "DAILY", date: "2026-12-08" },
        ],
        records: [
          { sessionId: "s-mon", studentId: "stu-1", status: "HADIR" },
          { sessionId: "s-mon", studentId: "stu-2", status: "HADIR" },
          { sessionId: "s-tue", studentId: "stu-1", status: "HADIR" },
          { sessionId: "s-tue", studentId: "stu-2", status: "SAKIT" },
        ],
        startDate: "2026-12-07",
        endDate: "2026-12-08",
      });

      expect(anomalies).toEqual([]);
    });

    it("detects missing weekday DAILY session while ignoring weekends Sat-Sun", () => {
      // 2026-12-05 (Sat), 2026-12-06 (Sun), 2026-12-07 (Mon), 2026-12-08 (Tue)
      const anomalies = detectAttendanceAnomalies({
        classes: [{ id: "cls-1", name: "X RPL 1" }],
        enrollmentsByClass: { "cls-1": 1 },
        sessions: [
          { id: "s-mon", classRoomId: "cls-1", scope: "DAILY", date: "2026-12-07" },
        ],
        records: [{ sessionId: "s-mon", studentId: "stu-1", status: "HADIR" }],
        startDate: "2026-12-05",
        endDate: "2026-12-08",
      });

      expect(anomalies).toHaveLength(1);
      expect(anomalies[0]).toMatchObject({
        type: "MISSING_DAILY_SESSION",
        severity: "MEDIUM",
        classRoomId: "cls-1",
        className: "X RPL 1",
        date: "2026-12-08",
        verificationNote: ANOMALY_VERIFICATION_NOTE,
      });
    });

    it("detects incomplete attendance sessions where recordedCount < enrolledCount", () => {
      const anomalies = detectAttendanceAnomalies({
        classes: [{ id: "cls-1", name: "XI TKJ 1" }],
        enrollmentsByClass: { "cls-1": 3 },
        sessions: [
          { id: "s-mon", classRoomId: "cls-1", scope: "DAILY", date: "2026-12-07" },
        ],
        records: [
          { sessionId: "s-mon", studentId: "stu-1", status: "HADIR" },
          { sessionId: "s-mon", studentId: "stu-2", status: "HADIR" },
        ],
        startDate: "2026-12-07",
        endDate: "2026-12-07",
      });

      expect(anomalies).toHaveLength(1);
      expect(anomalies[0]).toMatchObject({
        type: "INCOMPLETE_SESSION",
        severity: "MEDIUM",
        classRoomId: "cls-1",
        className: "XI TKJ 1",
        date: "2026-12-07",
        verificationNote: ANOMALY_VERIFICATION_NOTE,
      });
      expect(anomalies[0]?.detail).toContain("2 dari 3");
    });

    it("detects duplicate DAILY sessions for the same classRoomId + date", () => {
      const anomalies = detectAttendanceAnomalies({
        classes: [{ id: "cls-1", name: "X RPL 2" }],
        enrollmentsByClass: { "cls-1": 1 },
        sessions: [
          { id: "s-1", classRoomId: "cls-1", scope: "DAILY", date: "2026-12-07" },
          { id: "s-2", classRoomId: "cls-1", scope: "DAILY", date: "2026-12-07" },
        ],
        records: [
          { sessionId: "s-1", studentId: "stu-1", status: "HADIR" },
          { sessionId: "s-2", studentId: "stu-1", status: "HADIR" },
        ],
        startDate: "2026-12-07",
        endDate: "2026-12-07",
      });

      expect(anomalies).toHaveLength(1);
      expect(anomalies[0]).toMatchObject({
        type: "DUPLICATE_DAILY_SESSION",
        severity: "HIGH",
        classRoomId: "cls-1",
        className: "X RPL 2",
        date: "2026-12-07",
        verificationNote: ANOMALY_VERIFICATION_NOTE,
      });
    });

    it("detects conflicting same-day records for the same student (HADIR vs ALPHA)", () => {
      const anomalies = detectAttendanceAnomalies({
        classes: [{ id: "cls-1", name: "XII RPL 1" }],
        enrollmentsByClass: { "cls-1": 1 },
        sessions: [
          { id: "s-daily", classRoomId: "cls-1", scope: "DAILY", date: "2026-12-07" },
          { id: "s-subj", classRoomId: "cls-1", scope: "SUBJECT", date: "2026-12-07" },
        ],
        records: [
          {
            sessionId: "s-daily",
            studentId: "stu-1",
            studentName: "Budi Santoso",
            status: "HADIR",
          },
          {
            sessionId: "s-subj",
            studentId: "stu-1",
            studentName: "Budi Santoso",
            status: "ALPHA",
          },
        ],
        startDate: "2026-12-07",
        endDate: "2026-12-07",
      });

      expect(anomalies).toHaveLength(1);
      expect(anomalies[0]).toMatchObject({
        type: "CONFLICTING_SAME_DAY_RECORD",
        severity: "HIGH",
        classRoomId: "cls-1",
        className: "XII RPL 1",
        date: "2026-12-07",
        verificationNote: ANOMALY_VERIFICATION_NOTE,
      });
      expect(anomalies[0]?.detail).toContain("Budi Santoso");
      expect(anomalies[0]?.detail).toContain("ALPHA vs HADIR");
    });
  });

  describe("Zod schemas, date-range validation, and registry completeness", () => {
    it("exports declarations and registry entries for all 12 Phase 2 tools", () => {
      expect(AI_PHASE2_TOOL_NAMES).toHaveLength(12);
      expect(AI_TOOL_DECLARATIONS).toHaveLength(12);
      expect(Object.keys(AI_TOOL_REGISTRY)).toHaveLength(12);
      for (const name of AI_PHASE2_TOOL_NAMES) {
        expect(AI_TOOL_REGISTRY[name]).toBeDefined();
        expect(AI_TOOL_REGISTRY[name].declaration.name).toBe(name);
        expect(AI_TOOL_REGISTRY[name].readOnly).toBe(name !== "draft_notification");
      }
    });

    it("rejects inverted date ranges (start_date > end_date) with VALIDATION_ERROR", () => {
      expect(() => assertValidDateRange("2026-12-10", "2026-12-05")).toThrowError(
        AppError,
      );

      try {
        parseAiToolInput(AI_TOOL_SCHEMAS.get_attendance_summary, {
          start_date: "2026-12-15",
          end_date: "2026-12-01",
        });
        expect.unreachable("Should have thrown VALIDATION_ERROR");
      } catch (err) {
        expect(err).toBeInstanceOf(AppError);
        expect((err as AppError).code).toBe("VALIDATION_ERROR");
        expect((err as AppError).status).toBe(400);
      }

      expect(() =>
        parseAiToolInput(AI_TOOL_SCHEMAS.compare_class_attendance, {
          start_date: "2026-02-30",
          end_date: "2026-03-01",
        }),
      ).toThrowError(AppError);

      expect(() =>
        parseAiToolInput(AI_TOOL_SCHEMAS.generate_school_summary, {
          start_date: "2026-12-12",
          end_date: "2026-12-10",
        }),
      ).toThrowError(AppError);
    });

    it("rejects unknown extra fields and empty draft_notification targets", () => {
      expect(() =>
        parseAiToolInput(AI_TOOL_SCHEMAS.get_student_information, {
          search: "Naufal",
          unexpected_field: true,
        }),
      ).toThrowError(AppError);

      expect(() =>
        parseAiToolInput(AI_TOOL_SCHEMAS.draft_notification, {
          title: "Notifikasi",
          message: "Isi pesan",
          reason: "Follow up absensi",
        }),
      ).toThrowError(AppError);
    });
  });

  describe("RBAC enforcement (SISWA 403 & GURU horizontal class scoping)", () => {
    it("rejects SISWA with 403 FORBIDDEN on all 12 tools without hitting the DB", async () => {
      const sampleInputs: Record<string, unknown> = {
        get_attendance_data: { start_date: "2026-12-01", end_date: "2026-12-07" },
        get_attendance_summary: { start_date: "2026-12-01", end_date: "2026-12-07" },
        compare_class_attendance: { start_date: "2026-12-01", end_date: "2026-12-07" },
        identify_attendance_anomalies: { start_date: "2026-12-01", end_date: "2026-12-07" },
        get_student_information: {},
        get_class_information: {},
        get_class_schedule: {},
        get_teacher_information: {},
        generate_attendance_report: { start_date: "2026-12-01", end_date: "2026-12-07" },
        generate_class_comparison_report: { start_date: "2026-12-01", end_date: "2026-12-07" },
        generate_school_summary: {},
        draft_notification: {
          title: "Test",
          message: "Test message",
          target_role: "GURU",
          reason: "Testing",
        },
      };

      for (const toolName of AI_PHASE2_TOOL_NAMES) {
        await expect(
          executeAiTool(toolName, siswaAuth, sampleInputs[toolName]),
        ).rejects.toMatchObject({
          code: "FORBIDDEN",
          status: 403,
        });
      }

      expect(db.value!.calls).toHaveLength(0);
    });

    it("enforces GURU horizontal class scoping (403 on unauthorized class_id across tools)", async () => {
      // Queue getTeacherClassIds results: homeroom = class-a, teachingAssignment = class-b
      const queueTeacherClasses = () => {
        db.value!.queueResult("ClassRoom", {
          data: [{ id: "class-a" }],
          error: null,
        });
        db.value!.queueResult("TeachingAssignment", {
          data: [{ classRoomId: "class-b" }],
          error: null,
        });
      };

      queueTeacherClasses();
      await expect(
        getAttendanceDataTool(guruAuth, {
          start_date: "2026-12-01",
          end_date: "2026-12-07",
          class_id: "class-unauthorized",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

      queueTeacherClasses();
      await expect(
        getAttendanceSummaryTool(guruAuth, {
          start_date: "2026-12-01",
          end_date: "2026-12-07",
          class_id: "class-unauthorized",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

      queueTeacherClasses();
      await expect(
        identifyAttendanceAnomaliesTool(guruAuth, {
          start_date: "2026-12-01",
          end_date: "2026-12-07",
          class_id: "class-unauthorized",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

      queueTeacherClasses();
      await expect(
        getStudentInformationTool(guruAuth, {
          class_id: "class-unauthorized",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

      queueTeacherClasses();
      await expect(
        getClassScheduleTool(guruAuth, {
          class_id: "class-unauthorized",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

      queueTeacherClasses();
      await expect(
        getClassInformationTool(guruAuth, {
          class_id: "class-unauthorized",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

      queueTeacherClasses();
      await expect(
        generateAttendanceReportTool(guruAuth, {
          start_date: "2026-12-01",
          end_date: "2026-12-07",
          class_id: "class-unauthorized",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

      queueTeacherClasses();
      await expect(
        draftNotificationTool(guruAuth, {
          title: "Info",
          message: "Pesan",
          target_class_ids: ["class-a", "class-unauthorized"],
          reason: "Test",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
    });
  });

  describe("PII minimization, reporting tools, and draft_notification safety", () => {
    it("minimizes PII in get_student_information and get_teacher_information outputs", async () => {
      db.value!.queueResult("Student", {
        data: [
          {
            id: "stu-1",
            nis: "2026001",
            nisn: "0012345678",
            fullName: "Naufal Hidayat",
            gender: "MALE",
            entryYear: 2026,
            status: "ACTIVE",
            phone: "081234567890",
            address: "Jl. Rahasia No. 1",
            guardians: [{ email: "wali@example.com", phone: "08111" }],
            enrollments: [
              {
                id: "enr-1",
                classRoomId: "cls-1",
                isActive: true,
                classRoom: {
                  id: "cls-1",
                  name: "X RPL 1",
                  gradeLevel: 10,
                  major: { code: "RPL", name: "Rekayasa Perangkat Lunak" },
                },
              },
            ],
          },
        ],
        error: null,
      });

      const stuResult = await getStudentInformationTool(adminAuth, {
        search: "Naufal",
      });

      expect(stuResult.total_returned).toBe(1);
      const studentOut = stuResult.students[0] as Record<string, unknown>;
      expect(studentOut.fullName).toBe("Naufal Hidayat");
      expect(studentOut.phone).toBeUndefined();
      expect(studentOut.address).toBeUndefined();
      expect(studentOut.guardians).toBeUndefined();
      expect(studentOut.email).toBeUndefined();

      db.value!.queueResult("TeacherStaff", {
        data: [
          {
            id: "t-1",
            userId: "u-t-1",
            nip: "19800101",
            nuptk: null,
            fullName: "Ibu Sari",
            staffType: "TEACHER",
            isActive: true,
            phone: "08999999",
            email: "sari@school.id",
            homeroomClasses: [{ id: "cls-1", name: "X RPL 1", gradeLevel: 10 }],
            teachingAssignments: [],
          },
        ],
        error: null,
      });

      const teaResult = await getTeacherInformationTool(adminAuth, {});
      expect(teaResult.total_returned).toBe(1);
      const teacherOut = teaResult.teachers[0] as Record<string, unknown>;
      expect(teacherOut.fullName).toBe("Ibu Sari");
      expect(teacherOut.phone).toBeUndefined();
      expect(teacherOut.email).toBeUndefined();
    });

    it("computes PEL-01 late_count in get_attendance_summary and structures all 3 reports", async () => {
      db.value!.queueResult("AttendanceRecord", {
        data: [
          {
            id: "r1",
            studentId: "stu-1",
            status: "HADIR",
            notes: null,
            session: { id: "s1", scope: "DAILY", date: "2026-12-07", classRoomId: "cls-1" },
          },
          {
            id: "r2",
            studentId: "stu-2",
            status: "ALPHA",
            notes: null,
            session: { id: "s1", scope: "DAILY", date: "2026-12-07", classRoomId: "cls-1" },
          },
        ],
        error: null,
      });
      db.value!.queueResult("PointRecord", {
        data: [{ id: "pr-1", studentId: "stu-1" }],
        error: null,
      });

      const summary = await getAttendanceSummaryTool(adminAuth, {
        start_date: "2026-12-07",
        end_date: "2026-12-07",
      });

      expect(summary.total_records).toBe(2);
      expect(summary.present_count).toBe(1);
      expect(summary.absent_count).toBe(1);
      expect(summary.late_count).toBe(1);
      expect(summary.attendance_percentage).toBe(50);

      // Reporting tools structure check
      db.value!.reset();
      db.value!.queueResult("ClassRoom", {
        data: [
          {
            id: "cls-1",
            name: "X RPL 1",
            gradeLevel: 10,
            major: { id: "m-1", code: "RPL", name: "RPL" },
            academicYear: { id: "ay-1", name: "2026/2027", isActive: true },
            homeroomTeacher: { id: "t-1", nip: "1980", fullName: "Pak Budi" },
            enrollments: [{ id: "e-1", studentId: "stu-1", isActive: true }],
          },
        ],
        error: null,
      });
      db.value!.queueResult("AttendanceSession", {
        data: [{ id: "s1", classRoomId: "cls-1", scope: "DAILY", date: "2026-12-07" }],
        error: null,
      });
      db.value!.queueResult("AttendanceRecord", {
        data: [
          {
            id: "r1",
            sessionId: "s1",
            studentId: "stu-1",
            status: "HADIR",
            notes: null,
            student: { id: "stu-1", nis: "2026001", fullName: "Naufal" },
            session: { id: "s1", scope: "DAILY", date: "2026-12-07", classRoomId: "cls-1" },
          },
        ],
        error: null,
      });

      const attReport = await generateAttendanceReportTool(adminAuth, {
        start_date: "2026-12-07",
        end_date: "2026-12-07",
      });
      expect(attReport).toMatchObject({
        report_type: "ATTENDANCE_REPORT",
        reporting_period: { start_date: "2026-12-07", end_date: "2026-12-07" },
        data_source: expect.any(Array),
        generated_at: expect.any(String),
        statistical_summary: expect.any(Object),
        relevant_observations: expect.any(Array),
        data_limitations: expect.any(Array),
        details: expect.any(Object),
      });

      const cmpReport = await generateClassComparisonReportTool(adminAuth, {
        start_date: "2026-12-07",
        end_date: "2026-12-07",
      });
      expect(cmpReport).toMatchObject({
        report_type: "CLASS_COMPARISON_REPORT",
        reporting_period: { start_date: "2026-12-07", end_date: "2026-12-07" },
        data_source: expect.any(Array),
        generated_at: expect.any(String),
        statistical_summary: expect.any(Object),
        relevant_observations: expect.any(Array),
        data_limitations: expect.any(Array),
        details: expect.any(Object),
      });

      const schoolSummary = await generateSchoolSummaryTool(adminAuth, {
        start_date: "2026-12-07",
        end_date: "2026-12-07",
      });
      expect(schoolSummary).toMatchObject({
        report_type: "SCHOOL_SUMMARY",
        reporting_period: { start_date: "2026-12-07", end_date: "2026-12-07" },
        data_source: expect.any(Array),
        generated_at: expect.any(String),
        statistical_summary: expect.any(Object),
        relevant_observations: expect.any(Array),
        data_limitations: expect.any(Array),
        details: expect.any(Object),
      });

      // Also verify get_class_information works cleanly with grade_level, major_code, and class_id
      db.value!.queueResult("ClassRoom", {
        data: [
          {
            id: "cls-1",
            name: "X RPL 1",
            gradeLevel: 10,
            major: { id: "m-1", code: "RPL", name: "RPL" },
            academicYear: { id: "ay-1", name: "2026/2027", isActive: true },
            homeroomTeacher: { id: "t-1", nip: "1980", fullName: "Pak Budi" },
            enrollments: [{ id: "e-1", isActive: true }],
          },
        ],
        error: null,
      });
      const classInfo = await getClassInformationTool(adminAuth, {
        grade_level: 10,
        major_code: "rpl",
      });
      expect(classInfo.total_classes).toBe(1);
      expect(classInfo.classes[0]?.studentCount).toBe(1);

      db.value!.queueResult("ClassRoom", {
        data: [
          {
            id: "cls-1",
            name: "X RPL 1",
            gradeLevel: 10,
            major: { id: "m-1", code: "RPL", name: "RPL" },
            academicYear: { id: "ay-1", name: "2026/2027", isActive: true },
            homeroomTeacher: { id: "t-1", nip: "1980", fullName: "Pak Budi" },
            enrollments: [{ id: "e-1", isActive: true }],
          },
          {
            id: "cls-2",
            name: "XI RPL 1",
            gradeLevel: 11,
            major: { id: "m-1", code: "RPL", name: "RPL" },
            academicYear: { id: "ay-1", name: "2026/2027", isActive: true },
            homeroomTeacher: { id: "t-2", nip: "1981", fullName: "Bu Sari" },
            enrollments: [{ id: "e-2", isActive: true }],
          },
        ],
        error: null,
      });
      const scopedClassInfo = await getClassInformationTool(adminAuth, {
        class_id: "cls-2",
      });
      expect(scopedClassInfo.total_classes).toBe(1);
      expect(scopedClassInfo.classes[0]?.name).toBe("XI RPL 1");
      expect(scopedClassInfo.filters.class_id).toBe("cls-2");
    });

    it("draft_notification returns DRAFT_ONLY without ever inserting into Notification", async () => {
      db.value!.queueResult("ClassRoom", {
        data: [
          {
            id: "cls-1",
            name: "X RPL 1",
            homeroomTeacherId: "teacher-1",
            homeroomTeacher: {
              id: "teacher-1",
              userId: "user-guru-1",
              fullName: "Ibu Ani",
            },
          },
        ],
        error: null,
      });
      db.value!.queueResult("User", {
        data: [{ id: "user-wakasek-1", username: "wakasek", roleCode: "WAKIL_KEPALA_SEKOLAH" }],
        error: null,
      });

      const draft = await draftNotificationTool(adminAuth, {
        title: "Tindak Lanjut Absensi Mingguan",
        message: "Mohon verifikasi 2 sesi absensi yang belum lengkap pada kelas X RPL 1.",
        target_class_ids: ["cls-1"],
        target_role: "WAKIL_KEPALA_SEKOLAH",
        reason: "Anomali absensi mingguan perlu verifikasi wali kelas dan wakasek",
      });

      expect(draft.status).toBe("DRAFT_ONLY");
      expect(draft.sent).toBe(false);
      expect(draft.requires_approval).toBe(true);
      expect(draft.draft.recipient_count).toBe(2);
      expect(draft.draft.recipients.map((r) => r.userId)).toEqual([
        "user-guru-1",
        "user-wakasek-1",
      ]);

      // Verify zero writes/inserts to Notification or anywhere else
      const writeCalls = db.value!.calls.filter(
        (c) => c.op !== "select" || c.table === "Notification",
      );
      expect(writeCalls).toHaveLength(0);
    });

    it("compares class attendance and retrieves teaching + duty schedules", async () => {
      db.value!.queueResult("ClassRoom", {
        data: [
          {
            id: "cls-1",
            name: "X RPL 1",
            gradeLevel: 10,
            major: { id: "m-1", code: "RPL", name: "RPL" },
            academicYear: { id: "ay-1", name: "2026/2027", isActive: true },
            enrollments: [{ id: "e-1", isActive: true }],
          },
          {
            id: "cls-2",
            name: "X RPL 2",
            gradeLevel: 10,
            major: { id: "m-1", code: "RPL", name: "RPL" },
            academicYear: { id: "ay-1", name: "2026/2027", isActive: true },
            enrollments: [{ id: "e-2", isActive: true }],
          },
        ],
        error: null,
      });
      db.value!.queueResult("AttendanceRecord", {
        data: [
          {
            id: "r1",
            studentId: "s1",
            status: "HADIR",
            notes: null,
            session: { id: "sess-1", scope: "DAILY", date: "2026-12-07", classRoomId: "cls-1" },
          },
          {
            id: "r2",
            studentId: "s2",
            status: "ALPHA",
            notes: null,
            session: { id: "sess-2", scope: "DAILY", date: "2026-12-07", classRoomId: "cls-2" },
          },
        ],
        error: null,
      });

      const cmp = await compareClassAttendanceTool(adminAuth, {
        start_date: "2026-12-07",
        end_date: "2026-12-07",
        grade_level: 10,
      });

      expect(cmp.total_classes).toBe(2);
      expect(cmp.highest_attendance_class?.classRoomId).toBe("cls-1");
      expect(cmp.highest_attendance_class?.attendance_percentage).toBe(100);
      expect(cmp.lowest_attendance_class?.classRoomId).toBe("cls-2");
      expect(cmp.lowest_attendance_class?.attendance_percentage).toBe(0);

      db.value!.queueResult("TeachingAssignment", {
        data: [
          {
            id: "ta-1",
            teacherId: "teacher-1",
            classRoomId: "cls-1",
            semesterId: "sem-1",
            teacher: { id: "teacher-1", nip: "1980", fullName: "Pak Budi", staffType: "TEACHER" },
            subject: { id: "sub-1", code: "PBO", name: "Pemrograman Berorientasi Objek", kkm: 75 },
            classRoom: { id: "cls-1", name: "X RPL 1", gradeLevel: 10 },
            semester: { id: "sem-1", number: 1, name: "Ganjil", isActive: true },
          },
        ],
        error: null,
      });
      db.value!.queueResult("DutyEvent", {
        data: [
          {
            id: "de-1",
            title: "Piket Gerbang Pagi",
            area: "Gerbang Utama",
            startsAt: "2026-12-07T06:30:00Z",
            endsAt: "2026-12-07T08:00:00Z",
            status: "ACTIVE",
            notes: null,
            assignments: [
              {
                teacherId: "teacher-1",
                teacher: { id: "teacher-1", nip: "1980", fullName: "Pak Budi" },
              },
            ],
          },
        ],
        error: null,
      });

      const schedule = await getClassScheduleTool(adminAuth, { class_id: "cls-1" });
      expect(schedule.teaching_assignments).toHaveLength(1);
      expect(schedule.duty_events).toHaveLength(1);
      expect(schedule.teaching_assignments[0]?.subject?.code).toBe("PBO");
    });

    it("supports phonetic fuzzy search ('nauval' -> 'Naufal Hidayat') and sort_by='newest' with enrichment", async () => {
      // Exact ilike returns empty -> fallback query returns candidate list
      db.value!.queueResult("Student", { data: [], error: null });
      db.value!.queueResult("Student", {
        data: [
          {
            id: "stu-naufal",
            nis: "2026003",
            nisn: "0101234503",
            fullName: "Naufal Hidayat",
            gender: "MALE",
            entryYear: 2026,
            status: "ACTIVE",
            createdAt: "2026-12-10T08:00:00Z",
            enrollments: [
              {
                id: "enr-3",
                classRoomId: "cls-1",
                isActive: true,
                classRoom: {
                  id: "cls-1",
                  name: "X RPL 1",
                  gradeLevel: 10,
                  major: { code: "RPL", name: "Rekayasa Perangkat Lunak" },
                  homeroomTeacher: { id: "t-1", fullName: "Ratna Dewi, S.Pd." },
                },
              },
            ],
          },
        ],
        error: null,
      });
      db.value!.queueResult("PointRecord", {
        data: [{ studentId: "stu-naufal", type: "ACHIEVEMENT", pointsSnapshot: 55, status: "APPROVED" }],
        error: null,
      });
      db.value!.queueResult("AttendanceRecord", {
        data: [
          { studentId: "stu-naufal", status: "HADIR" },
          { studentId: "stu-naufal", status: "HADIR" },
        ],
        error: null,
      });

      const res = await getStudentInformationTool(adminAuth, { search: "nauval" });
      expect(res.total_returned).toBe(1);
      expect(res.students[0]?.fullName).toBe("Naufal Hidayat");
      expect(res.students[0]?.classRoom?.homeroomTeacherName).toBe("Ratna Dewi, S.Pd.");
      expect(res.students[0]?.epoinSummary).toMatchObject({
        netScore: 55,
        guidanceTier: "TELADAN",
      });
      expect(res.students[0]?.attendanceSummary).toMatchObject({
        total: 2,
        hadir: 2,
      });

      // Subject-based search in getTeacherInformationTool ("matematika")
      db.value!.queueResult("TeacherStaff", { data: [], error: null });
      db.value!.queueResult("TeacherStaff", {
        data: [
          {
            id: "t-ratna",
            userId: "u-ratna",
            nip: "198705102011012002",
            nuptk: null,
            fullName: "Ratna Dewi, S.Pd.",
            staffType: "TEACHER",
            isActive: true,
            homeroomClasses: [{ id: "cls-1", name: "X RPL 1", gradeLevel: 10 }],
            teachingAssignments: [
              {
                id: "ta-1",
                subject: { code: "MTK", name: "Matematika" },
                classRoom: { id: "cls-1", name: "X RPL 1", gradeLevel: 10 },
              },
            ],
          },
        ],
        error: null,
      });

      const mathTeachers = await getTeacherInformationTool(adminAuth, {
        search: "matematika",
      });
      expect(mathTeachers.total_returned).toBe(1);
      expect(mathTeachers.teachers[0]?.fullName).toBe("Ratna Dewi, S.Pd.");
    });
  });
});
