import { describe, expect, it, vi, beforeEach } from "vitest";
import ExcelJS from "exceljs";
import { AppError } from "@/lib/api-response";
import { updateExamStatusSchema } from "@/lib/validators/cbt";
import { scanQrSchema, selfCheckinSchema } from "@/lib/validators/attendance";

// 1x1 valid PNG magic-bytes sample
const VALID_PNG_BASE64 =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

const mockGetSchoolSetting = vi.hoisted(() => vi.fn());
const mockStorageSave = vi.hoisted(() => vi.fn());

vi.mock("@/modules/settings/settings.service", () => ({
  getSchoolSetting: mockGetSchoolSetting,
}));

vi.mock("@/lib/storage", () => ({
  getStorageAdapter: () => ({
    save: mockStorageSave,
  }),
}));

const mockDbRows = vi.hoisted(() => ({
  users: [] as Array<{ username: string; email: string | null }>,
  students: [] as Array<{ nis: string }>,
  activeYear: { id: "year-1" },
  classRooms: [
    { id: "cls-xrpl1", name: "X RPL 1" },
    { id: "cls-xdkv1", name: "X DKV 1" },
  ],
}));

vi.mock("@/lib/db", () => ({
  withPgTransaction: vi.fn(),
  supabaseAdmin: {
    from: (table: string) => {
      const chain: Record<string, unknown> = {
        select: () => chain,
        is: () => {
          if (table === "User") {
            return Promise.resolve({ data: mockDbRows.users, error: null });
          }
          if (table === "Student") {
            return Promise.resolve({ data: mockDbRows.students, error: null });
          }
          return Promise.resolve({ data: [], error: null });
        },
        eq: () => {
          if (table === "ClassRoom") {
            return Promise.resolve({ data: mockDbRows.classRooms, error: null });
          }
          return chain;
        },
        limit: () => chain,
        maybeSingle: () =>
          Promise.resolve({ data: mockDbRows.activeYear, error: null }),
      };
      return chain;
    },
  },
}));

import {
  computeHaversineMeters,
  validateVermukAndGeofence,
} from "@/modules/attendance/attendance.service";
import {
  generateBulkAccountsTemplateXlsx,
  importBulkUsersFromFile,
} from "@/modules/users/user-import.service";

const STUDENT_AUTH = {
  userId: "user-stu-1",
  sessionId: "sess-stu-1",
  username: "2026001",
  roleCode: "SISWA" as const,
  studentId: "stu-1",
  teacherId: null,
};

const ADMIN_AUTH = {
  userId: "user-admin-1",
  sessionId: "sess-admin-1",
  username: "admin",
  roleCode: "ADMIN" as const,
  studentId: null,
  teacherId: null,
};

describe("Revisions: Vermuk + Radius, CBT Reopen, Multi-Role Excel Bulk Import", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSchoolSetting.mockResolvedValue({
      schoolName: "SMK Nusantara Jakarta",
      schoolLatitude: -6.2868493,
      schoolLongitude: 106.8756049,
      attendanceRadiusMeters: 150,
      requireGeofence: true,
      requireFaceVerification: true,
    });
    mockStorageSave.mockResolvedValue({
      key: "attendance-vermuk/vermuk-stu-1-test.png",
      url: "/api/v1/storage/attendance-vermuk/vermuk-stu-1-test.png",
      size: 68,
    });
  });

  describe("Attendance Geofence + Vermuk", () => {
    it("computes accurate Haversine distances around SMK Nusantara Jakarta", () => {
      expect(
        computeHaversineMeters(-6.2868493, 106.8756049, -6.2868493, 106.8756049),
      ).toBe(0);

      // ~0.0005 deg north is ~55 meters (inside 150m campus radius)
      const nearMeters = computeHaversineMeters(
        -6.28635,
        106.8756049,
        -6.2868493,
        106.8756049,
      );
      expect(nearMeters).toBeGreaterThan(40);
      expect(nearMeters).toBeLessThan(80);

      // Monas coordinates (~12+ km away)
      const farMeters = computeHaversineMeters(
        -6.175392,
        106.827153,
        -6.2868493,
        106.8756049,
      );
      expect(farMeters).toBeGreaterThan(10_000);
    });

    it("rejects check-in outside SMK Nusantara Jakarta radius with FORBIDDEN", async () => {
      await expect(
        validateVermukAndGeofence(STUDENT_AUTH, {
          latitude: -6.27, // > 1.8 km away
          longitude: 106.8756049,
          facePhotoBase64: VALID_PNG_BASE64,
        }),
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      expect(mockStorageSave).not.toHaveBeenCalled();
    });

    it("rejects missing face verification photo when Vermuk is required", async () => {
      await expect(
        validateVermukAndGeofence(STUDENT_AUTH, {
          latitude: -6.2868,
          longitude: 106.8756,
        }),
      ).rejects.toBeInstanceOf(AppError);
    });

    it("rejects non-image payload spoofing base64", async () => {
      await expect(
        validateVermukAndGeofence(STUDENT_AUTH, {
          latitude: -6.2868,
          longitude: 106.8756,
          facePhotoBase64: "data:image/png;base64,TVqQAAMAAAAEAAAA", // MZ exe header
        }),
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
      });
    });

    it("stores Vermuk photo and returns verification proof when inside radius", async () => {
      const res = await validateVermukAndGeofence(STUDENT_AUTH, {
        latitude: -6.2868,
        longitude: 106.8756,
        facePhotoBase64: VALID_PNG_BASE64,
      });

      expect(res.distanceMeters).toBeLessThanOrEqual(150);
      expect(res.facePhotoUrl).toMatch(/^\/api\/v1\/files\/.+/);
      expect(res.faceVerifiedAt).toBeTruthy();
      expect(mockStorageSave).toHaveBeenCalledTimes(1);
    });

    it("validates selfCheckinSchema and extended scanQrSchema", () => {
      expect(
        selfCheckinSchema.safeParse({
          latitude: -6.2868,
          longitude: 106.8756,
          facePhotoBase64: VALID_PNG_BASE64,
        }).success,
      ).toBe(true);

      expect(
        scanQrSchema.safeParse({
          token: "SMKNUSANTARA-QR-ABC123",
          latitude: -6.2868,
          longitude: 106.8756,
          facePhotoBase64: VALID_PNG_BASE64,
        }).success,
      ).toBe(true);
    });
  });

  describe("CBT Exam Reopen Validator", () => {
    it("accepts status ONGOING with extended ISO endAt when reopening a closed exam", () => {
      const parsed = updateExamStatusSchema.safeParse({
        status: "ONGOING",
        endAt: "2026-12-20T12:00:00.000Z",
      });
      expect(parsed.success).toBe(true);
    });
  });

  describe("Bulk Multi-Role Excel Template & Importer", () => {
    it("generates a styled multi-sheet Excel template and round-trips through dry-run importer", async () => {
      const buffer = await generateBulkAccountsTemplateXlsx();
      expect(buffer.length).toBeGreaterThan(4000);

      // Verify workbook structure & sheets
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer as unknown as ArrayBuffer);
      expect(wb.getWorksheet("Data Akun")).toBeTruthy();
      expect(wb.getWorksheet("Panduan Pengisian")).toBeTruthy();

      // Round-trip directly into dryRun importer
      const dryResult = await importBulkUsersFromFile(ADMIN_AUTH, {
        buffer,
        filename: "template-bulk-akun-educore-nusantara.xlsx",
        dryRun: true,
      });

      expect(dryResult.dryRun).toBe(true);
      expect(dryResult.totalRows).toBe(7);
      expect(dryResult.validCount).toBe(7);
      expect(dryResult.errorCount).toBe(0);
      expect(dryResult.summaryByRole).toEqual({
        SISWA: 2, // 1 Siswa + 1 Siswi
        GURU: 1,
        STAF_TU: 1, // Tendik
        PEMBINA_ESKUL: 1,
        WAKIL_KEPALA_SEKOLAH: 1,
        ADMIN: 1, // Kepala Sekolah
      });
    });

    it("rejects non-admin roles from bulk importing accounts", async () => {
      const buffer = await generateBulkAccountsTemplateXlsx();
      await expect(
        importBulkUsersFromFile(STUDENT_AUTH, {
          buffer,
          filename: "template.xlsx",
          dryRun: true,
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("reports row-level validation errors on duplicate or invalid role in dryRun", async () => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Data Akun");
      ws.addRow(["peran", "username", "nama_lengkap", "password", "kelas"]);
      ws.addRow(["SISWA", "2026999", "Budi", "Rahasia1", "X RPL 1"]);
      ws.addRow(["SISWA", "2026999", "Duplikat", "Rahasia1", "X RPL 1"]);
      ws.addRow(["PERAN_TIDAK_VALID", "userx", "Anonim", "Rahasia1", ""]);
      const buf = Buffer.from(await wb.xlsx.writeBuffer());

      const dryResult = await importBulkUsersFromFile(ADMIN_AUTH, {
        buffer: buf,
        filename: "invalid-sample.xlsx",
        dryRun: true,
      });

      expect(dryResult.totalRows).toBe(3);
      expect(dryResult.validCount).toBe(1);
      expect(dryResult.errorCount).toBe(2);
      expect(dryResult.errors[0]?.rowNumber).toBe(3);
      expect(dryResult.errors[1]?.rowNumber).toBe(4);
    });
  });
});
