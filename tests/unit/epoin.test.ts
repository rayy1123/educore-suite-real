import { describe, expect, it } from "vitest";
import {
  getInitialApprovalStatus,
  isSpEscalation,
} from "@/modules/epoin/epoin.service";

describe("Phase 6 E-Poin Unit Tests", () => {
  describe("getInitialApprovalStatus", () => {
    it.each([
      { role: "GURU" as const, expected: "APPROVED" },
      { role: "PEMBINA_ESKUL" as const, expected: "PENDING" },
      { role: "WAKIL_KEPALA_SEKOLAH" as const, expected: "APPROVED" },
      { role: "ADMIN" as const, expected: "APPROVED" },
    ])("returns $expected for role $role", ({ role, expected }) => {
      expect(getInitialApprovalStatus(role)).toBe(expected);
    });
  });

  describe("isSpEscalation", () => {
    it.each([
      { prev: "NORMAL" as const, next: "SP_1" as const, expected: true },
      { prev: "NORMAL" as const, next: "SP_2" as const, expected: true },
      { prev: "TELADAN" as const, next: "SP_1" as const, expected: true },
      { prev: "SP_1" as const, next: "SP_2" as const, expected: true },
      { prev: "SP_2" as const, next: "SP_3" as const, expected: true },
      { prev: "SP_1" as const, next: "SP_1" as const, expected: false },
      { prev: "SP_2" as const, next: "SP_1" as const, expected: false },
      { prev: "SP_1" as const, next: "NORMAL" as const, expected: false },
      { prev: "NORMAL" as const, next: "TELADAN" as const, expected: false },
      { prev: "TELADAN" as const, next: "NORMAL" as const, expected: false },
    ])(
      "returns $expected when tier changes from $prev to $next",
      ({ prev, next, expected }) => {
        expect(isSpEscalation(prev, next)).toBe(expected);
      },
    );
  });
});
