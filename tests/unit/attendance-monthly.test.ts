import { describe, expect, it } from "vitest";
import { buildMonthlyBySubject } from "@/modules/attendance/attendance.service";

describe("buildMonthlyBySubject", () => {
  it("aggregates SUBJECT-scoped records by month and subject, ignoring DAILY and incomplete records", () => {
    const result = buildMonthlyBySubject([
      {
        status: "HADIR",
        session: {
          scope: "SUBJECT",
          date: "2026-08-05T00:00:00.000Z",
          teachingAssignment: {
            subject: { code: "MTK", name: "Matematika" },
          },
        },
      },
      {
        status: "IZIN",
        session: {
          scope: "SUBJECT",
          date: "2026-08-12",
          teachingAssignment: {
            subject: { code: "MTK", name: "Matematika" },
          },
        },
      },
      {
        status: "ALPHA",
        session: {
          scope: "SUBJECT",
          date: "2026-08-20",
          teachingAssignment: {
            subject: { code: "MTK", name: "Matematika" },
          },
        },
      },
      {
        status: "HADIR",
        session: {
          scope: "SUBJECT",
          date: "2026-08-21",
          teachingAssignment: [
            {
              subject: [{ code: "BING", name: "Bahasa Inggris" }],
            },
          ],
        },
      },
      {
        status: "HADIR",
        session: {
          scope: "DAILY",
          date: "2026-08-05",
          teachingAssignment: null,
        },
      },
      {
        status: "SAKIT",
        session: {
          scope: "SUBJECT",
          date: "2026-08-05",
          teachingAssignment: null,
        },
      },
    ]);

    expect(result).toEqual([
      {
        monthKey: "2026-08",
        monthLabel: "Agustus 2026",
        subjectCode: "BING",
        subjectName: "Bahasa Inggris",
        hadir: 1,
        izin: 0,
        sakit: 0,
        alpha: 0,
        total: 1,
        percentage: 100,
      },
      {
        monthKey: "2026-08",
        monthLabel: "Agustus 2026",
        subjectCode: "MTK",
        subjectName: "Matematika",
        hadir: 1,
        izin: 1,
        sakit: 0,
        alpha: 1,
        total: 3,
        percentage: 33.3,
      },
    ]);
  });

  it("returns empty array when no valid SUBJECT records exist", () => {
    expect(buildMonthlyBySubject([])).toEqual([]);
  });
});
