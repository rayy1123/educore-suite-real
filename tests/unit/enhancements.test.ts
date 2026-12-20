import { describe, expect, it } from "vitest";
import {
  buildAbsenceDetail,
  computeNetScoreAndTier,
} from "@/modules/dashboard/dashboard.service";
import {
  detectRecapType,
  getRecapTemplateCsv,
} from "@/modules/reports/recap-import.service";
import {
  buildStyledAttendanceWorkbook,
  buildStyledEpoinWorkbook,
} from "@/modules/reports/report.service";
import { detectAttendanceAnomalies } from "@/modules/ai/analytics";
import { assertWeekdayForDailyAttendance } from "@/modules/attendance/attendance.service";
import {
  buildDefaultAiRequesterProfile,
  buildSystemInstruction,
} from "@/modules/ai/orchestrator.service";

describe("Batch 3 Enhancements Unit Tests", () => {
  describe("buildAbsenceDetail — Class Ranking & Student Aggregation", () => {
    it("ranks classes descending by total IZIN/SAKIT/ALPHA and ignores HADIR", () => {
      const detail = buildAbsenceDetail([
        {
          status: "HADIR",
          student: { fullName: "Ani" },
          session: { classRoomId: "c1", classRoom: { id: "c1", name: "X RPL 1" } },
        },
        {
          status: "SAKIT",
          student: { fullName: "Budi" },
          session: { classRoomId: "c1", classRoom: { id: "c1", name: "X RPL 1" } },
        },
        {
          status: "ALPHA",
          student: { fullName: "Cici" },
          session: { classRoomId: "c2", classRoom: { id: "c2", name: "X DKV 1" } },
        },
        {
          status: "IZIN",
          student: { fullName: "Dedi" },
          session: { classRoomId: "c2", classRoom: { id: "c2", name: "X DKV 1" } },
        },
        {
          status: "SAKIT",
          student: { fullName: "Eka" },
          session: { classRoomId: "c2", classRoom: { id: "c2", name: "X DKV 1" } },
        },
      ]);

      expect(detail.totalIzinSakitAlpha).toBe(4);
      expect(detail.izinCount).toBe(1);
      expect(detail.sakitCount).toBe(2);
      expect(detail.alphaCount).toBe(1);
      expect(detail.byClass).toHaveLength(2);
      expect(detail.byClass[0]).toMatchObject({
        classRoomId: "c2",
        className: "X DKV 1",
        izin: 1,
        sakit: 1,
        alpha: 1,
        total: 3,
      });
      expect(detail.byClass[0]?.students).toEqual([
        { fullName: "Cici", status: "ALPHA" },
        { fullName: "Dedi", status: "IZIN" },
        { fullName: "Eka", status: "SAKIT" },
      ]);
      expect(detail.byClass[1]).toMatchObject({
        classRoomId: "c1",
        className: "X RPL 1",
        total: 1,
      });
    });

    it("returns empty summary when all records are HADIR", () => {
      const detail = buildAbsenceDetail([
        {
          status: "HADIR",
          student: { fullName: "Fajar" },
          session: { classRoomId: "c1", classRoom: { id: "c1", name: "X RPL 1" } },
        },
      ]);

      expect(detail).toEqual({
        totalIzinSakitAlpha: 0,
        izinCount: 0,
        sakitCount: 0,
        alphaCount: 0,
        byClass: [],
      });
    });
  });

  describe("detectRecapType & getRecapTemplateCsv", () => {
    it("auto-detects STUDENTS, ATTENDANCE, and EPOIN from headers", () => {
      expect(detectRecapType(["nis", "fullName", "gender"])).toBe("STUDENTS");
      expect(detectRecapType(["NIS", "Status", "Date", "Notes"])).toBe("ATTENDANCE");
      expect(detectRecapType(["nis", "categoryCode", "occurredAt"])).toBe("EPOIN");
    });

    it("throws VALIDATION_ERROR for unrecognized headers", () => {
      expect(() => detectRecapType(["foo", "bar"])).toThrowError(
        /Header kolom tidak dikenali/,
      );
    });

    it("returns downloadable CSV templates for all 3 types", () => {
      expect(getRecapTemplateCsv("students").content).toContain("nis,nisn,fullName");
      expect(getRecapTemplateCsv("attendance").content).toContain("nis,status,date");
      expect(getRecapTemplateCsv("epoin").content).toContain("nis,categoryCode,occurredAt");
    });
  });

  describe("computeNetScoreAndTier — Appeal Recomputation", () => {
    it("recomputes netScore and guidanceTier when a violation is cancelled via appeal", () => {
      const beforeAppeal = computeNetScoreAndTier(10, 50);
      expect(beforeAppeal).toEqual({ netScore: -40, guidanceTier: "SP_2" });

      const afterAppeal = computeNetScoreAndTier(10, 20);
      expect(afterAppeal).toEqual({ netScore: -10, guidanceTier: "NORMAL" });
    });
  });

  describe("buildStyledAttendanceWorkbook — Classification & Styled Template", () => {
    it("creates Summary/Classification and Data Absensi sheets with tier labels", () => {
      const wb = buildStyledAttendanceWorkbook([
        {
          Tanggal: "2026-12-11",
          Kelas: "XI RPL 1",
          Lingkup: "DAILY",
          NIS: "2026001",
          NamaSiswa: "Naufal Hidayat",
          Status: "HADIR",
          Catatan: "",
        },
        {
          Tanggal: "2026-12-11",
          Kelas: "XI DKV 1",
          Lingkup: "SUBJECT",
          NIS: "2026016",
          NamaSiswa: "Oscar Fernando",
          Status: "ALPHA",
          Catatan: "Tanpa keterangan",
        },
      ]);

      expect(wb.worksheets.map((s) => s.name)).toEqual([
        "Ringkasan & Klasifikasi",
        "Data Absensi",
      ]);
      const summaryTexts: string[] = [];
      wb.getWorksheet("Ringkasan & Klasifikasi")?.eachRow((row) => {
        row.eachCell((cell) => {
          if (cell.value !== null && cell.value !== undefined) {
            summaryTexts.push(String(cell.value));
          }
        });
      });
      expect(summaryTexts).toContain("Sangat Baik (Prima)");
      expect(summaryTexts).toContain("Prioritas Pembinaan");
      expect(summaryTexts).toContain("XI RPL 1");
      expect(summaryTexts).toContain("Oscar Fernando");

      const detailSheet = wb.getWorksheet("Data Absensi");
      expect(detailSheet?.getColumn(6).width).toBeGreaterThanOrEqual(25);
      expect(detailSheet?.getCell("G5").value).toBe("HADIR");
      expect(detailSheet?.getCell("G6").value).toBe("ALPHA");
    });
  });

  describe("buildStyledEpoinWorkbook — Multi-sheet Classification & Tier Template", () => {
    it("creates Ringkasan & Klasifikasi and Data E-Poin sheets with Teladan/SP_1 tiers", () => {
      const wb = buildStyledEpoinWorkbook([
        {
          NIS: "2026006",
          NamaSiswa: "Eka Saputra",
          Tipe: "ACHIEVEMENT",
          Kategori: "Juara LKS Provinsi",
          Poin: 60,
          Status: "APPROVED",
          Tanggal: "2026-12-10",
          Catatan: "Prestasi tingkat DKI",
        },
        {
          NIS: "2026008",
          NamaSiswa: "Gilang Ramadhan",
          Tipe: "VIOLATION",
          Kategori: "Terlambat berulang",
          Poin: -25,
          Status: "APPROVED",
          Tanggal: "2026-12-11",
          Catatan: "Pembinaan wali kelas",
        },
      ]);

      expect(wb.worksheets.map((s) => s.name)).toEqual([
        "Ringkasan & Klasifikasi",
        "Data E-Poin",
      ]);
      const summaryTexts: string[] = [];
      wb.getWorksheet("Ringkasan & Klasifikasi")?.eachRow((row) => {
        row.eachCell((cell) => {
          if (cell.value !== null && cell.value !== undefined) {
            summaryTexts.push(String(cell.value));
          }
        });
      });
      expect(summaryTexts).toContain("Teladan");
      expect(summaryTexts).toContain("SP 1 (Pembinaan Ringan)");
      expect(summaryTexts).toContain("Eka Saputra");
      expect(summaryTexts).toContain("Gilang Ramadhan");

      const detailSheet = wb.getWorksheet("Data E-Poin");
      expect(detailSheet?.getCell("E5").value).toBe("ACHIEVEMENT");
      expect(detailSheet?.getCell("H5").value).toBe("APPROVED");
    });
  });

  describe("Weekend DAILY Attendance Guard & AI Account Identity/Authority Awareness", () => {
    it("blocks DAILY attendance on Saturday and Sunday while allowing weekdays", () => {
      expect(() =>
        assertWeekdayForDailyAttendance("DAILY", "2026-12-12"), // Saturday
      ).toThrowError(/Sabtu dan Minggu/);
      expect(() =>
        assertWeekdayForDailyAttendance("DAILY", "2026-12-13"), // Sunday
      ).toThrowError(/Sabtu dan Minggu/);
      expect(() =>
        assertWeekdayForDailyAttendance("DAILY", "2026-12-14"), // Monday
      ).not.toThrow();
      expect(() =>
        assertWeekdayForDailyAttendance("SUBJECT", "2026-12-12"),
      ).not.toThrow();
    });

    it("excludes Saturday/Sunday DAILY sessions from detectAttendanceAnomalies", () => {
      const anomalies = detectAttendanceAnomalies({
        startDate: "2026-12-12",
        endDate: "2026-12-14",
        classes: [{ id: "cls-1", name: "XI RPL 1" }],
        enrollmentsByClass: { "cls-1": 4 },
        sessions: [
          {
            id: "sess-sun",
            classRoomId: "cls-1",
            scope: "DAILY",
            date: "2026-12-13", // Sunday: 1 of 4 recorded should be ignored
          },
          {
            id: "sess-mon",
            classRoomId: "cls-1",
            scope: "DAILY",
            date: "2026-12-14", // Monday: complete
          },
        ],
        records: [
          { sessionId: "sess-sun", studentId: "s1", status: "HADIR" },
          { sessionId: "sess-mon", studentId: "s1", status: "HADIR" },
          { sessionId: "sess-mon", studentId: "s2", status: "HADIR" },
          { sessionId: "sess-mon", studentId: "s3", status: "HADIR" },
          { sessionId: "sess-mon", studentId: "s4", status: "HADIR" },
        ],
      });

      expect(anomalies).toEqual([]);
    });

    it("resolves requester identity & embeds role authority + weekend rules into AI system prompt", () => {
      const profile = buildDefaultAiRequesterProfile({
        userId: "u-guru-1",
        username: "budi.guru",
        roleCode: "GURU",
        sessionId: "sess-1",
        studentId: null,
        teacherId: null,
      });

      expect(profile.roleTitle).toContain("Guru");
      expect(profile.authorities.some((a) => /E-Jurnal/i.test(a))).toBe(true);
      expect(profile.restrictions.length).toBeGreaterThan(0);

      const prompt = buildSystemInstruction(
        {
          userId: "u-guru-1",
          username: "budi.guru",
          roleCode: "GURU",
          sessionId: "sess-1",
          studentId: null,
          teacherId: null,
        },
        "id",
        false,
        {
          ...profile,
          fullName: "Budi Santoso, S.Kom.",
          homeroomClasses: ["XI RPL 1"],
          teachingAssignments: [
            { className: "XI RPL 1", subjectName: "Pemrograman Web" },
          ],
          activeDutyTitles: ["Guru Piket Pagi (Gerbang)"],
        },
      );

      expect(prompt).toContain("Budi Santoso, S.Kom.");
      expect(prompt).toContain("XI RPL 1");
      expect(prompt).toContain("Pemrograman Web");
      expect(prompt).toContain("Guru Piket Pagi");
      expect(prompt).toContain("DAILY attendance is DISABLED on weekends");
    });
  });
});
