import { invalidatePointCategoriesCache } from "@/lib/cache/school-metadata-cache";
import React from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import type { PoolClient } from "pg";
import type {
  ApprovalStatus,
  GuidanceTier,
  PointType,
  RoleCode,
  SanctionStatus,
} from "@/lib/enums";
import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import { recordAuditLog } from "@/modules/auth/audit.service";
import {
  assertStudentAccess,
  type AuthenticatedContext,
} from "@/modules/auth/rbac.guard";
import {
  computeNetScoreAndTier,
  type EpoinScoreSummary,
} from "@/modules/dashboard/dashboard.service";
import { EpoinSummaryPdfDocument } from "@/modules/epoin/epoin-pdf";
import type {
  ApprovePointRecordInput,
  CreateAppealInput,
  CreatePointCategoryInput,
  CreatePointRecordInput,
  LeaderboardQuery,
  PointCategoryListQuery,
  PointRecordListQuery,
  ReviewAppealInput,
  SanctionListQuery,
  UpdateSanctionInput,
} from "@/lib/validators/epoin";

const TIER_SEVERITY: Record<GuidanceTier, number> = {
  TELADAN: 0,
  NORMAL: 1,
  SP_1: 2,
  SP_2: 3,
  SP_3: 4,
};

const SP_TIERS = new Set<GuidanceTier>(["SP_1", "SP_2", "SP_3"]);

interface RawActorUser {
  id: string;
  username: string;
  roleCode?: string | null;
  teacherStaff?: { fullName: string } | Array<{ fullName: string }> | null;
  student?: { fullName: string } | Array<{ fullName: string }> | null;
}

function resolveActorDisplayName(user: RawActorUser): string {
  const teacher = user.teacherStaff
    ? Array.isArray(user.teacherStaff)
      ? (user.teacherStaff[0] ?? null)
      : user.teacherStaff
    : null;
  if (teacher?.fullName) return teacher.fullName;

  const student = user.student
    ? Array.isArray(user.student)
      ? (user.student[0] ?? null)
      : user.student
    : null;
  if (student?.fullName) return student.fullName;

  if (user.roleCode === "ADMIN") return "Administrator";
  return user.username;
}

function formatActorUser(user: RawActorUser | null | undefined) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    ...(user.roleCode !== undefined ? { roleCode: user.roleCode } : {}),
    displayName: resolveActorDisplayName(user),
  };
}

/**
 * Determine initial ApprovalStatus based on actor's RoleCode.
 * Semua GURU, WAKIL_KEPALA_SEKOLAH, & ADMIN -> APPROVED langsung (siswa dapat banding ke Wakabid Kesiswaan);
 * PEMBINA_ESKUL -> PENDING.
 */
export function getInitialApprovalStatus(roleCode: RoleCode): ApprovalStatus {
  if (
    roleCode === "GURU" ||
    roleCode === "WAKIL_KEPALA_SEKOLAH" ||
    roleCode === "ADMIN"
  ) {
    return "APPROVED";
  }
  return "PENDING";
}

/**
 * Check whether transitioning from previousTier to nextTier worsens into SP_1/SP_2/SP_3.
 */
export function isSpEscalation(
  previousTier: GuidanceTier,
  nextTier: GuidanceTier,
): boolean {
  if (!SP_TIERS.has(nextTier)) {
    return false;
  }
  return TIER_SEVERITY[nextTier] > TIER_SEVERITY[previousTier];
}

function summarizePointRecords(
  records: Array<{ type: "ACHIEVEMENT" | "VIOLATION"; pointsSnapshot: number }>,
): EpoinScoreSummary & { achievementTotal: number; violationTotal: number } {
  let achievementTotal = 0;
  let violationTotal = 0;

  for (const rec of records) {
    if (rec.type === "ACHIEVEMENT") {
      achievementTotal += rec.pointsSnapshot;
    } else {
      violationTotal += rec.pointsSnapshot;
    }
  }

  const { netScore, guidanceTier } = computeNetScoreAndTier(
    achievementTotal,
    violationTotal,
  );

  return { netScore, guidanceTier, achievementTotal, violationTotal };
}

async function computeStudentAcademicYearSummary(
  client: PoolClient,
  studentId: string,
  academicYearId: string,
) {
  const res = await client.query<{
    type: "ACHIEVEMENT" | "VIOLATION";
    pointsSnapshot: number;
  }>(
    `SELECT "type", "pointsSnapshot"
     FROM "PointRecord"
     WHERE "studentId" = $1 AND "academicYearId" = $2 AND "status" = 'APPROVED'`,
    [studentId, academicYearId],
  );

  return summarizePointRecords(res.rows);
}

async function handleSpEscalationAndNotifications(
  client: PoolClient,
  params: {
    studentId: string;
    studentName: string;
    studentUserId: string;
    academicYearId: string;
    previousTier: GuidanceTier;
    nextSummary: EpoinScoreSummary;
  },
) {
  if (!isSpEscalation(params.previousTier, params.nextSummary.guidanceTier)) {
    return null;
  }

  const sanctionRes = await client.query<{
    id: string;
    tier: GuidanceTier;
  }>(
    `INSERT INTO "SanctionCase" ("studentId", "academicYearId", "tier", "netScoreAtTrigger", "status")
     VALUES ($1, $2, $3, $4, 'OPEN')
     RETURNING id, tier`,
    [
      params.studentId,
      params.academicYearId,
      params.nextSummary.guidanceTier,
      params.nextSummary.netScore,
    ],
  );
  const sanctionCase = sanctionRes.rows[0]!;

  // Find homeroom teacher & Wakil users for notification dispatch
  const [homeroomRes, piketRes] = await Promise.all([
    client.query<{ userId: string }>(
      `SELECT ts."userId"
       FROM "ClassEnrollment" ce
       JOIN "ClassRoom" cr ON cr.id = ce."classRoomId"
       JOIN "TeacherStaff" ts ON ts.id = cr."homeroomTeacherId"
       WHERE ce."studentId" = $1 AND ce."academicYearId" = $2 AND ce."isActive" = true
       LIMIT 1`,
      [params.studentId, params.academicYearId],
    ),
    client.query<{ id: string }>(
      `SELECT id FROM "User" WHERE "roleCode" = 'WAKIL_KEPALA_SEKOLAH' AND "isActive" = true AND "deletedAt" IS NULL`,
    ),
  ]);

  const recipientUserIds = new Set<string>([params.studentUserId]);
  const homeroomUserId = homeroomRes.rows[0]?.userId;
  if (homeroomUserId) {
    recipientUserIds.add(homeroomUserId);
  }
  for (const u of piketRes.rows) {
    recipientUserIds.add(u.id);
  }

  const tierLabel = params.nextSummary.guidanceTier.replace("_", " ");
  const title = `Eskalasi Pembinaan ${tierLabel}`;
  const message = `${params.studentName} mencapai status ${tierLabel} (Skor E-Poin: ${params.nextSummary.netScore}).`;

  for (const userId of recipientUserIds) {
    await client.query(
      `INSERT INTO "Notification" ("userId", "module", "title", "message", "actionUrl")
       VALUES ($1, 'EPOIN', $2, $3, '/epoin')`,
      [userId, title, message],
    );
  }

  return sanctionCase;
}

export async function listCategories(query: PointCategoryListQuery) {
  let catQuery = supabaseAdmin
    .from("PointCategory")
    .select("id, code, name, type, points, description, isActive, createdAt, updatedAt")
    .is("deletedAt", null);

  if (query.type) {
    catQuery = catQuery.eq("type", query.type);
  }
  if (query.isActive !== undefined) {
    catQuery = catQuery.eq("isActive", query.isActive);
  }
  if (query.search) {
    catQuery = catQuery.or(
      `code.ilike.%${query.search}%,name.ilike.%${query.search}%`,
    );
  }

  const { data, error } = await catQuery
    .order("type", { ascending: true })
    .order("points", { ascending: false })
    .order("name", { ascending: true });

  if (error) throw error;
  return data ?? [];
}

export async function createCategory(
  auth: AuthenticatedContext,
  input: CreatePointCategoryInput,
  ipAddress: string | null,
) {
  if (auth.roleCode !== "ADMIN" && auth.roleCode !== "WAKIL_KEPALA_SEKOLAH") {
    throw new AppError(
      "FORBIDDEN",
      "Hanya ADMIN atau Wakil Kepala Sekolah yang dapat mengelola kategori poin",
    );
  }

  const { data: existing, error: existErr } = await supabaseAdmin
    .from("PointCategory")
    .select("id")
    .eq("code", input.code)
    .maybeSingle();

  if (existErr) throw existErr;

  let category;
  if (existing) {
    const { data, error } = await supabaseAdmin
      .from("PointCategory")
      .update({
        name: input.name,
        type: input.type,
        points: input.points,
        description: input.description ?? null,
        isActive: input.isActive,
        deletedAt: null,
      })
      .eq("id", existing.id)
      .select()
      .single();
    if (error || !data) throw error ?? new Error("Failed to update category");
    category = data;
  } else {
    const { data, error } = await supabaseAdmin
      .from("PointCategory")
      .insert({
        code: input.code,
        name: input.name,
        type: input.type,
        points: input.points,
        description: input.description ?? null,
        isActive: input.isActive,
      })
      .select()
      .single();
    if (error || !data) throw error ?? new Error("Failed to create category");
    category = data;
  }

  await recordAuditLog({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "EPOIN",
    action: existing ? "UPDATE_POINT_CATEGORY" : "CREATE_POINT_CATEGORY",
    entityType: "PointCategory",
    entityId: category.id,
    newValues: {
      code: category.code,
      name: category.name,
      type: category.type,
      points: category.points,
    },
    ipAddress,
  });

  invalidatePointCategoriesCache();

  return category;
}

export async function listRecords(
  auth: AuthenticatedContext,
  query: PointRecordListQuery,
) {
  if (auth.roleCode === "SISWA" && !auth.studentId) {
    throw new AppError("FORBIDDEN", "Profil siswa tidak ditemukan");
  }

  const scopedStudentId =
    auth.roleCode === "SISWA" ? (auth.studentId as string) : query.studentId;

  const skip = (query.page - 1) * query.limit;

  let recordsQuery = supabaseAdmin
    .from("PointRecord")
    .select(
      `
      id,
      studentId,
      categoryId,
      academicYearId,
      semesterId,
      type,
      pointsSnapshot,
      occurredAt,
      notes,
      evidenceUrl,
      status,
      approvedAt,
      createdAt,
      student:Student(
        id,
        nis,
        fullName,
        enrollments:ClassEnrollment(
          isActive,
          classRoom:ClassRoom(id, name)
        )
      ),
      category:PointCategory(id, code, name, type, points),
      semester:Semester(id, number, name),
      recordedByUser:User!PointRecord_recordedByUserId_fkey(
        id,
        username,
        roleCode,
        teacherStaff:TeacherStaff(fullName),
        student:Student(fullName)
      ),
      approvedByUser:User!PointRecord_approvedByUserId_fkey(
        id,
        username,
        roleCode,
        teacherStaff:TeacherStaff(fullName),
        student:Student(fullName)
      )
    `,
      { count: "exact" },
    );

  if (scopedStudentId) {
    recordsQuery = recordsQuery.eq("studentId", scopedStudentId);
  }
  if (query.status) {
    recordsQuery = recordsQuery.eq("status", query.status);
  }
  if (query.type) {
    recordsQuery = recordsQuery.eq("type", query.type);
  }
  if (query.semesterId) {
    recordsQuery = recordsQuery.eq("semesterId", query.semesterId);
  }
  if (query.search) {
    const s = query.search;
    const [stuRes, catRes] = await Promise.all([
      supabaseAdmin
        .from("Student")
        .select("id")
        .or(`fullName.ilike.%${s}%,nis.ilike.%${s}%`),
      supabaseAdmin
        .from("PointCategory")
        .select("id")
        .or(`name.ilike.%${s}%,code.ilike.%${s}%`),
    ]);
    if (stuRes.error) throw stuRes.error;
    if (catRes.error) throw catRes.error;

    const stuIds = (stuRes.data ?? []).map((x) => x.id);
    const catIds = (catRes.data ?? []).map((x) => x.id);
    const orParts = [`notes.ilike.%${s}%`];
    if (stuIds.length > 0) orParts.push(`studentId.in.(${stuIds.join(",")})`);
    if (catIds.length > 0) orParts.push(`categoryId.in.(${catIds.join(",")})`);
    recordsQuery = recordsQuery.or(orParts.join(","));
  }

  const { data, count, error } = await recordsQuery
    .order(query.sortBy, { ascending: query.sortOrder === "asc" })
    .range(skip, skip + query.limit - 1);

  if (error) throw error;

  const items = (data ?? []).map((row) => {
    const stu = row.student as unknown as {
      id: string;
      nis: string;
      fullName: string;
      enrollments?: Array<{
        isActive: boolean;
        classRoom: { id: string; name: string };
      }>;
    };
    const recordedByUser = formatActorUser(
      row.recordedByUser as unknown as RawActorUser | null | undefined,
    );
    const approvedByUser = formatActorUser(
      row.approvedByUser as unknown as RawActorUser | null | undefined,
    );
    return {
      ...row,
      recordedByUser,
      approvedByUser,
      student: {
        id: stu.id,
        nis: stu.nis,
        fullName: stu.fullName,
        enrollments: (stu.enrollments ?? [])
          .filter((e) => e.isActive)
          .slice(0, 1)
          .map((e) => ({ classRoom: e.classRoom })),
      },
    };
  });

  const total = count ?? 0;

  return {
    items,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

export async function createRecord(
  auth: AuthenticatedContext,
  input: CreatePointRecordInput,
  ipAddress: string | null,
) {
  const [studentRes, categoryRes, activeSemesterRes] = await Promise.all([
    supabaseAdmin
      .from("Student")
      .select("id, userId, nis, fullName")
      .eq("id", input.studentId)
      .is("deletedAt", null)
      .maybeSingle(),
    supabaseAdmin
      .from("PointCategory")
      .select("id, code, name, type, points")
      .eq("id", input.categoryId)
      .eq("isActive", true)
      .is("deletedAt", null)
      .maybeSingle(),
    supabaseAdmin
      .from("Semester")
      .select("id, academicYearId")
      .eq("isActive", true)
      .limit(1)
      .maybeSingle(),
  ]);

  if (studentRes.error) throw studentRes.error;
  if (categoryRes.error) throw categoryRes.error;
  if (activeSemesterRes.error) throw activeSemesterRes.error;

  const student = studentRes.data;
  const category = categoryRes.data;
  const activeSemester = activeSemesterRes.data;

  if (!student) {
    throw new AppError("NOT_FOUND", "Data siswa tidak ditemukan");
  }
  if (!category) {
    throw new AppError("NOT_FOUND", "Kategori poin tidak ditemukan atau nonaktif");
  }
  if (!activeSemester) {
    throw new AppError("VALIDATION_ERROR", "Semester aktif belum dikonfigurasi");
  }

  if (auth.roleCode === "PEMBINA_ESKUL" && category.type !== "ACHIEVEMENT") {
    throw new AppError(
      "FORBIDDEN",
      "Pembina Eskul hanya dapat mencatat poin prestasi",
    );
  }

  const initialStatus = getInitialApprovalStatus(auth.roleCode);
  const occurredAt = input.occurredAt ? new Date(input.occurredAt) : new Date();
  const now = new Date();

  const txResult = await withPgTransaction(async (client) => {
    const previousSummary =
      initialStatus === "APPROVED"
        ? await computeStudentAcademicYearSummary(
            client,
            student.id,
            activeSemester.academicYearId,
          )
        : null;

    const recRes = await client.query<{ id: string }>(
      `INSERT INTO "PointRecord" (
         "studentId", "categoryId", "academicYearId", "semesterId",
         "type", "pointsSnapshot", "occurredAt", "notes", "evidenceUrl",
         "recordedByUserId", "status", "approvedByUserId", "approvedAt"
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING id`,
      [
        student.id,
        category.id,
        activeSemester.academicYearId,
        activeSemester.id,
        category.type,
        category.points,
        occurredAt,
        input.notes ?? null,
        input.evidenceUrl ? input.evidenceUrl : null,
        auth.userId,
        initialStatus,
        initialStatus === "APPROVED" ? auth.userId : null,
        initialStatus === "APPROVED" ? now : null,
      ],
    );
    const recordId = recRes.rows[0]!.id;

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'EPOIN', 'CREATE_POINT_RECORD', 'PointRecord', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        recordId,
        JSON.stringify({
          studentId: student.id,
          categoryCode: category.code,
          type: category.type,
          pointsSnapshot: category.points,
          status: initialStatus,
        }),
        ipAddress,
      ],
    );

    let sanctionTriggered: { id: string; tier: GuidanceTier } | null = null;
    let epoinSummary: EpoinScoreSummary | null = null;

    if (initialStatus === "PENDING") {
      const piketRes = await client.query<{ id: string }>(
        `SELECT id FROM "User" WHERE "roleCode" = 'WAKIL_KEPALA_SEKOLAH' AND "isActive" = true AND "deletedAt" IS NULL`,
      );
      const message = `${auth.username} mencatat ${category.name} (${category.type === "ACHIEVEMENT" ? "+" : "-"}${category.points}) untuk ${student.fullName}.`;
      for (const u of piketRes.rows) {
        await client.query(
          `INSERT INTO "Notification" ("userId", "module", "title", "message", "actionUrl")
           VALUES ($1, 'EPOIN', 'Antrean Persetujuan E-Poin', $2, '/epoin')`,
          [u.id, message],
        );
      }
    } else if (previousSummary) {
      const nextSummary = await computeStudentAcademicYearSummary(
        client,
        student.id,
        activeSemester.academicYearId,
      );
      epoinSummary = {
        netScore: nextSummary.netScore,
        guidanceTier: nextSummary.guidanceTier,
      };
      const sanction = await handleSpEscalationAndNotifications(client, {
        studentId: student.id,
        studentName: student.fullName,
        studentUserId: student.userId,
        academicYearId: activeSemester.academicYearId,
        previousTier: previousSummary.guidanceTier,
        nextSummary,
      });
      if (sanction) {
        sanctionTriggered = { id: sanction.id, tier: sanction.tier };
      }

      const signLabel = category.type === "ACHIEVEMENT" ? "+" : "-";
      await client.query(
        `INSERT INTO "Notification" ("userId", "module", "title", "message", "actionUrl")
         VALUES ($1, 'EPOIN', 'Catatan E-Poin Baru', $2, '/epoin')`,
        [
          student.userId,
          `${auth.username} mencatat ${category.name} (${signLabel}${category.points} poin). Jika penilaian tidak relevan, Anda dapat mengajukan banding melalui menu E-Poin untuk ditinjau Wakabid Kesiswaan.`,
        ],
      );
    }

    return { recordId, epoinSummary, sanctionTriggered };
  });

  const { data: record, error: fetchErr } = await supabaseAdmin
    .from("PointRecord")
    .select(
      "*, student:Student(id, nis, fullName), category:PointCategory(id, code, name, type, points)",
    )
    .eq("id", txResult.recordId)
    .single();

  if (fetchErr || !record) {
    throw fetchErr ?? new Error("Failed to fetch created point record");
  }

  return {
    record,
    epoinSummary: txResult.epoinSummary,
    sanctionTriggered: txResult.sanctionTriggered,
  };
}

export async function approveRecord(
  auth: AuthenticatedContext,
  id: string,
  input: ApprovePointRecordInput,
  ipAddress: string | null,
) {
  const { data: existing, error: existErr } = await supabaseAdmin
    .from("PointRecord")
    .select(
      "*, student:Student(id, userId, nis, fullName), category:PointCategory(id, code, name)",
    )
    .eq("id", id)
    .maybeSingle();

  if (existErr) throw existErr;

  if (!existing) {
    throw new AppError("NOT_FOUND", "Catatan poin tidak ditemukan");
  }

  if (existing.status !== "PENDING") {
    throw new AppError("CONFLICT", "Catatan poin sudah diproses sebelumnya");
  }

  const existingStudent = existing.student as unknown as {
    id: string;
    userId: string;
    nis: string;
    fullName: string;
  };
  const now = new Date();

  const txResult = await withPgTransaction(async (client) => {
    const previousSummary =
      input.status === "APPROVED"
        ? await computeStudentAcademicYearSummary(
            client,
            existing.studentId,
            existing.academicYearId,
          )
        : null;

    await client.query(
      `UPDATE "PointRecord"
       SET "status" = $1, "approvedByUserId" = $2, "approvedAt" = $3
       WHERE id = $4`,
      [input.status, auth.userId, now, id],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "oldValues", "newValues", "ipAddress")
       VALUES ($1, $2, 'EPOIN', $3, 'PointRecord', $4, $5::jsonb, $6::jsonb, $7)`,
      [
        auth.userId,
        auth.roleCode,
        input.status === "APPROVED"
          ? "APPROVE_POINT_RECORD"
          : "REJECT_POINT_RECORD",
        id,
        JSON.stringify({ status: existing.status }),
        JSON.stringify({ status: input.status }),
        ipAddress,
      ],
    );

    let sanctionTriggered: { id: string; tier: GuidanceTier } | null = null;
    let epoinSummary: EpoinScoreSummary | null = null;

    if (input.status === "APPROVED" && previousSummary) {
      const nextSummary = await computeStudentAcademicYearSummary(
        client,
        existing.studentId,
        existing.academicYearId,
      );
      epoinSummary = {
        netScore: nextSummary.netScore,
        guidanceTier: nextSummary.guidanceTier,
      };
      const sanction = await handleSpEscalationAndNotifications(client, {
        studentId: existing.studentId,
        studentName: existingStudent.fullName,
        studentUserId: existingStudent.userId,
        academicYearId: existing.academicYearId,
        previousTier: previousSummary.guidanceTier,
        nextSummary,
      });
      if (sanction) {
        sanctionTriggered = { id: sanction.id, tier: sanction.tier };
      }

      const existingCategory = existing.category as unknown as {
        name?: string;
      } | null;
      const signLabel = existing.type === "ACHIEVEMENT" ? "+" : "-";
      if (existingStudent?.userId) {
        await client.query(
          `INSERT INTO "Notification" ("userId", "module", "title", "message", "actionUrl")
           VALUES ($1, 'EPOIN', 'Catatan E-Poin Disetujui', $2, '/epoin')`,
          [
            existingStudent.userId,
            `Catatan ${existingCategory?.name ?? "E-Poin"} (${signLabel}${existing.pointsSnapshot} poin) telah disetujui. Jika penilaian tidak relevan, Anda dapat mengajukan banding melalui menu E-Poin untuk ditinjau Wakabid Kesiswaan.`,
          ],
        );
      }
    }

    return { epoinSummary, sanctionTriggered };
  });

  const { data: updated, error: fetchErr } = await supabaseAdmin
    .from("PointRecord")
    .select(
      "*, student:Student(id, nis, fullName), category:PointCategory(id, code, name, type, points)",
    )
    .eq("id", id)
    .single();

  if (fetchErr || !updated) {
    throw fetchErr ?? new Error("Failed to fetch updated point record");
  }

  return {
    record: updated,
    epoinSummary: txResult.epoinSummary,
    sanctionTriggered: txResult.sanctionTriggered,
  };
}

export async function getStudentEpoinSummary(
  auth: AuthenticatedContext,
  studentId: string,
) {
  assertStudentAccess(auth, studentId);

  const [studentRes, activeSemesterRes] = await Promise.all([
    supabaseAdmin
      .from("Student")
      .select(
        "id, nis, fullName, enrollments:ClassEnrollment(isActive, classRoom:ClassRoom(id, name))",
      )
      .eq("id", studentId)
      .is("deletedAt", null)
      .maybeSingle(),
    supabaseAdmin
      .from("Semester")
      .select("id, academicYearId")
      .eq("isActive", true)
      .limit(1)
      .maybeSingle(),
  ]);

  if (studentRes.error) throw studentRes.error;
  if (activeSemesterRes.error) throw activeSemesterRes.error;

  const student = studentRes.data;
  const activeSemester = activeSemesterRes.data;

  if (!student) {
    throw new AppError("NOT_FOUND", "Data siswa tidak ditemukan");
  }

  let approvedQuery = supabaseAdmin
    .from("PointRecord")
    .select("type, pointsSnapshot")
    .eq("studentId", studentId)
    .eq("status", "APPROVED");

  let sanctionsQuery = supabaseAdmin
    .from("SanctionCase")
    .select(
      "id, tier, netScoreAtTrigger, status, guidanceNotes, letterId, createdAt",
    )
    .eq("studentId", studentId)
    .in("status", ["OPEN", "IN_GUIDANCE"])
    .order("createdAt", { ascending: false });

  if (activeSemester) {
    approvedQuery = approvedQuery.eq(
      "academicYearId",
      activeSemester.academicYearId,
    );
    sanctionsQuery = sanctionsQuery.eq(
      "academicYearId",
      activeSemester.academicYearId,
    );
  }

  const [approvedRes, activeSanctionsRes] = await Promise.all([
    approvedQuery,
    sanctionsQuery,
  ]);

  if (approvedRes.error) throw approvedRes.error;
  if (activeSanctionsRes.error) throw activeSanctionsRes.error;

  const summary = summarizePointRecords(
    (approvedRes.data ?? []) as Array<{
      type: "ACHIEVEMENT" | "VIOLATION";
      pointsSnapshot: number;
    }>,
  );

  const enrollments = (
    (student.enrollments ?? []) as unknown as Array<{
      isActive: boolean;
      classRoom: { id: string; name: string };
    }>
  ).filter((e) => e.isActive);

  return {
    student: {
      id: student.id,
      nis: student.nis,
      fullName: student.fullName,
      className: enrollments[0]?.classRoom.name ?? null,
    },
    netScore: summary.netScore,
    achievementTotal: summary.achievementTotal,
    violationTotal: summary.violationTotal,
    guidanceTier: summary.guidanceTier,
    activeSanctions: activeSanctionsRes.data ?? [],
  };
}

export async function getStudentEpoinPdfBuffer(
  auth: AuthenticatedContext,
  studentId: string,
  ipAddress: string | null = null,
): Promise<{ buffer: Buffer; filename: string }> {
  assertStudentAccess(auth, studentId);

  const [studentRes, activeSemesterRes, schoolSettingRes] = await Promise.all([
    supabaseAdmin
      .from("Student")
      .select(
        "id, nis, fullName, enrollments:ClassEnrollment(isActive, classRoom:ClassRoom(id, name))",
      )
      .eq("id", studentId)
      .is("deletedAt", null)
      .maybeSingle(),
    supabaseAdmin
      .from("Semester")
      .select("id, academicYearId, academicYear:AcademicYear(name)")
      .eq("isActive", true)
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from("SchoolSetting")
      .select("schoolName, address")
      .eq("id", "default")
      .maybeSingle(),
  ]);

  if (studentRes.error) throw studentRes.error;
  if (activeSemesterRes.error) throw activeSemesterRes.error;
  if (schoolSettingRes.error) throw schoolSettingRes.error;

  const student = studentRes.data;
  const activeSemester = activeSemesterRes.data;
  const schoolSetting = schoolSettingRes.data;

  if (!student) {
    throw new AppError("NOT_FOUND", "Data siswa tidak ditemukan");
  }

  let approvedQuery = supabaseAdmin
    .from("PointRecord")
    .select(
      `
      id,
      type,
      pointsSnapshot,
      occurredAt,
      notes,
      category:PointCategory(code, name),
      recordedByUser:User!PointRecord_recordedByUserId_fkey(
        id,
        username,
        roleCode,
        teacherStaff:TeacherStaff(fullName),
        student:Student(fullName)
      )
    `,
    )
    .eq("studentId", studentId)
    .eq("status", "APPROVED")
    .order("occurredAt", { ascending: false });

  let sanctionsQuery = supabaseAdmin
    .from("SanctionCase")
    .select("id, tier, netScoreAtTrigger, status, guidanceNotes, createdAt")
    .eq("studentId", studentId)
    .in("status", ["OPEN", "IN_GUIDANCE"])
    .order("createdAt", { ascending: false });

  if (activeSemester) {
    approvedQuery = approvedQuery.eq(
      "academicYearId",
      activeSemester.academicYearId,
    );
    sanctionsQuery = sanctionsQuery.eq(
      "academicYearId",
      activeSemester.academicYearId,
    );
  }

  const [approvedRes, activeSanctionsRes] = await Promise.all([
    approvedQuery,
    sanctionsQuery,
  ]);

  if (approvedRes.error) throw approvedRes.error;
  if (activeSanctionsRes.error) throw activeSanctionsRes.error;

  const rawRecords = (approvedRes.data ?? []) as unknown as Array<{
    id: string;
    type: PointType;
    pointsSnapshot: number;
    occurredAt: string;
    notes: string | null;
    category:
      | { code: string; name: string }
      | Array<{ code: string; name: string }>
      | null;
    recordedByUser: RawActorUser | Array<RawActorUser> | null;
  }>;

  const summary = summarizePointRecords(
    rawRecords.map((r) => ({
      type: r.type,
      pointsSnapshot: r.pointsSnapshot,
    })),
  );

  const enrollments = (
    (student.enrollments ?? []) as unknown as Array<{
      isActive: boolean;
      classRoom: { id: string; name: string };
    }>
  ).filter((e) => e.isActive);

  const className = enrollments[0]?.classRoom.name ?? null;
  const academicYearRel = activeSemester?.academicYear as unknown as
    | { name: string }
    | Array<{ name: string }>
    | null
    | undefined;
  const academicYearName = Array.isArray(academicYearRel)
    ? (academicYearRel[0]?.name ?? null)
    : (academicYearRel?.name ?? null);

  const records = rawRecords.map((rec) => {
    const categoryObj = Array.isArray(rec.category)
      ? (rec.category[0] ?? null)
      : rec.category;
    const actorObj = Array.isArray(rec.recordedByUser)
      ? (rec.recordedByUser[0] ?? null)
      : rec.recordedByUser;
    const formattedActor = formatActorUser(actorObj);
    return {
      id: rec.id,
      occurredAt: rec.occurredAt,
      type: rec.type,
      pointsSnapshot: rec.pointsSnapshot,
      categoryCode: categoryObj?.code ?? "-",
      categoryName: categoryObj?.name ?? "-",
      notes: rec.notes,
      recordedByName:
        formattedActor?.displayName ?? formattedActor?.username ?? "-",
    };
  });

  const activeSanctions = (
    (activeSanctionsRes.data ?? []) as Array<{
      id: string;
      tier: GuidanceTier;
      netScoreAtTrigger: number;
      status: SanctionStatus;
      guidanceNotes: string | null;
      createdAt: string;
    }>
  ).map((sc) => ({
    id: sc.id,
    tier: sc.tier,
    netScoreAtTrigger: sc.netScoreAtTrigger,
    status: sc.status,
    guidanceNotes: sc.guidanceNotes,
    createdAt: sc.createdAt,
  }));

  const docElement = React.createElement(EpoinSummaryPdfDocument, {
    schoolName: schoolSetting?.schoolName ?? "SMK Nusantara Jakarta",
    schoolAddress: schoolSetting?.address ?? null,
    academicYearName,
    printedAt: new Date().toISOString(),
    student: {
      fullName: student.fullName,
      nis: student.nis,
      className,
    },
    netScore: summary.netScore,
    guidanceTier: summary.guidanceTier,
    achievementTotal: summary.achievementTotal,
    violationTotal: summary.violationTotal,
    activeSanctions,
    records,
  });

  const pdfBuffer = await renderToBuffer(
    docElement as Parameters<typeof renderToBuffer>[0],
  );

  await recordAuditLog({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "EPOIN",
    action: "EXPORT_EPOIN_PDF",
    entityType: "Student",
    entityId: studentId,
    newValues: {
      nis: student.nis,
      netScore: summary.netScore,
      guidanceTier: summary.guidanceTier,
      recordCount: records.length,
    },
    ipAddress,
  });

  return {
    buffer: Buffer.from(pdfBuffer),
    filename: `rapor-poin-${student.nis}.pdf`,
  };
}

export async function listSanctions(
  auth: AuthenticatedContext,
  query: SanctionListQuery,
) {
  if (auth.roleCode === "SISWA" && !auth.studentId) {
    throw new AppError("FORBIDDEN", "Profil siswa tidak ditemukan");
  }

  const scopedStudentId =
    auth.roleCode === "SISWA" ? (auth.studentId as string) : query.studentId;

  const skip = (query.page - 1) * query.limit;

  let sanctionsQuery = supabaseAdmin
    .from("SanctionCase")
    .select(
      `
      id,
      studentId,
      academicYearId,
      tier,
      netScoreAtTrigger,
      status,
      guidanceNotes,
      letterId,
      resolvedAt,
      createdAt,
      updatedAt,
      student:Student(
        id,
        nis,
        fullName,
        enrollments:ClassEnrollment(
          isActive,
          classRoom:ClassRoom(id, name)
        )
      ),
      handlerUser:User!SanctionCase_handlerUserId_fkey(id, username, roleCode),
      letter:Letter(id, referenceNumber, subject)
    `,
      { count: "exact" },
    );

  if (scopedStudentId) {
    sanctionsQuery = sanctionsQuery.eq("studentId", scopedStudentId);
  }
  if (query.status) {
    sanctionsQuery = sanctionsQuery.eq("status", query.status);
  }
  if (query.tier) {
    sanctionsQuery = sanctionsQuery.eq("tier", query.tier);
  }
  if (query.academicYearId) {
    sanctionsQuery = sanctionsQuery.eq("academicYearId", query.academicYearId);
  }

  const { data, count, error } = await sanctionsQuery
    .order("createdAt", { ascending: false })
    .range(skip, skip + query.limit - 1);

  if (error) throw error;

  const items = (data ?? []).map((row) => {
    const stu = row.student as unknown as {
      id: string;
      nis: string;
      fullName: string;
      enrollments?: Array<{
        isActive: boolean;
        classRoom: { id: string; name: string };
      }>;
    };
    return {
      ...row,
      student: {
        id: stu.id,
        nis: stu.nis,
        fullName: stu.fullName,
        enrollments: (stu.enrollments ?? [])
          .filter((e) => e.isActive)
          .slice(0, 1)
          .map((e) => ({ classRoom: e.classRoom })),
      },
    };
  });

  const total = count ?? 0;

  return {
    items,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

export async function updateSanction(
  auth: AuthenticatedContext,
  id: string,
  input: UpdateSanctionInput,
  ipAddress: string | null,
) {
  const { data: existing, error: existErr } = await supabaseAdmin
    .from("SanctionCase")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (existErr) throw existErr;

  if (!existing) {
    throw new AppError("NOT_FOUND", "Kasus sanksi tidak ditemukan");
  }

  const nextStatus = input.status ?? existing.status;
  const resolvedAt =
    nextStatus === "RESOLVED"
      ? existing.resolvedAt ?? new Date().toISOString()
      : input.status
        ? null
        : existing.resolvedAt;

  const { data: updated, error: updateErr } = await supabaseAdmin
    .from("SanctionCase")
    .update({
      status: nextStatus,
      guidanceNotes:
        input.guidanceNotes !== undefined
          ? input.guidanceNotes
          : existing.guidanceNotes,
      letterId:
        input.letterId !== undefined ? input.letterId : existing.letterId,
      handlerUserId: auth.userId,
      resolvedAt,
    })
    .eq("id", id)
    .select(
      "*, student:Student(id, nis, fullName), handlerUser:User!SanctionCase_handlerUserId_fkey(id, username)",
    )
    .single();

  if (updateErr || !updated) {
    throw updateErr ?? new Error("Failed to update sanction case");
  }

  await recordAuditLog({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "EPOIN",
    action: "UPDATE_SANCTION_CASE",
    entityType: "SanctionCase",
    entityId: id,
    oldValues: {
      status: existing.status,
      guidanceNotes: existing.guidanceNotes,
      letterId: existing.letterId,
    },
    newValues: {
      status: updated.status,
      guidanceNotes: updated.guidanceNotes,
      letterId: updated.letterId,
    },
    ipAddress,
  });

  return updated;
}

export interface LeaderboardEntry {
  rank: number;
  studentId: string;
  fullName: string;
  className: string | null;
  achievementPoints: number;
}

/**
 * Privacy-preserving Leaderboard: exposes ONLY studentId, fullName, className, achievementPoints.
 * Never exposes violation details or negative scores.
 */
export async function getLeaderboard(
  query: LeaderboardQuery,
): Promise<LeaderboardEntry[]> {
  let academicYearId = query.academicYearId;
  if (!academicYearId) {
    const { data: activeSemester, error: semErr } = await supabaseAdmin
      .from("Semester")
      .select("academicYearId")
      .eq("isActive", true)
      .limit(1)
      .maybeSingle();
    if (semErr) throw semErr;
    academicYearId = activeSemester?.academicYearId;
  }

  let recQuery = supabaseAdmin
    .from("PointRecord")
    .select(
      `
      studentId,
      pointsSnapshot,
      student:Student(
        id,
        fullName,
        enrollments:ClassEnrollment(
          isActive,
          classRoom:ClassRoom(name)
        )
      )
    `,
    )
    .eq("type", "ACHIEVEMENT")
    .eq("status", "APPROVED");

  if (academicYearId) {
    recQuery = recQuery.eq("academicYearId", academicYearId);
  }

  const { data: achievementRecords, error } = await recQuery;
  if (error) throw error;

  const totals = new Map<
    string,
    { studentId: string; fullName: string; className: string | null; achievementPoints: number }
  >();

  for (const rec of achievementRecords ?? []) {
    const stu = rec.student as unknown as {
      id: string;
      fullName: string;
      enrollments?: Array<{
        isActive: boolean;
        classRoom: { name: string };
      }>;
    };
    const activeEnroll = (stu.enrollments ?? []).find((e) => e.isActive);
    const existing = totals.get(rec.studentId);
    if (existing) {
      existing.achievementPoints += rec.pointsSnapshot;
    } else {
      totals.set(rec.studentId, {
        studentId: rec.studentId,
        fullName: stu.fullName,
        className: activeEnroll?.classRoom.name ?? null,
        achievementPoints: rec.pointsSnapshot,
      });
    }
  }

  return Array.from(totals.values())
    .sort((a, b) => b.achievementPoints - a.achievementPoints)
    .slice(0, query.limit)
    .map((entry, idx) => ({
      rank: idx + 1,
      studentId: entry.studentId,
      fullName: entry.fullName,
      className: entry.className,
      achievementPoints: entry.achievementPoints,
    }));
}

export async function listAppeals(auth: AuthenticatedContext) {
  if (auth.roleCode === "SISWA" && !auth.studentId) {
    throw new AppError("FORBIDDEN", "Profil siswa tidak ditemukan");
  }

  if (
    auth.roleCode !== "SISWA" &&
    auth.roleCode !== "WAKIL_KEPALA_SEKOLAH" &&
    auth.roleCode !== "ADMIN"
  ) {
    throw new AppError(
      "FORBIDDEN",
      "Anda tidak memiliki akses ke daftar banding E-Poin",
    );
  }

  let query = supabaseAdmin
    .from("PointAppeal")
    .select(
      `
      id,
      pointRecordId,
      studentId,
      reason,
      evidenceUrl,
      status,
      reviewedByUserId,
      reviewNotes,
      reviewedAt,
      createdAt,
      updatedAt,
      student:Student(
        id,
        nis,
        fullName,
        enrollments:ClassEnrollment(isActive, classRoom:ClassRoom(id, name))
      ),
      pointRecord:PointRecord(
        id,
        type,
        pointsSnapshot,
        occurredAt,
        notes,
        status,
        category:PointCategory(id, code, name)
      ),
      reviewedByUser:User(
        id,
        username,
        roleCode,
        teacherStaff:TeacherStaff(fullName),
        student:Student(fullName)
      )
    `,
    )
    .order("createdAt", { ascending: false });

  if (auth.roleCode === "SISWA" && auth.studentId) {
    query = query.eq("studentId", auth.studentId);
  }

  const { data, error } = await query;
  if (error) throw error;

  return (data ?? []).map((row) => {
    const stu = row.student as unknown as {
      id: string;
      nis: string;
      fullName: string;
      enrollments?: Array<{
        isActive: boolean;
        classRoom: { id: string; name: string } | null;
      }>;
    } | null;
    const rec = row.pointRecord as unknown as {
      id: string;
      type: string;
      pointsSnapshot: number;
      occurredAt: string;
      notes: string | null;
      status: string;
      category: { id: string; code: string; name: string } | null;
    } | null;
    const reviewer = row.reviewedByUser as unknown as RawActorUser | null;
    const formattedReviewer = formatActorUser(reviewer);

    const activeEnroll = (stu?.enrollments ?? []).find((e) => e.isActive);

    return {
      id: row.id,
      pointRecordId: row.pointRecordId,
      studentId: row.studentId,
      studentName: stu?.fullName ?? "-",
      studentNis: stu?.nis ?? "-",
      className: activeEnroll?.classRoom?.name ?? null,
      categoryCode: rec?.category?.code ?? "-",
      categoryName: rec?.category?.name ?? "-",
      pointType: (rec?.type as PointType) ?? "VIOLATION",
      points: rec?.pointsSnapshot ?? 0,
      occurredAt: rec?.occurredAt ?? row.createdAt,
      recordStatus: rec?.status ?? "APPROVED",
      reason: row.reason,
      evidenceUrl: row.evidenceUrl,
      status: row.status as ApprovalStatus,
      reviewNotes: row.reviewNotes,
      reviewedAt: row.reviewedAt,
      reviewedByUsername: reviewer?.username ?? null,
      reviewedByUser: formattedReviewer,
      createdAt: row.createdAt,
    };
  });
}

export async function createAppeal(
  auth: AuthenticatedContext,
  input: CreateAppealInput,
  ipAddress: string | null = null,
) {
  if (auth.roleCode !== "SISWA" || !auth.studentId) {
    throw new AppError(
      "FORBIDDEN",
      "Hanya siswa yang dapat mengajukan banding E-Poin",
    );
  }

  const { data: pointRecord, error: recErr } = await supabaseAdmin
    .from("PointRecord")
    .select(
      "id, studentId, type, pointsSnapshot, status, category:PointCategory(name), student:Student(id, fullName)",
    )
    .eq("id", input.pointRecordId)
    .maybeSingle();

  if (recErr) throw recErr;
  if (!pointRecord) {
    throw new AppError("NOT_FOUND", "Catatan poin tidak ditemukan");
  }

  if (pointRecord.studentId !== auth.studentId) {
    throw new AppError(
      "FORBIDDEN",
      "Anda hanya dapat mengajukan banding untuk catatan poin milik sendiri",
    );
  }

  if (pointRecord.status === "REJECTED") {
    throw new AppError(
      "CONFLICT",
      "Catatan poin ini sudah dibatalkan",
    );
  }

  const { data: existingPending, error: dupErr } = await supabaseAdmin
    .from("PointAppeal")
    .select("id")
    .eq("pointRecordId", input.pointRecordId)
    .eq("status", "PENDING")
    .maybeSingle();

  if (dupErr) throw dupErr;
  if (existingPending) {
    throw new AppError(
      "CONFLICT",
      "Banding untuk catatan poin ini sudah diajukan dan sedang menunggu tinjauan",
    );
  }

  const stu = pointRecord.student as unknown as {
    id: string;
    fullName: string;
  } | null;
  const cat = pointRecord.category as unknown as { name: string } | null;

  const appealId = await withPgTransaction(async (client) => {
    const insertRes = await client.query<{ id: string }>(
      `INSERT INTO "PointAppeal" ("pointRecordId", "studentId", "reason", "evidenceUrl", "status")
       VALUES ($1, $2, $3, $4, 'PENDING')
       RETURNING id`,
      [
        pointRecord.id,
        auth.studentId,
        input.reason,
        input.evidenceUrl ? input.evidenceUrl : null,
      ],
    );
    const id = insertRes.rows[0]!.id;

    const piketRes = await client.query<{ id: string }>(
      `SELECT id FROM "User" WHERE "roleCode" = 'WAKIL_KEPALA_SEKOLAH' AND "isActive" = true AND "deletedAt" IS NULL`,
    );
    const sign = pointRecord.type === "ACHIEVEMENT" ? "+" : "-";
    const notifMessage = `${stu?.fullName ?? "Siswa"} mengajukan banding atas catatan E-Poin ${cat?.name ?? "E-Poin"} (${sign}${pointRecord.pointsSnapshot} poin) untuk ditinjau Wakabid Kesiswaan.`;
    for (const u of piketRes.rows) {
      await client.query(
        `INSERT INTO "Notification" ("userId", "module", "title", "message", "actionUrl")
         VALUES ($1, 'EPOIN', 'Pengajuan Banding E-Poin', $2, '/epoin')`,
        [u.id, notifMessage],
      );
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'EPOIN', 'CREATE_POINT_APPEAL', 'PointAppeal', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        id,
        JSON.stringify({
          pointRecordId: pointRecord.id,
          studentId: auth.studentId,
          reason: input.reason,
        }),
        ipAddress,
      ],
    );

    return id;
  });

  const { data: created, error: fetchErr } = await supabaseAdmin
    .from("PointAppeal")
    .select("*")
    .eq("id", appealId)
    .single();

  if (fetchErr || !created) {
    throw fetchErr ?? new Error("Failed to fetch created point appeal");
  }

  return created;
}

export async function reviewAppeal(
  auth: AuthenticatedContext,
  appealId: string,
  input: ReviewAppealInput,
  ipAddress: string | null = null,
) {
  if (auth.roleCode !== "WAKIL_KEPALA_SEKOLAH" && auth.roleCode !== "ADMIN") {
    throw new AppError(
      "FORBIDDEN",
      "Peninjauan banding E-Poin merupakan wewenang Wakil Kepala Sekolah Bidang Kesiswaan / Admin",
    );
  }
  const { data: appeal, error: findErr } = await supabaseAdmin
    .from("PointAppeal")
    .select(
      `
      id,
      pointRecordId,
      studentId,
      status,
      pointRecord:PointRecord(
        id,
        studentId,
        academicYearId,
        type,
        pointsSnapshot,
        status,
        category:PointCategory(name)
      ),
      student:Student(id, userId, fullName)
    `,
    )
    .eq("id", appealId)
    .maybeSingle();

  if (findErr) throw findErr;
  if (!appeal) {
    throw new AppError("NOT_FOUND", "Pengajuan banding tidak ditemukan");
  }
  if (appeal.status !== "PENDING") {
    throw new AppError("CONFLICT", "Pengajuan banding sudah diproses sebelumnya");
  }

  const pointRecord = appeal.pointRecord as unknown as {
    id: string;
    studentId: string;
    academicYearId: string;
    type: string;
    pointsSnapshot: number;
    status: string;
    category: { name: string } | null;
  };
  const student = appeal.student as unknown as {
    id: string;
    userId: string;
    fullName: string;
  };

  const now = new Date();

  const txResult = await withPgTransaction(async (client) => {
    await client.query(
      `UPDATE "PointAppeal"
       SET "status" = $1, "reviewedByUserId" = $2, "reviewNotes" = $3, "reviewedAt" = $4, "updatedAt" = now()
       WHERE id = $5`,
      [
        input.status,
        auth.userId,
        input.reviewNotes ?? null,
        now,
        appealId,
      ],
    );

    let epoinSummary: EpoinScoreSummary | null = null;

    if (input.status === "APPROVED") {
      await client.query(
        `UPDATE "PointRecord"
         SET "status" = 'REJECTED', "updatedAt" = now()
         WHERE id = $1`,
        [pointRecord.id],
      );

      const nextSummary = await computeStudentAcademicYearSummary(
        client,
        student.id,
        pointRecord.academicYearId,
      );
      epoinSummary = {
        netScore: nextSummary.netScore,
        guidanceTier: nextSummary.guidanceTier,
      };

      const openSanctions = await client.query<{
        id: string;
        tier: GuidanceTier;
      }>(
        `SELECT id, tier
         FROM "SanctionCase"
         WHERE "studentId" = $1 AND "academicYearId" = $2 AND "status" IN ('OPEN', 'IN_GUIDANCE')`,
        [student.id, pointRecord.academicYearId],
      );

      for (const sc of openSanctions.rows) {
        if (TIER_SEVERITY[sc.tier] > TIER_SEVERITY[nextSummary.guidanceTier]) {
          await client.query(
            `UPDATE "SanctionCase"
             SET "status" = 'RESOLVED',
                 "resolvedAt" = $1,
                 "guidanceNotes" = CASE
                   WHEN "guidanceNotes" IS NULL OR "guidanceNotes" = '' THEN 'Diselesaikan otomatis karena banding poin diterima.'
                   ELSE "guidanceNotes" || E'\nDiselesaikan otomatis karena banding poin diterima.'
                 END,
                 "updatedAt" = now()
             WHERE id = $2`,
            [now, sc.id],
          );
        }
      }
    }

    const notifTitle =
      input.status === "APPROVED"
        ? "Banding E-Poin Diterima"
        : "Banding E-Poin Ditolak";
    const sign = pointRecord.type === "ACHIEVEMENT" ? "+" : "-";
    const notifMessage =
      input.status === "APPROVED"
        ? `Banding Anda untuk ${pointRecord.category?.name ?? "catatan E-Poin"} (${sign}${pointRecord.pointsSnapshot} poin) diterima oleh Wakabid Kesiswaan dan poin telah dibatalkan.`
        : `Banding Anda untuk ${pointRecord.category?.name ?? "catatan E-Poin"} ditolak oleh Wakabid Kesiswaan.${input.reviewNotes ? ` Catatan: ${input.reviewNotes}` : ""}`;

    await client.query(
      `INSERT INTO "Notification" ("userId", "module", "title", "message", "actionUrl")
       VALUES ($1, 'EPOIN', $2, $3, '/epoin')`,
      [student.userId, notifTitle, notifMessage],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "oldValues", "newValues", "ipAddress")
       VALUES ($1, $2, 'EPOIN', 'REVIEW_POINT_APPEAL', 'PointAppeal', $3, $4::jsonb, $5::jsonb, $6)`,
      [
        auth.userId,
        auth.roleCode,
        appealId,
        JSON.stringify({ status: "PENDING" }),
        JSON.stringify({
          status: input.status,
          reviewNotes: input.reviewNotes ?? null,
          pointRecordCancelled: input.status === "APPROVED",
        }),
        ipAddress,
      ],
    );

    return { epoinSummary };
  });

  const { data: updated, error: fetchErr } = await supabaseAdmin
    .from("PointAppeal")
    .select("*")
    .eq("id", appealId)
    .single();

  if (fetchErr || !updated) {
    throw fetchErr ?? new Error("Failed to fetch reviewed point appeal");
  }

  return {
    appeal: updated,
    epoinSummary: txResult.epoinSummary,
  };
}
