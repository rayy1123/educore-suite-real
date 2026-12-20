import { invalidateActiveAcademicContextCache } from "@/lib/cache/school-metadata-cache";
import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import { recordAuditLog } from "@/modules/auth/audit.service";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import type {
  AuditLogListQuery,
  CreateAcademicYearInput,
  UpdateSchoolSettingInput,
} from "@/lib/validators/settings";

const SCHOOL_SETTING_CACHE_TTL_MS = 30_000;
let schoolSettingCache: { value: Record<string, unknown>; expiresAt: number } | null = null;

export function invalidateSchoolSettingCache() {
  schoolSettingCache = null;
}

export async function getSchoolSetting() {
  const bypassCache = process.env.VITEST === "true";
  if (!bypassCache && schoolSettingCache && schoolSettingCache.expiresAt > Date.now()) {
    return schoolSettingCache.value;
  }

  const { data: existing, error: findErr } = await supabaseAdmin
    .from("SchoolSetting")
    .select("*")
    .eq("id", "default")
    .maybeSingle();

  if (findErr) {
    throw findErr;
  }
  if (existing) {
    if (!bypassCache) {
      schoolSettingCache = {
        value: existing,
        expiresAt: Date.now() + SCHOOL_SETTING_CACHE_TTL_MS,
      };
    }
    return existing;
  }

  const { data: created, error: createErr } = await supabaseAdmin
    .from("SchoolSetting")
    .insert({
      id: "default",
      schoolName: "EduCore Suite School",
      epoinResetPolicy: "RESET_ANNUAL",
      defaultAccent: "indigo",
      schoolLatitude: -6.2868493,
      schoolLongitude: 106.8756049,
      attendanceRadiusMeters: 150,
      requireFaceVerification: true,
      requireGeofence: true,
      selfCheckinOpenTime: "06:30",
      selfCheckinCloseTime: "07:30",
      enforceSelfCheckinWindow: true,
    })
    .select("*")
    .single();

  if (createErr || !created) {
    throw createErr ?? new Error("Failed to create default school setting");
  }
  return created;
}

export async function updateSchoolSetting(
  auth: AuthenticatedContext,
  input: UpdateSchoolSettingInput,
  ipAddress?: string | null,
) {
  const existing = await getSchoolSetting();

  const normalizedEmail =
    input.email === undefined
      ? undefined
      : input.email === "" || input.email === null
        ? null
        : input.email.trim();

  const updatePayload: Record<string, unknown> = {};
  if (input.schoolName !== undefined) updatePayload.schoolName = input.schoolName;
  if (input.npsn !== undefined) updatePayload.npsn = input.npsn;
  if (input.address !== undefined) updatePayload.address = input.address;
  if (input.phone !== undefined) updatePayload.phone = input.phone;
  if (normalizedEmail !== undefined) updatePayload.email = normalizedEmail;
  if (input.principalName !== undefined)
    updatePayload.principalName = input.principalName;
  if (input.principalNip !== undefined)
    updatePayload.principalNip = input.principalNip;
  if (input.logoUrl !== undefined) updatePayload.logoUrl = input.logoUrl;
  if (input.epoinResetPolicy !== undefined)
    updatePayload.epoinResetPolicy = input.epoinResetPolicy;
  if (input.defaultAccent !== undefined)
    updatePayload.defaultAccent = input.defaultAccent;
  if (input.schoolLatitude !== undefined)
    updatePayload.schoolLatitude = input.schoolLatitude;
  if (input.schoolLongitude !== undefined)
    updatePayload.schoolLongitude = input.schoolLongitude;
  if (input.attendanceRadiusMeters !== undefined)
    updatePayload.attendanceRadiusMeters = input.attendanceRadiusMeters;
  if (input.requireFaceVerification !== undefined)
    updatePayload.requireFaceVerification = input.requireFaceVerification;
  if (input.requireGeofence !== undefined)
    updatePayload.requireGeofence = input.requireGeofence;
  if (input.attendanceDeadlineTime !== undefined)
    updatePayload.attendanceDeadlineTime = input.attendanceDeadlineTime;
  if (input.autoNotifyAbsentAfterDeadline !== undefined)
    updatePayload.autoNotifyAbsentAfterDeadline = input.autoNotifyAbsentAfterDeadline;
  if (input.selfCheckinOpenTime !== undefined)
    updatePayload.selfCheckinOpenTime = input.selfCheckinOpenTime;
  if (input.selfCheckinCloseTime !== undefined)
    updatePayload.selfCheckinCloseTime = input.selfCheckinCloseTime;
  if (input.enforceSelfCheckinWindow !== undefined)
    updatePayload.enforceSelfCheckinWindow = input.enforceSelfCheckinWindow;
  if (input.schoolStampUrl !== undefined)
    updatePayload.schoolStampUrl = input.schoolStampUrl;
  if (input.principalSignatureUrl !== undefined)
    updatePayload.principalSignatureUrl = input.principalSignatureUrl;

  const { data: updated, error: updateErr } = await supabaseAdmin
    .from("SchoolSetting")
    .update(updatePayload)
    .eq("id", "default")
    .select("*")
    .single();

  if (updateErr || !updated) {
    throw updateErr ?? new Error("Failed to update school setting");
  }

  invalidateSchoolSettingCache();

  await recordAuditLog({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "SETTINGS",
    action: "UPDATE",
    entityType: "SchoolSetting",
    entityId: "default",
    oldValues: {
      schoolName: existing.schoolName,
      epoinResetPolicy: existing.epoinResetPolicy,
      defaultAccent: existing.defaultAccent,
      schoolLatitude: existing.schoolLatitude,
      schoolLongitude: existing.schoolLongitude,
      attendanceRadiusMeters: existing.attendanceRadiusMeters,
      requireFaceVerification: existing.requireFaceVerification,
      requireGeofence: existing.requireGeofence,
    },
    newValues: {
      schoolName: updated.schoolName,
      epoinResetPolicy: updated.epoinResetPolicy,
      defaultAccent: updated.defaultAccent,
      schoolLatitude: updated.schoolLatitude,
      schoolLongitude: updated.schoolLongitude,
      attendanceRadiusMeters: updated.attendanceRadiusMeters,
      requireFaceVerification: updated.requireFaceVerification,
      requireGeofence: updated.requireGeofence,
    },
    ipAddress,
  });

  return updated;
}

interface AcademicYearWithSemesters {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
  semesters: Array<{
    id: string;
    academicYearId: string;
    number: number;
    name: string;
    isActive: boolean;
  }>;
}

export async function listAcademicYears() {
  const { data, error } = await supabaseAdmin
    .from("AcademicYear")
    .select(
      `
      *,
      semesters:Semester(*)
    `,
    )
    .order("startDate", { ascending: false });

  if (error) {
    throw error;
  }

  return ((data ?? []) as unknown as AcademicYearWithSemesters[]).map((ay) => ({
    ...ay,
    semesters: [...(ay.semesters ?? [])].sort((a, b) => a.number - b.number),
  }));
}

export async function createAcademicYear(
  auth: AuthenticatedContext,
  input: CreateAcademicYearInput,
  ipAddress?: string | null,
) {
  const { data: existing, error: findErr } = await supabaseAdmin
    .from("AcademicYear")
    .select("id")
    .eq("name", input.name)
    .maybeSingle();

  if (findErr) {
    throw findErr;
  }
  if (existing) {
    throw new AppError("CONFLICT", `Tahun ajaran ${input.name} sudah ada`);
  }

  const createdId = await withPgTransaction(async (client) => {
    const yearRes = await client.query<{ id: string }>(
      `INSERT INTO "AcademicYear" ("name", "startDate", "endDate", "isActive")
       VALUES ($1, $2, $3, false)
       RETURNING id`,
      [input.name, input.startDate, input.endDate],
    );
    const yearId = yearRes.rows[0]!.id;

    await client.query(
      `INSERT INTO "Semester" ("academicYearId", "number", "name", "isActive")
       VALUES ($1, 1, 'Ganjil', false), ($1, 2, 'Genap', false)`,
      [yearId],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'SETTINGS', 'CREATE', 'AcademicYear', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        yearId,
        JSON.stringify({ name: input.name }),
        ipAddress ?? null,
      ],
    );

    return yearId;
  });

  const { data: created, error: fetchErr } = await supabaseAdmin
    .from("AcademicYear")
    .select(
      `
      *,
      semesters:Semester(*)
    `,
    )
    .eq("id", createdId)
    .single();

  if (fetchErr || !created) {
    throw fetchErr ?? new Error("Failed to fetch created academic year");
  }

  const typed = created as unknown as AcademicYearWithSemesters;
  return {
    ...typed,
    semesters: [...(typed.semesters ?? [])].sort((a, b) => a.number - b.number),
  };
}

export async function activateAcademicYear(
  auth: AuthenticatedContext,
  academicYearId: string,
  semesterId?: string,
  ipAddress?: string | null,
) {
  const { data: yearData, error: findErr } = await supabaseAdmin
    .from("AcademicYear")
    .select(
      `
      *,
      semesters:Semester(*)
    `,
    )
    .eq("id", academicYearId)
    .maybeSingle();

  if (findErr) {
    throw findErr;
  }
  if (!yearData) {
    throw new AppError("NOT_FOUND", "Tahun ajaran tidak ditemukan");
  }

  const year = yearData as unknown as AcademicYearWithSemesters;
  const sortedSemesters = [...(year.semesters ?? [])].sort(
    (a, b) => a.number - b.number,
  );

  const targetSemester = semesterId
    ? sortedSemesters.find((s) => s.id === semesterId)
    : sortedSemesters[0];

  if (!targetSemester) {
    throw new AppError(
      "NOT_FOUND",
      "Semester target tidak ditemukan pada tahun ajaran ini",
    );
  }

  await withPgTransaction(async (client) => {
    await client.query(`UPDATE "AcademicYear" SET "isActive" = false, "updatedAt" = NOW()`);
    await client.query(`UPDATE "Semester" SET "isActive" = false, "updatedAt" = NOW()`);
    await client.query(
      `UPDATE "AcademicYear" SET "isActive" = true, "updatedAt" = NOW() WHERE id = $1`,
      [academicYearId],
    );
    await client.query(
      `UPDATE "Semester" SET "isActive" = true, "updatedAt" = NOW() WHERE id = $1`,
      [targetSemester.id],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'SETTINGS', 'ACTIVATE', 'AcademicYear', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        academicYearId,
        JSON.stringify({
          academicYearName: year.name,
          activeSemesterId: targetSemester.id,
          activeSemesterNumber: targetSemester.number,
        }),
        ipAddress ?? null,
      ],
    );
  });

  invalidateActiveAcademicContextCache();

  const { data: updated, error: fetchErr } = await supabaseAdmin
    .from("AcademicYear")
    .select(
      `
      *,
      semesters:Semester(*)
    `,
    )
    .eq("id", academicYearId)
    .single();

  if (fetchErr || !updated) {
    throw fetchErr ?? new Error("Failed to fetch activated academic year");
  }

  const typed = updated as unknown as AcademicYearWithSemesters;
  return {
    ...typed,
    semesters: [...(typed.semesters ?? [])].sort((a, b) => a.number - b.number),
  };
}

export async function listAuditLogs(query: AuditLogListQuery) {
  const skip = (query.page - 1) * query.limit;

  let q = supabaseAdmin
    .from("AuditLog")
    .select(
      `
      *,
      actorUser:User(
        id,
        username,
        roleCode,
        teacherStaff:TeacherStaff(fullName),
        student:Student(fullName)
      )
    `,
      { count: "exact" },
    );

  if (query.module) {
    q = q.eq("module", query.module);
  }
  if (query.action) {
    q = q.ilike("action", `%${query.action}%`);
  }
  if (query.actorUserId) {
    q = q.eq("actorUserId", query.actorUserId);
  }
  if (query.startDate) {
    q = q.gte("createdAt", query.startDate.toISOString());
  }
  if (query.endDate) {
    q = q.lte("createdAt", query.endDate.toISOString());
  }

  const { data, count, error } = await q
    .order("createdAt", { ascending: false })
    .range(skip, skip + query.limit - 1);

  if (error) {
    throw error;
  }

  const items = (data ?? []).map((row) => {
    const actorUser = row.actorUser as unknown as {
      id: string;
      username: string;
      roleCode: string;
      teacherStaff?: { fullName: string } | Array<{ fullName: string }> | null;
      student?: { fullName: string } | Array<{ fullName: string }> | null;
    } | null;

    const teacherStaff = actorUser?.teacherStaff
      ? Array.isArray(actorUser.teacherStaff)
        ? (actorUser.teacherStaff[0] ?? null)
        : actorUser.teacherStaff
      : null;
    const student = actorUser?.student
      ? Array.isArray(actorUser.student)
        ? (actorUser.student[0] ?? null)
        : actorUser.student
      : null;

    const role = actorUser?.roleCode ?? row.actorRole;
    const actorName =
      teacherStaff?.fullName ??
      student?.fullName ??
      (role === "ADMIN"
        ? "Administrator"
        : actorUser
          ? role
          : "System");

    return {
      ...row,
      actorName,
      actorRole: row.actorRole,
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
