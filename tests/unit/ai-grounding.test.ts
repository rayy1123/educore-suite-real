import { describe, expect, it } from "vitest";
import {
  assessGroundingRequirement,
  buildGroundingReminder,
  findUngroundedIdentifiers,
  looksLikeFabricatedSchoolRecord,
} from "@/modules/ai/grounding";
import { buildSystemInstruction } from "@/modules/ai/orchestrator.service";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";

const adminAuth: AuthenticatedContext = {
  userId: "00000000-0000-4000-8000-000000000001",
  username: "admin",
  roleCode: "ADMIN",
  sessionId: "sess-admin",
  studentId: null,
  teacherId: null,
};

describe("EduCore-AI grounding guard", () => {
  it("requires student + teacher lookup tools for 'siapa naufal'", () => {
    const req = assessGroundingRequirement("siapa naufal");
    expect(req.required).toBe(true);
    expect(req.reason).toBe("PERSON_LOOKUP");
    expect(req.suggestedTools).toEqual(
      expect.arrayContaining(["get_student_information", "get_teacher_information"]),
    );
  });

  it("routes subject-teacher and attendance questions to the matching tools", () => {
    expect(assessGroundingRequirement("siapa guru matematika").suggestedTools).toContain(
      "get_teacher_information",
    );
    const att = assessGroundingRequirement("analisis absensi kelas XI RPL 1 minggu ini");
    expect(att.required).toBe(true);
    expect(att.suggestedTools).toEqual(
      expect.arrayContaining(["get_attendance_summary", "get_class_information"]),
    );
    expect(assessGroundingRequirement("berapa poin pelanggaran naufal").suggestedTools).toContain(
      "get_epoin_overview",
    );
  });

  it("does not force tools for general knowledge, greetings, self identity, or how-to questions", () => {
    expect(assessGroundingRequirement("messi atau ronaldo").required).toBe(false);
    expect(assessGroundingRequirement("halo aku admin").required).toBe(false);
    expect(assessGroundingRequirement("siapa saya dan apa otoritas saya").required).toBe(false);
    expect(assessGroundingRequirement("bagaimana cara input nilai di rapor").required).toBe(false);
  });

  it("flags data without a chat tool and skips that for write/agent requests", () => {
    const grades = assessGroundingRequirement("berapa nilai rapor naufal semester ini");
    expect(grades.required).toBe(true);
    expect(grades.uncoveredTopics).toContain("Menu E-Rapor");
    expect(
      assessGroundingRequirement("buatkan e-jurnal minggu ini untuk kelas saya").uncoveredTopics,
    ).toEqual([]);
  });

  it("detects the fabricated record pattern produced without tools", () => {
    const hallucinated =
      "- **Nama Lengkap:** M. Naufal Azka - **NIS:** 242510042 - **NISN:** 3089765412 - **Kelas:** X TKJ 1";
    expect(looksLikeFabricatedSchoolRecord(hallucinated)).toBe(true);
    expect(looksLikeFabricatedSchoolRecord("Messi memenangkan Piala Dunia 2022.")).toBe(false);
  });

  it("rejects NIS/NIP values that are absent from tool outputs", () => {
    const toolBlob = JSON.stringify([{ students: [{ nis: "2026001", fullName: "Naufal Hidayat" }] }]);
    expect(findUngroundedIdentifiers("Naufal Hidayat (NIS: 2026001)", toolBlob)).toEqual([]);
    expect(
      findUngroundedIdentifiers("M. Naufal Azka - **NIS:** 242510042, NISN 3089765412", toolBlob),
    ).toEqual(["242510042", "3089765412"]);
  });

  it("builds a reminder naming the provided tools and uncovered menus", () => {
    const reminder = buildGroundingReminder(
      assessGroundingRequirement("siapa naufal dan berapa nilai rapornya"),
      "id",
    );
    expect(reminder).toContain("get_student_information");
    expect(reminder).toContain("Menu E-Rapor");
  });

  it("embeds the mandatory tool-grounded rule and system tool catalog in the prompt", () => {
    const instruction = buildSystemInstruction(adminAuth, "id");
    expect(instruction).toContain("TOOL-GROUNDED ANSWERING (MANDATORY)");
    expect(instruction).toContain("[SYSTEM TOOLS PROVIDED");
    expect(instruction).toContain("get_epoin_overview");
    expect(instruction).not.toMatch(/without calling unnecessary database tools/);
  });
});
