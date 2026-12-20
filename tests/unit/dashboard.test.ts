import { describe, expect, it } from "vitest";
import { computeNetScoreAndTier } from "@/modules/dashboard/dashboard.service";

describe("Phase 3 Dashboard Unit Tests — computeNetScoreAndTier", () => {
  it.each([
    { achievement: 0, violation: 100, expectedScore: -100, expectedTier: "SP_3" },
    { achievement: 0, violation: 70, expectedScore: -70, expectedTier: "SP_3" },
    { achievement: 0, violation: 69, expectedScore: -69, expectedTier: "SP_2" },
    { achievement: 0, violation: 40, expectedScore: -40, expectedTier: "SP_2" },
    { achievement: 0, violation: 39, expectedScore: -39, expectedTier: "SP_1" },
    { achievement: 0, violation: 20, expectedScore: -20, expectedTier: "SP_1" },
    { achievement: 0, violation: 19, expectedScore: -19, expectedTier: "NORMAL" },
    { achievement: 0, violation: 0, expectedScore: 0, expectedTier: "NORMAL" },
    { achievement: 49, violation: 0, expectedScore: 49, expectedTier: "NORMAL" },
    { achievement: 50, violation: 0, expectedScore: 50, expectedTier: "TELADAN" },
    { achievement: 100, violation: 0, expectedScore: 100, expectedTier: "TELADAN" },
  ])(
    "computes netScore=$expectedScore and guidanceTier=$expectedTier for achievement=$achievement, violation=$violation",
    ({ achievement, violation, expectedScore, expectedTier }) => {
      const result = computeNetScoreAndTier(achievement, violation);
      expect(result.netScore).toBe(expectedScore);
      expect(result.guidanceTier).toBe(expectedTier);
    },
  );

  it("clamps scores above +100 to +100 (TELADAN)", () => {
    const result = computeNetScoreAndTier(150, 10);
    expect(result).toEqual({ netScore: 100, guidanceTier: "TELADAN" });
  });

  it("clamps scores below -100 to -100 (SP_3)", () => {
    const result = computeNetScoreAndTier(10, 150);
    expect(result).toEqual({ netScore: -100, guidanceTier: "SP_3" });
  });
});
