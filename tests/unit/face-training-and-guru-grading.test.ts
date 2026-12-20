import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/api-response";
import {
  enrollFaceProfileSchema,
  selfCheckinSchema,
} from "@/lib/validators/attendance";

const VALID_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

const mockSave = vi.hoisted(() => vi.fn());
const mockPgQuery = vi.hoisted(() => vi.fn());
const mockDbData = vi.hoisted(() => ({
  teachingAssignments: [] as Array<{ id: string; classRoomId: string }>,
  semester: { id: "sem-1", academicYearId: "ay-1" },
  gradeComponents: [
    { id: "c1", name: "TUGAS", weightPercent: 40 },
    { id: "c2", name: "PAS", weightPercent: 60 },
  ],
  enrollments: [
    {
      studentId: "stu-1",
      student: { id: "stu-1", nis: "2026001", fullName: "Naufal Hidayat" },
    },
  ],
  studentGrades: [
    { studentId: "stu-1", componentId: "c1", score: 85, sourceExamId: null },
    { studentId: "stu-1", componentId: "c2", score: 90, sourceExamId: null },
  ],
  exams: [] as Array<{ id: string; title: string; status: string; classRoomIds: string[] }>,
}));

vi.mock("@/lib/storage", () => ({
  getStorageAdapter: () => ({ save: mockSave }),
}));

vi.mock("@/lib/db", () => ({
  withPgTransaction: async (fn: (client: { query: typeof mockPgQuery }) => Promise<unknown>) =>
    fn({ query: mockPgQuery }),
  supabaseAdmin: {
    from: (table: string) => {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        in: () => {
          if (table === "StudentGrade") {
            return Promise.resolve({ data: mockDbData.studentGrades, error: null });
          }
          if (table === "Exam") {
            return Promise.resolve({ data: mockDbData.exams, error: null });
          }
          return chain;
        },
        order: () => {
          if (table === "GradeComponent") {
            return Promise.resolve({ data: mockDbData.gradeComponents, error: null });
          }
          return chain;
        },
        limit: () => {
          if (table === "TeachingAssignment") {
            return Promise.resolve({
              data: mockDbData.teachingAssignments,
              error: null,
            });
          }
          return chain;
        },
        maybeSingle: () => {
          if (table === "Semester") {
            return Promise.resolve({ data: mockDbData.semester, error: null });
          }
          return Promise.resolve({ data: null, error: null });
        },
        then: (resolve: (val: unknown) => void) => {
          if (table === "ClassEnrollment") {
            resolve({ data: mockDbData.enrollments, error: null });
          } else {
            resolve({ data: [], error: null });
          }
        },
      };
      return chain;
    },
  },
}));

import {
  computePoseSimilarity,
  upsertStudentFaceProfile,
} from "@/modules/attendance/face-enrollment.service";
import {
  assertTeacherAssignedToSubject,
  getStudentGradesForClass,
} from "@/modules/erapor/erapor.service";

const SISWA_AUTH = {
  userId: "u-stu-1",
  sessionId: "s-stu-1",
  username: "2026001",
  roleCode: "SISWA" as const,
  studentId: "stu-1",
  teacherId: null,
};

const GURU_AUTH = {
  userId: "u-guru-1",
  sessionId: "s-guru-1",
  username: "198501012010011001",
  roleCode: "GURU" as const,
  studentId: null,
  teacherId: "tch-1",
};

const ADMIN_AUTH = {
  userId: "u-admin",
  sessionId: "s-admin",
  username: "admin",
  roleCode: "ADMIN" as const,
  studentId: null,
  teacherId: null,
};

describe("3-Pose Face Training & Teacher Subject-Scoped Grading", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDbData.teachingAssignments = [];
    mockSave.mockImplementation(async (folder: string, filename: string) => ({
      key: `${folder}/${filename}`,
      url: `/api/v1/storage/${folder}/${filename}`,
      size: 68,
    }));
    mockPgQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: "fp-1",
            studentId: "stu-1",
            frontPhotoUrl: "/api/v1/files/front",
            leftPhotoUrl: "/api/v1/files/left",
            rightPhotoUrl: "/api/v1/files/right",
            enrolledAt: "2026-12-13T12:00:00.000Z",
            updatedAt: "2026-12-13T12:00:00.000Z",
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] });
  });

  describe("3-Pose Face Verification Training", () => {
    it("computes normalized pose cosine similarity accurately", () => {
      const base = [100, 120, 130, 110, 90, 150, 160, 140, 80, 115, 125, 105, 70, 95, 100, 85];
      expect(computePoseSimilarity(base, base)).toBe(100);

      const shifted = [102, 118, 128, 112, 91, 148, 158, 141, 82, 114, 124, 104, 71, 96, 99, 86];
      const sim = computePoseSimilarity(base, shifted);
      expect(sim).toBeGreaterThan(99);
      expect(sim).toBeLessThanOrEqual(100);

      const different = [10, 200, 10, 200, 200, 10, 200, 10, 10, 200, 10, 200, 200, 10, 200, 10];
      expect(computePoseSimilarity(base, different)!).toBeLessThan(80);
    });

    it("validates 3-pose enrollment & attendance pose challenge payloads", () => {
      expect(
        enrollFaceProfileSchema.safeParse({
          frontPhotoBase64: VALID_PNG,
          leftPhotoBase64: VALID_PNG,
          rightPhotoBase64: VALID_PNG,
          frontDescriptor: new Array(16).fill(120),
          leftDescriptor: new Array(16).fill(115),
          rightDescriptor: new Array(16).fill(118),
        }).success,
      ).toBe(true);

      expect(
        enrollFaceProfileSchema.safeParse({
          frontPhotoBase64: VALID_PNG,
          leftPhotoBase64: VALID_PNG,
        }).success,
      ).toBe(false);

      expect(
        selfCheckinSchema.safeParse({
          latitude: -6.2868493,
          longitude: 106.8756049,
          facePhotoBase64: VALID_PNG,
          facePoseRequested: "LEFT",
          faceDescriptor: new Array(16).fill(110),
        }).success,
      ).toBe(true);
    });

    it("saves FRONT, LEFT, RIGHT photos & descriptor for SISWA and blocks GURU", async () => {
      await expect(
        upsertStudentFaceProfile(GURU_AUTH, {
          frontPhotoBase64: VALID_PNG,
          leftPhotoBase64: VALID_PNG,
          rightPhotoBase64: VALID_PNG,
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      const result = await upsertStudentFaceProfile(SISWA_AUTH, {
        frontPhotoBase64: VALID_PNG,
        leftPhotoBase64: VALID_PNG,
        rightPhotoBase64: VALID_PNG,
        frontDescriptor: new Array(16).fill(120),
        leftDescriptor: new Array(16).fill(110),
        rightDescriptor: new Array(16).fill(115),
      });

      expect(result.enrolled).toBe(true);
      expect(result.poses.FRONT.photoUrl).toContain("/api/v1/files/");
      expect(result.poses.LEFT.photoUrl).toContain("/api/v1/files/");
      expect(result.poses.RIGHT.photoUrl).toContain("/api/v1/files/");
      expect(mockSave).toHaveBeenCalledTimes(3);
      expect(mockPgQuery).toHaveBeenCalledTimes(2);
    });
  });

  describe("Teacher Subject-Scoped Grading", () => {
    it("blocks SISWA from reading class gradebook via getStudentGradesForClass with FORBIDDEN", async () => {
      await expect(
        getStudentGradesForClass(SISWA_AUTH, {
          classRoomId: "cls-1",
          subjectId: "sub-pwpb",
          semesterId: "sem-1",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("blocks GURU from accessing or grading unassigned subject/class with FORBIDDEN", async () => {
      mockDbData.teachingAssignments = [];
      await expect(
        assertTeacherAssignedToSubject(GURU_AUTH, "sub-math", "sem-1", "cls-1"),
      ).rejects.toBeInstanceOf(AppError);

      await expect(
        getStudentGradesForClass(GURU_AUTH, {
          classRoomId: "cls-1",
          subjectId: "sub-math",
          semesterId: "sem-1",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("allows GURU on assigned subject/class and returns preloaded weighted grades", async () => {
      mockDbData.teachingAssignments = [{ id: "ta-1", classRoomId: "cls-1" }];
      const res = await getStudentGradesForClass(GURU_AUTH, {
        classRoomId: "cls-1",
        subjectId: "sub-pwpb",
        semesterId: "sem-1",
      });

      expect(res.students).toHaveLength(1);
      expect(res.gradesByKey["stu-1:c1"]).toBe(85);
      expect(res.gradesByKey["stu-1:c2"]).toBe(90);
      // 85 * 0.4 + 90 * 0.6 = 34 + 54 = 88 -> B
      expect(res.summariesByStudent["stu-1"]).toEqual({
        averageScore: 88,
        predicate: "B",
      });
    });

    it("allows ADMIN across all subjects without assignment", async () => {
      mockDbData.teachingAssignments = [];
      await expect(
        assertTeacherAssignedToSubject(ADMIN_AUTH, "sub-any", "sem-1", "cls-any"),
      ).resolves.toBeUndefined();
    });
  });
});
