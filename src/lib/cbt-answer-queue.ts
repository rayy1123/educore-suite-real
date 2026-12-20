export type AnswerSaver = (questionId: string, answer: string) => Promise<void>;

export function createAnswerQueue(save: AnswerSaver) {
  const pendingAnswers = new Map<string, string>();
  let activeFlush: Promise<void> | null = null;

  const flush = (): Promise<void> => {
    if (activeFlush) return activeFlush;
    activeFlush = (async () => {
      try {
        while (pendingAnswers.size > 0) {
          const batch = Array.from(pendingAnswers.entries());
          pendingAnswers.clear();
          try {
            await Promise.all(batch.map(([id, answer]) => save(id, answer)));
          } catch (error) {
            for (const [id, answer] of batch) {
              if (!pendingAnswers.has(id)) pendingAnswers.set(id, answer);
            }
            throw error;
          }
        }
      } catch (error) {
        activeFlush = null;
        throw error;
      }
      activeFlush = null;
    })();
    return activeFlush;
  };

  return {
    set(questionId: string, answer: string) {
      pendingAnswers.set(questionId, answer);
    },
    flush,
    get pending() {
      return pendingAnswers.size;
    },
  };
}
