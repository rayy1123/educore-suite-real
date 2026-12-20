import { z } from "zod";

export const dutyEventStatusEnum = z.enum([
  "SCHEDULED",
  "ACTIVE",
  "COMPLETED",
  "CANCELLED",
]);

export const dutyEventListQuerySchema = z.object({
  status: dutyEventStatusEnum.optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  teacherId: z.string().uuid().optional(),
}).strict();

export const createDutyEventSchema = z.object({
  title: z.string().trim().min(3).max(160),
  area: z.string().trim().min(2).max(160),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  status: dutyEventStatusEnum.default("SCHEDULED"),
  notes: z.string().trim().max(1000).nullable().optional(),
  teacherIds: z.array(z.string().uuid()).min(1).max(20),
}).strict().superRefine((value, ctx) => {
  if (new Date(value.endsAt) <= new Date(value.startsAt)) {
    ctx.addIssue({ code: "custom", path: ["endsAt"], message: "Waktu selesai harus setelah waktu mulai" });
  }
});

export const updateDutyEventSchema = z.object({
  title: z.string().trim().min(3).max(160).optional(),
  area: z.string().trim().min(2).max(160).optional(),
  startsAt: z.string().datetime().optional(),
  endsAt: z.string().datetime().optional(),
  status: dutyEventStatusEnum.optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  teacherIds: z.array(z.string().uuid()).min(1).max(20).optional(),
}).strict();

export const dutyEventAssignmentSchema = z.object({
  teacherIds: z.array(z.string().uuid()).min(1).max(20),
}).strict();

export type DutyEventListQuery = z.infer<typeof dutyEventListQuerySchema>;
export type CreateDutyEventInput = z.infer<typeof createDutyEventSchema>;
export type UpdateDutyEventInput = z.infer<typeof updateDutyEventSchema>;
