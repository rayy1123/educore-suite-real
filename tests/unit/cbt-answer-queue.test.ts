import { expect, it, vi } from "vitest";
import { createAnswerQueue } from "@/lib/cbt-answer-queue";

it("waits for all saves and sends the latest edit after an older write", async () => {
  let release!: () => void;
  const first = new Promise<void>((resolve) => { release = resolve; });
  const save = vi.fn<(id: string, answer: string) => Promise<void>>()
    .mockReturnValueOnce(first).mockResolvedValue(undefined);
  const queue = createAnswerQueue(save);
  queue.set("a", "old");
  const draining = queue.flush();
  queue.set("a", "new");
  queue.set("b", "another");
  expect(queue.flush()).toBe(draining);
  release();
  await draining;
  expect(save.mock.calls).toEqual([["a", "old"], ["a", "new"], ["b", "another"]]);
  expect(queue.pending).toBe(0);
});

it("keeps unsaved answers available for retry after a failed save", async () => {
  const save = vi.fn<(id: string, answer: string) => Promise<void>>()
    .mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
  const queue = createAnswerQueue(save);
  queue.set("a", "answer");
  await expect(queue.flush()).rejects.toThrow("offline");
  expect(queue.pending).toBe(1);
  await queue.flush();
  expect(queue.pending).toBe(0);
});
