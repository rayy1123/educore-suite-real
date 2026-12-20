import { beforeEach, expect, it, vi } from "vitest";
import { createSupabaseMock } from "../helpers/supabase-mock";
const db = vi.hoisted(() => ({ value: null as ReturnType<typeof createSupabaseMock> | null }));
vi.mock("@/lib/db", () => ({
  get supabaseAdmin() { return db.value!.supabaseAdmin; },
  withPgTransaction: (fn: unknown) => db.value!.withPgTransaction(fn as Parameters<ReturnType<typeof createSupabaseMock>["withPgTransaction"]>[0]),
}));
import { listDutyEvents, createDutyEvent, requireActiveDutyAssignment } from "@/modules/duty/duty.service";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
const teacher: AuthenticatedContext = { userId: "u1", username: "guru", roleCode: "GURU", sessionId: "s1", teacherId: "t1", studentId: null };
beforeEach(() => { db.value = createSupabaseMock(); });

it("does not let a teacher override their own schedule scope", async () => {
  db.value!.queueResult("DutyEvent", { data: [
    { id: "mine", assignments: [{ teacherId: "t1" }] },
    { id: "other", assignments: [{ teacherId: "t2" }] },
  ], error: null });
  expect((await listDutyEvents(teacher, { teacherId: "t2" })).map((event) => event.id)).toEqual(["mine"]);
});
it("fails closed for a teacher without a staff profile", async () => {
  db.value!.queueResult("DutyEvent", { data: [{ id: "other", assignments: [{ teacherId: "t2" }] }], error: null });
  expect(await listDutyEvents({ ...teacher, teacherId: null }, {})).toEqual([]);
});
it("rejects student access to schedules and active duty", async () => {
  const student = { ...teacher, roleCode: "SISWA" as const };
  await expect(listDutyEvents(student, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(requireActiveDutyAssignment(student)).rejects.toMatchObject({ code: "FORBIDDEN" });
});
it("rejects teacher schedule creation before any database writes", async () => {
  await expect(createDutyEvent(teacher, { title: "Piket", area: "Gerbang", startsAt: "2026-12-11T00:00:00Z", endsAt: "2026-12-11T02:00:00Z", status: "ACTIVE", teacherIds: ["t1"] })).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(db.value!.calls).toHaveLength(0);
});
