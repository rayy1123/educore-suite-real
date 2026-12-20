import { describe, expect, it } from "vitest";
import { formatRoleLabel, QUESTION_TYPE_LABELS_ID } from "@/lib/enums";
import { toJakartaIsoDate } from "@/lib/utils";

describe("Indonesian localization & enum label helpers", () => {
  it("maps every RoleCode to human-readable Indonesian label", () => {
    expect(formatRoleLabel("SISWA")).toBe("Siswa");
    expect(formatRoleLabel("GURU")).toBe("Guru");
    expect(formatRoleLabel("STAF_TU")).toBe("Staf TU");
    expect(formatRoleLabel("WAKIL_KEPALA_SEKOLAH")).toBe("Wakil Kepala Sekolah");
    expect(formatRoleLabel("PEMBINA_ESKUL")).toBe("Pembina Ekskul");
    expect(formatRoleLabel("ADMIN")).toBe("Administrator");
    expect(formatRoleLabel(undefined)).toBe("-");
  });

  it("maps CBT QuestionType enums to Indonesian labels", () => {
    expect(QUESTION_TYPE_LABELS_ID.MULTIPLE_CHOICE).toBe("Pilihan Ganda");
    expect(QUESTION_TYPE_LABELS_ID.TRUE_FALSE).toBe("Benar / Salah");
    expect(QUESTION_TYPE_LABELS_ID.ESSAY).toBe("Esai / Uraian");
  });

  it("formats Jakarta (WIB UTC+7) ISO dates accurately across UTC midnight", () => {
    // 2026-12-13T23:30:00Z is 2026-12-14 06:30:00 WIB
    expect(toJakartaIsoDate(new Date("2026-12-13T23:30:00.000Z"))).toBe("2026-12-14");
    // 2026-12-13T16:59:59Z is 2026-12-13 23:59:59 WIB
    expect(toJakartaIsoDate(new Date("2026-12-13T16:59:59.000Z"))).toBe("2026-12-13");
  });
});
