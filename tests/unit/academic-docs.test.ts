import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/api-response";
import { computeWeightedSubjectAverage } from "@/modules/erapor/erapor.service";
import {
  formatLetterReferenceNumber,
  renderTemplatePlaceholders,
} from "@/modules/esurat/esurat.service";

describe("Phase 9A Pure Helpers Unit Tests", () => {
  describe("computeWeightedSubjectAverage", () => {
    it("computes weighted subject average when weights sum to 100%", () => {
      const components = [
        { id: "c1", name: "TUGAS", weightPercent: 30 },
        { id: "c2", name: "PTS", weightPercent: 30 },
        { id: "c3", name: "PAS", weightPercent: 40 },
      ];
      const grades = [
        { componentId: "c1", score: 80 },
        { componentId: "c2", score: 90 },
        { componentId: "c3", score: 85 },
      ];
      // 80*0.3 + 90*0.3 + 85*0.4 = 24 + 27 + 34 = 85
      expect(computeWeightedSubjectAverage(components, grades)).toBe(85);
    });

    it("handles Decimal-like objects and missing component scores", () => {
      const components = [
        { id: "c1", weightPercent: 50 },
        { id: "c2", weightPercent: 50 },
      ];
      const grades = [{ componentId: "c1", score: { toNumber: () => 87.5 } }];
      // 87.5 * 0.5 + 0 * 0.5 = 43.75
      expect(computeWeightedSubjectAverage(components, grades)).toBe(43.75);
    });

    it("throws VALIDATION_ERROR when weights do not sum to 100%", () => {
      const components = [
        { id: "c1", weightPercent: 30 },
        { id: "c2", weightPercent: 50 },
      ];
      expect(() =>
        computeWeightedSubjectAverage(components, [
          { componentId: "c1", score: 80 },
        ]),
      ).toThrowError(AppError);

      try {
        computeWeightedSubjectAverage(components, []);
      } catch (err) {
        expect(err).toBeInstanceOf(AppError);
        expect((err as AppError).code).toBe("VALIDATION_ERROR");
        expect((err as AppError).status).toBe(400);
      }
    });

    it("throws VALIDATION_ERROR when components array is empty", () => {
      expect(() => computeWeightedSubjectAverage([], [])).toThrowError(AppError);
    });
  });

  describe("formatLetterReferenceNumber", () => {
    it("formats {seq}/{categoryCode}/{schoolCode}/{monthRoman}/{year}", () => {
      const date = new Date(2026, 2, 15); // March 2026 -> III
      expect(formatLetterReferenceNumber(7, "sp", "smk-ec", date)).toBe(
        "007/SP/SMK-EC/III/2026",
      );
    });

    it("handles December (XII) and 4-digit sequence numbers", () => {
      const date = new Date(2026, 11, 1); // December 2026 -> XII
      expect(formatLetterReferenceNumber(1024, "SK", "NPSN01", date)).toBe(
        "1024/SK/NPSN01/XII/2026",
      );
    });
  });

  describe("renderTemplatePlaceholders", () => {
    it("replaces mustache placeholders including whitespace-padded keys", () => {
      const template =
        "Yth. Orang Tua dari {{studentName}} (NIS: {{ nis }}), tingkat {{spLevel}} pada {{date}}.";
      const rendered = renderTemplatePlaceholders(template, {
        studentName: "Budi Santoso",
        nis: "2026001",
        spLevel: "SP_1",
        date: "2026-03-15",
      });
      expect(rendered).toBe(
        "Yth. Orang Tua dari Budi Santoso (NIS: 2026001), tingkat SP_1 pada 2026-03-15.",
      );
    });

    it("replaces missing placeholders with empty string", () => {
      expect(
        renderTemplatePlaceholders("Halo {{name}}, {{unknown}}", {
          name: "Ani",
        }),
      ).toBe("Halo Ani, ");
    });
  });
});
