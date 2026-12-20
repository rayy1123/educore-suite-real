import { describe, expect, it } from "vitest";
import {
  computeAttemptExpiresAt,
  gradeObjectiveQuestions,
  isWithinGracePeriod,
  stripQuestionAnswerKeys,
} from "@/modules/cbt/cbt.service";

describe("Phase 8 CBT Unit Tests", () => {
  describe("computeAttemptExpiresAt", () => {
    it("returns startedAt + durationMinutes when earlier than examEndAt", () => {
      const startedAt = new Date("2026-12-01T08:00:00.000Z");
      const examEndAt = new Date("2026-12-01T11:00:00.000Z");
      const expiresAt = computeAttemptExpiresAt(startedAt, 60, examEndAt);

      expect(expiresAt.toISOString()).toBe("2026-12-01T09:00:00.000Z");
    });

    it("caps expiresAt at examEndAt when duration exceeds exam window", () => {
      const startedAt = new Date("2026-12-01T10:30:00.000Z");
      const examEndAt = new Date("2026-12-01T11:00:00.000Z");
      const expiresAt = computeAttemptExpiresAt(startedAt, 60, examEndAt);

      expect(expiresAt.toISOString()).toBe("2026-12-01T11:00:00.000Z");
    });
  });

  describe("isWithinGracePeriod", () => {
    const expiresAt = new Date("2026-12-01T09:00:00.000Z");

    it("returns true before and exactly at +15s grace boundary", () => {
      expect(
        isWithinGracePeriod(new Date("2026-12-01T09:00:00.000Z"), expiresAt, 15),
      ).toBe(true);
      expect(
        isWithinGracePeriod(new Date("2026-12-01T09:00:15.000Z"), expiresAt, 15),
      ).toBe(true);
    });

    it("returns false after +15s grace boundary", () => {
      expect(
        isWithinGracePeriod(new Date("2026-12-01T09:00:15.001Z"), expiresAt, 15),
      ).toBe(false);
    });
  });

  describe("gradeObjectiveQuestions", () => {
    it("grades MULTIPLE_CHOICE and TRUE_FALSE questions and detects ESSAY", () => {
      const questions = [
        {
          id: "q-mc-1",
          type: "MULTIPLE_CHOICE" as const,
          points: 10,
          options: [
            { id: "A", text: "10", isCorrect: false },
            { id: "B", text: "20", isCorrect: true },
          ],
        },
        {
          id: "q-tf-1",
          type: "TRUE_FALSE" as const,
          points: 5,
          correctAnswer: "TRUE",
          options: [
            { id: "TRUE", text: "Benar", isCorrect: true },
            { id: "FALSE", text: "Salah", isCorrect: false },
          ],
        },
        {
          id: "q-mc-2",
          type: "MULTIPLE_CHOICE" as const,
          points: 15,
          options: [
            { id: "A", text: "X", isCorrect: true },
            { id: "B", text: "Y", isCorrect: false },
          ],
        },
        {
          id: "q-essay-1",
          type: "ESSAY" as const,
          points: 20,
        },
      ];

      const answers = [
        { questionId: "q-mc-1", selectedOptionId: "B" },
        { questionId: "q-tf-1", selectedOptionId: "FALSE" },
        // q-mc-2 unanswered
        { questionId: "q-essay-1", essayText: "Penjelasan lengkap." },
      ];

      const result = gradeObjectiveQuestions(questions, answers);

      expect(result.hasEssay).toBe(true);
      expect(result.objectiveScore).toBe(10);
      expect(result.maxObjectiveScore).toBe(30);
      expect(result.maxTotalScore).toBe(50);
      expect(result.gradedAnswers).toEqual([
        { questionId: "q-mc-1", isCorrect: true, scoreAwarded: 10 },
        { questionId: "q-tf-1", isCorrect: false, scoreAwarded: 0 },
        { questionId: "q-mc-2", isCorrect: false, scoreAwarded: 0 },
      ]);
    });

    it("returns hasEssay=false when only objective questions exist", () => {
      const result = gradeObjectiveQuestions(
        [
          {
            id: "q1",
            type: "TRUE_FALSE",
            points: 25,
            correctAnswer: "FALSE",
          },
        ],
        [{ questionId: "q1", selectedOptionId: "false" }],
      );

      expect(result.hasEssay).toBe(false);
      expect(result.objectiveScore).toBe(25);
    });
  });

  describe("stripQuestionAnswerKeys", () => {
    it("removes isCorrect from options", () => {
      const sanitized = stripQuestionAnswerKeys([
        { id: "A", text: "Opt A", isCorrect: false },
        { id: "B", text: "Opt B", isCorrect: true },
      ]);

      expect(sanitized).toEqual([
        { id: "A", text: "Opt A" },
        { id: "B", text: "Opt B" },
      ]);
      expect("isCorrect" in sanitized[0]!).toBe(false);
      expect("isCorrect" in sanitized[1]!).toBe(false);
    });
  });
});
