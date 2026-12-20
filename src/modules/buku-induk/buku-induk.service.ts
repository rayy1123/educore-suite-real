import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import {
  assertStudentAccess,
  type AuthenticatedContext,
} from "@/modules/auth/rbac.guard";
import { computeNetScoreAndTier } from "@/modules/dashboard/dashboard.service";
import type {
  GenerateArchiveSnapshotInput,
  ListArchivesQuery,
} from "@/lib/validators/buku-induk";

function toIsoStringOrNull(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return value;
}

export async function listArchives(
  auth: AuthenticatedContext,
  query: ListArchivesQuery,
) {
  const { page, limit, search, nis, nisn, entryYear, graduationYear } = query;

  if (auth.roleCode === "SISWA" && !auth.studentId) {
    throw new AppError("FORBIDDEN", "Profil siswa tidak ditemukan");
  }

  const studentJoin = entryYear
    ? "student:Student!inner(id, nis, nisn, fullName, entryYear, status)"
    : "student:Student(id, nis, nisn, fullName, entryYear, status)";

  let q = supabaseAdmin
    .from("StudentArchiveRecord")
    .select(`*, ${studentJoin}`, { count: "exact" });

  if (auth.roleCode === "SISWA" && auth.studentId) {
    q = q.eq("studentId", auth.studentId);
  }

  if (nis) {
    q = q.ilike("nis", `%${nis}%`);
  }
  if (nisn) {
    q = q.ilike("nisn", `%${nisn}%`);
  }
  if (entryYear) {
    q = q.eq("student.entryYear", entryYear);
  }
  if (graduationYear) {
    q = q.eq("graduationYear", graduationYear);
  }
  if (search) {
    q = q.or(
      `nis.ilike.%${search}%,nisn.ilike.%${search}%,fullName.ilike.%${search}%`,
    );
  }

  const skip = (page - 1) * limit;
  const { data, count, error } = await q
    .order("archivedAt", { ascending: false })
    .range(skip, skip + limit - 1);

  if (error) {
    throw error;
  }

  const total = count ?? 0;
  return {
    items: data ?? [],
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function getArchiveByStudentId(
  auth: AuthenticatedContext,
  studentId: string,
) {
  assertStudentAccess(auth, studentId);
  const { data: record, error } = await supabaseAdmin
    .from("StudentArchiveRecord")
    .select(
      `
      *,
      student:Student(
        id, nis, nisn, fullName, gender, birthPlace, birthDate,
        address, phone, entryYear, status
      )
    `,
    )
    .eq("studentId", studentId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (!record) {
    throw new AppError(
      "NOT_FOUND",
      "Arsip Buku Induk siswa belum dibuat",
    );
  }

  return record;
}

interface StudentSnapshotRow {
  id: string;
  nis: string;
  nisn: string | null;
  fullName: string;
  gender: string;
  birthPlace: string | null;
  birthDate: string | Date | null;
  address: string | null;
  phone: string | null;
  entryYear: number;
  status: string;
  guardians: Array<{
    relation: string;
    fullName: string;
    phone: string | null;
    email: string | null;
    occupation: string | null;
  }>;
  enrollments: Array<{
    isActive: boolean;
    createdAt: string;
    classRoom: {
      name: string;
      gradeLevel: number;
      major: { code: string; name: string };
    };
    academicYear: { name: string };
  }>;
  reportCards: Array<{
    averageScore: number | string;
    status: string;
    attendanceSummary: unknown;
    createdAt: string;
    classRoom: { name: string };
    semester: {
      name: string;
      number: number;
      academicYear: { name: string };
    };
  }>;
  pointRecords: Array<{
    type: string;
    pointsSnapshot: number;
    status: string;
  }>;
  sanctionCases: Array<{
    tier: string;
    status: string;
    netScoreAtTrigger: number;
    createdAt: string | Date;
  }>;
}

export async function generateArchiveSnapshot(
  auth: AuthenticatedContext,
  studentId: string,
  input: GenerateArchiveSnapshotInput,
  ipAddress?: string | null,
) {
  const { data: studentData, error: studentErr } = await supabaseAdmin
    .from("Student")
    .select(
      `
      *,
      guardians:StudentGuardian(relation, fullName, phone, email, occupation),
      enrollments:ClassEnrollment(
        isActive, createdAt,
        classRoom:ClassRoom(name, gradeLevel, major:Major(code, name)),
        academicYear:AcademicYear(name)
      ),
      reportCards:ReportCard(
        averageScore, status, attendanceSummary, createdAt,
        classRoom:ClassRoom(name),
        semester:Semester(name, number, academicYear:AcademicYear(name))
      ),
      pointRecords:PointRecord(type, pointsSnapshot, status),
      sanctionCases:SanctionCase(tier, status, netScoreAtTrigger, createdAt)
    `,
    )
    .eq("id", studentId)
    .maybeSingle();

  if (studentErr) {
    throw studentErr;
  }
  if (!studentData) {
    throw new AppError("NOT_FOUND", "Data siswa tidak ditemukan");
  }

  const student = studentData as unknown as StudentSnapshotRow;

  const bioSnapshot = {
    nis: student.nis,
    nisn: student.nisn,
    fullName: student.fullName,
    gender: student.gender,
    birthPlace: student.birthPlace,
    birthDate: toIsoStringOrNull(student.birthDate),
    address: student.address,
    phone: student.phone,
    entryYear: student.entryYear,
    status: student.status,
    guardians: student.guardians ?? [],
  };

  const enrollmentsSorted = [...(student.enrollments ?? [])].sort((a, b) =>
    String(a.createdAt).localeCompare(String(b.createdAt)),
  );
  const reportCardsSorted = [...(student.reportCards ?? [])].sort((a, b) =>
    String(a.createdAt).localeCompare(String(b.createdAt)),
  );
  const sanctionCasesSorted = [...(student.sanctionCases ?? [])].sort((a, b) =>
    String(a.createdAt).localeCompare(String(b.createdAt)),
  );

  const academicHistory = {
    enrollments: enrollmentsSorted.map((e) => ({
      academicYear: e.academicYear.name,
      className: e.classRoom.name,
      gradeLevel: e.classRoom.gradeLevel,
      majorCode: e.classRoom.major.code,
      majorName: e.classRoom.major.name,
      isActive: e.isActive,
    })),
    reportCards: reportCardsSorted.map((rc) => ({
      academicYear: rc.semester.academicYear.name,
      semester: rc.semester.name,
      className: rc.classRoom.name,
      averageScore: Number(rc.averageScore),
      status: rc.status,
      attendanceSummary: rc.attendanceSummary,
    })),
  };

  let totalViolationPoints = 0;
  let totalAchievementPoints = 0;
  for (const pr of student.pointRecords ?? []) {
    if (pr.status !== "APPROVED") continue;
    if (pr.type === "VIOLATION") totalViolationPoints += pr.pointsSnapshot;
    else if (pr.type === "ACHIEVEMENT")
      totalAchievementPoints += pr.pointsSnapshot;
  }

  const { netScore, guidanceTier } = computeNetScoreAndTier(
    totalAchievementPoints,
    totalViolationPoints,
  );

  const epoinFinalSummary = {
    totalViolationPoints,
    totalAchievementPoints,
    netPoints: netScore,
    guidanceTier,
    sanctionCases: sanctionCasesSorted.map((sc) => ({
      tier: sc.tier,
      status: sc.status,
      netScoreAtTrigger: sc.netScoreAtTrigger,
      createdAt: toIsoStringOrNull(sc.createdAt) ?? "",
    })),
  };

  const archiveId = await withPgTransaction(async (client) => {
    const upsertRes = await client.query<{
      id: string;
      graduationYear: number | null;
      certificateNumber: string | null;
    }>(
      `INSERT INTO "StudentArchiveRecord" (
         "studentId", "nis", "nisn", "fullName",
         "bioSnapshot", "academicHistory", "epoinFinalSummary",
         "graduationYear", "certificateNumber", "archivedAt"
       )
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9, NOW())
       ON CONFLICT ("studentId") DO UPDATE SET
         "nis" = EXCLUDED."nis",
         "nisn" = EXCLUDED."nisn",
         "fullName" = EXCLUDED."fullName",
         "bioSnapshot" = EXCLUDED."bioSnapshot",
         "academicHistory" = EXCLUDED."academicHistory",
         "epoinFinalSummary" = EXCLUDED."epoinFinalSummary",
         "graduationYear" = EXCLUDED."graduationYear",
         "certificateNumber" = EXCLUDED."certificateNumber",
         "archivedAt" = NOW()
       RETURNING id, "graduationYear", "certificateNumber"`,
      [
        student.id,
        student.nis,
        student.nisn,
        student.fullName,
        JSON.stringify(bioSnapshot),
        JSON.stringify(academicHistory),
        JSON.stringify(epoinFinalSummary),
        input.graduationYear ?? null,
        input.certificateNumber ?? null,
      ],
    );
    const upserted = upsertRes.rows[0]!;

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'BUKU_INDUK', 'CREATE', 'StudentArchiveRecord', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        upserted.id,
        JSON.stringify({
          studentId: student.id,
          nis: student.nis,
          graduationYear: upserted.graduationYear,
          certificateNumber: upserted.certificateNumber,
        }),
        ipAddress ?? null,
      ],
    );

    return upserted.id;
  });

  const { data: record, error: fetchErr } = await supabaseAdmin
    .from("StudentArchiveRecord")
    .select(
      `
      *,
      student:Student(id, nis, nisn, fullName, entryYear, status)
    `,
    )
    .eq("id", archiveId)
    .single();

  if (fetchErr || !record) {
    throw fetchErr ?? new Error("Failed to fetch archive snapshot");
  }

  return record;
}
