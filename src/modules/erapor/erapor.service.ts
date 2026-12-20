import React from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import { getStorageAdapter } from "@/lib/storage";
import { decodeFileId, detectMagicMimeType } from "@/lib/storage/magic-bytes";
import {
  assertStudentAccess,
  type AuthenticatedContext,
} from "@/modules/auth/rbac.guard";
import type {
  BulkSaveGradesInput,
  GenerateReportCardsInput,
  GetGradeComponentsQuery,
  GetStudentGradesQuery,
  ListReportCardsQuery,
  PublishReportCardInput,
  UpsertGradeComponentsInput,
} from "@/lib/validators/erapor";
import { ReportCardPdfDocument } from "@/modules/erapor/erapor-pdf";

export interface GradeComponentWeightInput {
  id: string;
  name?: string;
  weightPercent: number;
}

export interface StudentGradeScoreInput {
  componentId: string;
  score: number | string | { toNumber?: () => number };
}

function toNumericScore(
  val: number | string | { toNumber?: () => number },
): number {
  if (typeof val === "number") return val;
  if (typeof val === "string") return Number(val);
  if (val && typeof val.toNumber === "function") return val.toNumber();
  return Number(val);
}

/**
 * Pure helper: validates that component weights sum to 100% and computes
 * the weighted average for a subject, rounded to 2 decimal places.
 */
export function computeWeightedSubjectAverage(
  components: GradeComponentWeightInput[],
  grades: StudentGradeScoreInput[],
): number {
  if (components.length === 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Minimal satu komponen nilai diperlukan untuk menghitung rata-rata",
    );
  }

  const totalWeight = components.reduce(
    (acc, comp) => acc + Number(comp.weightPercent),
    0,
  );
  if (totalWeight !== 100) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Total bobot komponen harus 100% (saat ini ${totalWeight}%)`,
    );
  }

  const gradeMap = new Map<string, number>();
  for (const g of grades) {
    gradeMap.set(g.componentId, toNumericScore(g.score));
  }

  let weightedSum = 0;
  for (const comp of components) {
    const score = gradeMap.get(comp.id) ?? 0;
    weightedSum += (score * comp.weightPercent) / 100;
  }

  return Math.round(weightedSum * 100) / 100;
}

function getPredicate(score: number): string {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 60) return "D";
  return "E";
}

function unwrapRel<T>(val: T | T[] | null | undefined): T | null {
  if (Array.isArray(val)) return val[0] ?? null;
  return val ?? null;
}

export async function assertTeacherAssignedToSubject(
  auth: AuthenticatedContext,
  subjectId: string,
  semesterId: string,
  classRoomId?: string,
) {
  if (auth.roleCode !== "GURU") {
    return;
  }
  if (!auth.teacherId) {
    throw new AppError(
      "FORBIDDEN",
      "Profil guru belum terhubung untuk mengakses penilaian mata pelajaran",
    );
  }

  let q = supabaseAdmin
    .from("TeachingAssignment")
    .select("id, classRoomId")
    .eq("teacherId", auth.teacherId)
    .eq("subjectId", subjectId)
    .eq("semesterId", semesterId);

  if (classRoomId) {
    q = q.eq("classRoomId", classRoomId);
  }

  const { data, error } = await q.limit(1);
  if (error) throw error;
  if (!data || data.length === 0) {
    throw new AppError(
      "FORBIDDEN",
      classRoomId
        ? "Anda hanya dapat menginput atau melihat nilai mata pelajaran di kelas yang Anda ampu"
        : "Anda hanya dapat mengatur bobot & nilai untuk mata pelajaran yang Anda ampu",
    );
  }
}

export async function getEraporScope(auth: AuthenticatedContext) {
  const { data: activeSem } = await supabaseAdmin
    .from("Semester")
    .select("id, number, name, academicYearId")
    .eq("isActive", true)
    .limit(1)
    .maybeSingle();

  if (auth.roleCode !== "GURU" || !auth.teacherId) {
    return {
      isGuruScoped: false,
      homeroomClassIds: [] as string[],
      teachingAssignments: [] as Array<{
        id: string;
        subjectId: string;
        subjectCode: string;
        subjectName: string;
        classRoomId: string;
        className: string;
        gradeLevel: number;
      }>,
    };
  }

  let assignQuery = supabaseAdmin
    .from("TeachingAssignment")
    .select(
      "id, subjectId, classRoomId, subject:Subject(id, code, name), classRoom:ClassRoom(id, name, gradeLevel)",
    )
    .eq("teacherId", auth.teacherId);

  if (activeSem?.id) {
    assignQuery = assignQuery.eq("semesterId", activeSem.id);
  }

  const [assignRes, homeroomRes] = await Promise.all([
    assignQuery,
    supabaseAdmin
      .from("ClassRoom")
      .select("id")
      .eq("homeroomTeacherId", auth.teacherId),
  ]);

  if (assignRes.error) throw assignRes.error;
  if (homeroomRes.error) throw homeroomRes.error;

  const assignments = (assignRes.data ?? []).map((row) => {
    const subj = unwrapRel(
      row.subject as unknown as { id: string; code: string; name: string } | null,
    );
    const cls = unwrapRel(
      row.classRoom as unknown as {
        id: string;
        name: string;
        gradeLevel: number;
      } | null,
    );
    return {
      id: row.id,
      subjectId: row.subjectId,
      subjectCode: subj?.code ?? "-",
      subjectName: subj?.name ?? "-",
      classRoomId: row.classRoomId,
      className: cls?.name ?? "-",
      gradeLevel: cls?.gradeLevel ?? 10,
    };
  });

  assignments.sort(
    (a, b) =>
      a.subjectName.localeCompare(b.subjectName) ||
      a.className.localeCompare(b.className),
  );

  return {
    isGuruScoped: true,
    homeroomClassIds: (homeroomRes.data ?? []).map((c) => c.id),
    teachingAssignments: assignments,
  };
}

export async function getStudentGradesForClass(
  auth: AuthenticatedContext,
  query: GetStudentGradesQuery,
) {
  if (auth.roleCode === "SISWA" || auth.roleCode === "PEMBINA_ESKUL") {
    throw new AppError(
      "FORBIDDEN",
      "Anda tidak memiliki izin untuk mengakses daftar nilai kelas",
    );
  }

  await assertTeacherAssignedToSubject(
    auth,
    query.subjectId,
    query.semesterId,
    query.classRoomId,
  );

  const [semRes, compRes, enrollRes, examsRes] = await Promise.all([
    supabaseAdmin
      .from("Semester")
      .select("id, academicYearId")
      .eq("id", query.semesterId)
      .maybeSingle(),
    supabaseAdmin
      .from("GradeComponent")
      .select("id, name, weightPercent")
      .eq("subjectId", query.subjectId)
      .eq("semesterId", query.semesterId)
      .order("createdAt", { ascending: true }),
    supabaseAdmin
      .from("ClassEnrollment")
      .select("studentId, student:Student(id, nis, fullName)")
      .eq("classRoomId", query.classRoomId)
      .eq("isActive", true),
    supabaseAdmin
      .from("Exam")
      .select("id, title, status, classRoomIds")
      .eq("subjectId", query.subjectId)
      .eq("semesterId", query.semesterId)
      .in("status", ["PUBLISHED", "ONGOING", "CLOSED"]),
  ]);

  if (semRes.error) throw semRes.error;
  if (compRes.error) throw compRes.error;
  if (enrollRes.error) throw enrollRes.error;
  if (examsRes.error) throw examsRes.error;

  const components = compRes.data ?? [];
  const students = (enrollRes.data ?? [])
    .map((e) =>
      unwrapRel(
        e.student as unknown as { id: string; nis: string; fullName: string } | null,
      ),
    )
    .filter((s): s is { id: string; nis: string; fullName: string } => Boolean(s))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));

  const studentIds = students.map((s) => s.id);
  let gradeRows: Array<{
    studentId: string;
    componentId: string;
    score: number;
    sourceExamId: string | null;
  }> = [];

  if (studentIds.length > 0 && components.length > 0) {
    const { data, error: gradesErr } = await supabaseAdmin
      .from("StudentGrade")
      .select("studentId, componentId, score, sourceExamId")
      .eq("subjectId", query.subjectId)
      .eq("semesterId", query.semesterId)
      .in("studentId", studentIds);

    if (gradesErr) throw gradesErr;
    gradeRows = (data ?? []).map((r) => ({
      studentId: r.studentId,
      componentId: r.componentId,
      score: toNumericScore(r.score),
      sourceExamId: r.sourceExamId,
    }));
  }

  const gradesByKey: Record<string, number> = {};
  for (const row of gradeRows) {
    gradesByKey[`${row.studentId}:${row.componentId}`] = row.score;
  }

  const totalWeight = components.reduce((s, c) => s + Number(c.weightPercent), 0);
  const summariesByStudent: Record<
    string,
    { averageScore: number | null; predicate: string }
  > = {};

  for (const st of students) {
    const stGrades = gradeRows.filter((r) => r.studentId === st.id);
    if (components.length > 0 && totalWeight === 100 && stGrades.length > 0) {
      const avg = computeWeightedSubjectAverage(components, stGrades);
      summariesByStudent[st.id] = {
        averageScore: avg,
        predicate: getPredicate(avg),
      };
    } else {
      summariesByStudent[st.id] = { averageScore: null, predicate: "-" };
    }
  }

  const availableExams = (examsRes.data ?? [])
    .filter((ex) => {
      const clsList = Array.isArray(ex.classRoomIds)
        ? (ex.classRoomIds as string[])
        : [];
      return clsList.length === 0 || clsList.includes(query.classRoomId);
    })
    .map((ex) => ({ id: ex.id, title: ex.title, status: ex.status }));

  return {
    components,
    students,
    gradesByKey,
    summariesByStudent,
    availableExams,
  };
}

export async function getGradeComponents(
  _auth: AuthenticatedContext,
  query: GetGradeComponentsQuery,
) {
  const { data, error } = await supabaseAdmin
    .from("GradeComponent")
    .select("*")
    .eq("subjectId", query.subjectId)
    .eq("semesterId", query.semesterId)
    .order("createdAt", { ascending: true });

  if (error) {
    throw error;
  }
  return data ?? [];
}

export async function upsertGradeComponents(
  auth: AuthenticatedContext,
  input: UpsertGradeComponentsInput,
  ipAddress?: string | null,
) {
  const totalWeight = input.components.reduce(
    (sum, item) => sum + item.weightPercent,
    0,
  );
  if (totalWeight !== 100) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Total bobot komponen harus 100% (saat ini ${totalWeight}%)`,
      [
        {
          field: "components",
          message: `Total bobot saat ini ${totalWeight}%, harus tepat 100%`,
        },
      ],
    );
  }

  const [subjectRes, semesterRes] = await Promise.all([
    supabaseAdmin
      .from("Subject")
      .select("id")
      .eq("id", input.subjectId)
      .maybeSingle(),
    supabaseAdmin
      .from("Semester")
      .select("id")
      .eq("id", input.semesterId)
      .maybeSingle(),
  ]);

  if (subjectRes.error) throw subjectRes.error;
  if (semesterRes.error) throw semesterRes.error;

  if (!subjectRes.data) {
    throw new AppError("NOT_FOUND", "Mata pelajaran tidak ditemukan");
  }
  if (!semesterRes.data) {
    throw new AppError("NOT_FOUND", "Semester tidak ditemukan");
  }

  await assertTeacherAssignedToSubject(auth, input.subjectId, input.semesterId);

  const savedComponents = await withPgTransaction(async (client) => {
    const existingRes = await client.query<{ id: string }>(
      `SELECT id FROM "GradeComponent" WHERE "subjectId" = $1 AND "semesterId" = $2`,
      [input.subjectId, input.semesterId],
    );
    const existing = existingRes.rows;

    const keepIds = input.components
      .map((c) => c.id)
      .filter((id): id is string => Boolean(id));

    const toDelete = existing
      .filter((e) => !keepIds.includes(e.id))
      .map((e) => e.id);

    if (toDelete.length > 0) {
      await client.query(
        `DELETE FROM "GradeComponent" WHERE id = ANY($1::uuid[])`,
        [toDelete],
      );
    }

    const results: Array<{
      id: string;
      subjectId: string;
      semesterId: string;
      name: string;
      weightPercent: number;
    }> = [];

    for (const comp of input.components) {
      if (comp.id && existing.some((e) => e.id === comp.id)) {
        const upRes = await client.query<{
          id: string;
          subjectId: string;
          semesterId: string;
          name: string;
          weightPercent: number;
        }>(
          `UPDATE "GradeComponent" SET "name" = $1, "weightPercent" = $2, "updatedAt" = NOW()
           WHERE id = $3
           RETURNING *`,
          [comp.name, comp.weightPercent, comp.id],
        );
        results.push(upRes.rows[0]!);
      } else {
        const insRes = await client.query<{
          id: string;
          subjectId: string;
          semesterId: string;
          name: string;
          weightPercent: number;
        }>(
          `INSERT INTO "GradeComponent" ("subjectId", "semesterId", "name", "weightPercent")
           VALUES ($1, $2, $3, $4)
           RETURNING *`,
          [input.subjectId, input.semesterId, comp.name, comp.weightPercent],
        );
        results.push(insRes.rows[0]!);
      }
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'ERAPOR', 'UPDATE', 'GradeComponent', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        `${input.subjectId}:${input.semesterId}`,
        JSON.stringify({
          subjectId: input.subjectId,
          semesterId: input.semesterId,
          components: results.map((r) => ({
            id: r.id,
            name: r.name,
            weightPercent: r.weightPercent,
          })),
        }),
        ipAddress ?? null,
      ],
    );

    return results;
  });

  return savedComponents;
}

export async function bulkSaveGrades(
  auth: AuthenticatedContext,
  input: BulkSaveGradesInput,
  ipAddress?: string | null,
) {
  await assertTeacherAssignedToSubject(auth, input.subjectId, input.semesterId);

  const { data: validComponents, error: compErr } = await supabaseAdmin
    .from("GradeComponent")
    .select("id")
    .eq("subjectId", input.subjectId)
    .eq("semesterId", input.semesterId);

  if (compErr) throw compErr;
  const validComponentIds = new Set((validComponents ?? []).map((c) => c.id));

  const gradesToUpsert = [...input.grades];

  // Optional: sync submitted/graded CBT exam attempts into a target component
  if (input.syncFromExamId && input.syncTargetComponentId) {
    if (!validComponentIds.has(input.syncTargetComponentId)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Komponen target tidak sesuai dengan mata pelajaran dan semester",
      );
    }

    const { data: attempts, error: attErr } = await supabaseAdmin
      .from("ExamAttempt")
      .select("studentId, totalScore")
      .eq("examId", input.syncFromExamId)
      .in("status", ["SUBMITTED", "GRADED"])
      .not("totalScore", "is", null);

    if (attErr) throw attErr;

    for (const attempt of attempts ?? []) {
      if (attempt.totalScore !== null) {
        gradesToUpsert.push({
          studentId: attempt.studentId,
          componentId: input.syncTargetComponentId,
          score: Math.min(100, Math.max(0, toNumericScore(attempt.totalScore))),
          sourceExamId: input.syncFromExamId,
        });
      }
    }
  }

  for (const g of gradesToUpsert) {
    if (!validComponentIds.has(g.componentId)) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Komponen nilai ${g.componentId} tidak valid untuk mata pelajaran dan semester ini`,
      );
    }
  }

  if (auth.roleCode === "GURU" && auth.teacherId && gradesToUpsert.length > 0) {
    const targetStudentIds = Array.from(new Set(gradesToUpsert.map((g) => g.studentId)));
    const [teacherAssignsRes, enrollmentsRes] = await Promise.all([
      supabaseAdmin
        .from("TeachingAssignment")
        .select("classRoomId")
        .eq("teacherId", auth.teacherId)
        .eq("subjectId", input.subjectId)
        .eq("semesterId", input.semesterId),
      supabaseAdmin
        .from("ClassEnrollment")
        .select("studentId, classRoomId")
        .in("studentId", targetStudentIds)
        .eq("isActive", true),
    ]);

    if (teacherAssignsRes.error) throw teacherAssignsRes.error;
    if (enrollmentsRes.error) throw enrollmentsRes.error;

    const allowedClassIds = new Set(
      (teacherAssignsRes.data ?? []).map((a) => a.classRoomId),
    );
    const enrolledClassesByStudent = new Map<string, string[]>();
    for (const en of enrollmentsRes.data ?? []) {
      const list = enrolledClassesByStudent.get(en.studentId) ?? [];
      list.push(en.classRoomId);
      enrolledClassesByStudent.set(en.studentId, list);
    }

    for (const sid of targetStudentIds) {
      const stuClasses = enrolledClassesByStudent.get(sid) ?? [];
      const permitted = stuClasses.some((cid) => allowedClassIds.has(cid));
      if (!permitted) {
        throw new AppError(
          "FORBIDDEN",
          "Terdapat siswa di luar kelas yang Anda ampu pada mata pelajaran ini",
        );
      }
    }
  }

  const saved = await withPgTransaction(async (client) => {
    const results: unknown[] = [];
    for (const item of gradesToUpsert) {
      const upRes = await client.query(
        `INSERT INTO "StudentGrade" ("studentId", "subjectId", "semesterId", "componentId", "score", "sourceExamId")
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT ("studentId", "componentId") DO UPDATE SET
           "score" = EXCLUDED."score",
           "sourceExamId" = EXCLUDED."sourceExamId",
           "updatedAt" = NOW()
         RETURNING *`,
        [
          item.studentId,
          input.subjectId,
          input.semesterId,
          item.componentId,
          item.score,
          item.sourceExamId ?? null,
        ],
      );
      results.push(upRes.rows[0]!);
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'ERAPOR', 'UPDATE', 'StudentGrade', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        `${input.subjectId}:${input.semesterId}`,
        JSON.stringify({
          count: results.length,
          syncFromExamId: input.syncFromExamId ?? null,
        }),
        ipAddress ?? null,
      ],
    );

    return results;
  });

  return {
    savedCount: saved.length,
    grades: saved,
  };
}

async function resolveStoredImageDataUri(
  fileUrl?: string | null,
): Promise<string | null> {
  if (!fileUrl) return null;
  if (fileUrl.startsWith("data:image/")) return fileUrl;
  const prefix = "/api/v1/files/";
  if (!fileUrl.startsWith(prefix)) return null;
  try {
    const key = decodeFileId(fileUrl.slice(prefix.length));
    const buf = await getStorageAdapter().read(key);
    const mime = detectMagicMimeType(buf);
    if (mime !== "image/png" && mime !== "image/jpeg") return null;
    return `data:${mime};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

export async function generateReportCards(
  auth: AuthenticatedContext,
  input: GenerateReportCardsInput,
  ipAddress?: string | null,
) {
  const [classRes, semesterRes] = await Promise.all([
    supabaseAdmin
      .from("ClassRoom")
      .select("id, name, academicYearId")
      .eq("id", input.classRoomId)
      .maybeSingle(),
    supabaseAdmin
      .from("Semester")
      .select("id, name, academicYearId")
      .eq("id", input.semesterId)
      .maybeSingle(),
  ]);

  if (classRes.error) throw classRes.error;
  if (semesterRes.error) throw semesterRes.error;

  const classRoom = classRes.data;
  const semester = semesterRes.data;

  if (!classRoom) {
    throw new AppError("NOT_FOUND", "Kelas tidak ditemukan");
  }
  if (!semester) {
    throw new AppError("NOT_FOUND", "Semester tidak ditemukan");
  }

  const { data: enrollmentsData, error: enrollErr } = await supabaseAdmin
    .from("ClassEnrollment")
    .select("studentId, student:Student(id, nis, fullName)")
    .eq("classRoomId", input.classRoomId)
    .eq("academicYearId", semester.academicYearId);

  if (enrollErr) throw enrollErr;
  const enrollments = enrollmentsData ?? [];

  if (enrollments.length === 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Tidak ada siswa terdaftar pada kelas dan tahun ajaran ini",
    );
  }

  const studentIds = enrollments.map((e) => e.studentId);

  const [compRes, gradeRes, attRes, epoinRes, tplRes, homeroomEvRes, schoolRes] = await Promise.all([
    supabaseAdmin
      .from("GradeComponent")
      .select("*")
      .eq("semesterId", input.semesterId),
    supabaseAdmin
      .from("StudentGrade")
      .select("*")
      .eq("semesterId", input.semesterId)
      .in("studentId", studentIds),
    supabaseAdmin
      .from("AttendanceRecord")
      .select("studentId, status, session:AttendanceSession!inner(semesterId)")
      .in("studentId", studentIds)
      .eq("session.semesterId", input.semesterId),
    supabaseAdmin
      .from("PointRecord")
      .select("studentId, type, pointsSnapshot")
      .in("studentId", studentIds)
      .eq("semesterId", input.semesterId)
      .eq("status", "APPROVED"),
    supabaseAdmin
      .from("EraporTemplate")
      .select("id")
      .eq("isActive", true)
      .order("updatedAt", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from("HomeroomAssignmentEvent")
      .select("id, signatureUrl, teacher:TeacherStaff(signatureUrl)")
      .eq("classRoomId", input.classRoomId)
      .eq("status", "ACTIVE")
      .order("startsAt", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from("SchoolSetting")
      .select("principalSignatureUrl, schoolStampUrl")
      .limit(1)
      .maybeSingle(),
  ]);

  if (compRes.error) throw compRes.error;
  if (gradeRes.error) throw gradeRes.error;
  if (attRes.error) throw attRes.error;
  if (epoinRes.error) throw epoinRes.error;

  const allComponents = compRes.data ?? [];
  const allGrades = gradeRes.data ?? [];
  const attendanceRecords = attRes.data ?? [];
  const epoinRecords = epoinRes.data ?? [];

  // Group components by subjectId, keeping only subjects whose components sum to 100%
  const componentsBySubject = new Map<
    string,
    Array<{ id: string; name: string; weightPercent: number }>
  >();
  for (const comp of allComponents) {
    const list = componentsBySubject.get(comp.subjectId) ?? [];
    list.push({
      id: comp.id,
      name: comp.name,
      weightPercent: comp.weightPercent,
    });
    componentsBySubject.set(comp.subjectId, list);
  }

  const validSubjects = Array.from(componentsBySubject.entries()).filter(
    ([, comps]) => comps.reduce((s, c) => s + c.weightPercent, 0) === 100,
  );

  const activeTemplateId = tplRes?.data?.id ?? null;
  const activeHomeroomEv = homeroomEvRes?.data ?? null;
  const homeroomTeacherRel = activeHomeroomEv?.teacher
    ? Array.isArray(activeHomeroomEv.teacher)
      ? activeHomeroomEv.teacher[0]
      : activeHomeroomEv.teacher
    : null;
  const homeroomSigUrl =
    activeHomeroomEv?.signatureUrl ?? homeroomTeacherRel?.signatureUrl ?? null;
  const principalSigUrl = schoolRes?.data?.principalSignatureUrl ?? null;
  const schoolStampUrl = schoolRes?.data?.schoolStampUrl ?? null;

  const cardIds = await withPgTransaction(async (client) => {
    const ids: string[] = [];

    for (const enrollment of enrollments) {
      const sid = enrollment.studentId;
      const studentGrades = allGrades.filter((g) => g.studentId === sid);

      const subjectAverages: number[] = [];
      for (const [subjectId, comps] of validSubjects) {
        const subjGrades = studentGrades.filter(
          (g) => g.subjectId === subjectId,
        );
        if (subjGrades.length > 0) {
          subjectAverages.push(
            computeWeightedSubjectAverage(comps, subjGrades),
          );
        }
      }

      const overallAverage =
        subjectAverages.length > 0
          ? Math.round(
              (subjectAverages.reduce((a, b) => a + b, 0) /
                subjectAverages.length) *
                100,
            ) / 100
          : 0;

      const att = { hadir: 0, sakit: 0, izin: 0, alpha: 0 };
      for (const r of attendanceRecords) {
        if (r.studentId !== sid) continue;
        if (r.status === "HADIR") att.hadir += 1;
        else if (r.status === "SAKIT") att.sakit += 1;
        else if (r.status === "IZIN") att.izin += 1;
        else if (r.status === "ALPHA") att.alpha += 1;
      }

      let violationPoints = 0;
      let achievementPoints = 0;
      for (const ep of epoinRecords) {
        if (ep.studentId !== sid) continue;
        if (ep.type === "VIOLATION") violationPoints += ep.pointsSnapshot;
        else if (ep.type === "ACHIEVEMENT") achievementPoints += ep.pointsSnapshot;
      }

      const epoinSummary = {
        violationPoints,
        achievementPoints,
        netPoints: achievementPoints - violationPoints,
      };

      const homeroomNotes = input.homeroomNotesByStudent?.[sid] ?? null;

      const upsertRes = await client.query<{ id: string }>(
        `INSERT INTO "ReportCard" (
           "studentId", "semesterId", "classRoomId",
           "averageScore", "attendanceSummary", "epoinSummary",
           "homeroomNotes", "status",
           "templateId", "homeroomEventId", "homeroomSignatureUrl",
           "principalSignatureUrl", "schoolStampUrl"
         )
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, 'DRAFT', $8, $9, $10, $11, $12)
         ON CONFLICT ("studentId", "semesterId") DO UPDATE SET
           "classRoomId" = CASE WHEN "ReportCard"."status" = 'PUBLISHED' THEN "ReportCard"."classRoomId" ELSE EXCLUDED."classRoomId" END,
           "averageScore" = CASE WHEN "ReportCard"."status" = 'PUBLISHED' THEN "ReportCard"."averageScore" ELSE EXCLUDED."averageScore" END,
           "attendanceSummary" = CASE WHEN "ReportCard"."status" = 'PUBLISHED' THEN "ReportCard"."attendanceSummary" ELSE EXCLUDED."attendanceSummary" END,
           "epoinSummary" = CASE WHEN "ReportCard"."status" = 'PUBLISHED' THEN "ReportCard"."epoinSummary" ELSE EXCLUDED."epoinSummary" END,
           "homeroomNotes" = CASE WHEN "ReportCard"."status" = 'PUBLISHED' THEN "ReportCard"."homeroomNotes" ELSE COALESCE($7, "ReportCard"."homeroomNotes") END,
           "templateId" = CASE WHEN "ReportCard"."status" = 'PUBLISHED' THEN "ReportCard"."templateId" ELSE COALESCE($8, "ReportCard"."templateId") END,
           "homeroomEventId" = CASE WHEN "ReportCard"."status" = 'PUBLISHED' THEN "ReportCard"."homeroomEventId" ELSE COALESCE($9, "ReportCard"."homeroomEventId") END,
           "homeroomSignatureUrl" = CASE WHEN "ReportCard"."status" = 'PUBLISHED' THEN "ReportCard"."homeroomSignatureUrl" ELSE COALESCE($10, "ReportCard"."homeroomSignatureUrl") END,
           "principalSignatureUrl" = CASE WHEN "ReportCard"."status" = 'PUBLISHED' THEN "ReportCard"."principalSignatureUrl" ELSE COALESCE($11, "ReportCard"."principalSignatureUrl") END,
           "schoolStampUrl" = CASE WHEN "ReportCard"."status" = 'PUBLISHED' THEN "ReportCard"."schoolStampUrl" ELSE COALESCE($12, "ReportCard"."schoolStampUrl") END,
           "updatedAt" = CASE WHEN "ReportCard"."status" = 'PUBLISHED' THEN "ReportCard"."updatedAt" ELSE NOW() END
         RETURNING id`,
        [
          sid,
          input.semesterId,
          input.classRoomId,
          overallAverage,
          JSON.stringify(att),
          JSON.stringify(epoinSummary),
          homeroomNotes,
          activeTemplateId,
          activeHomeroomEv?.id ?? null,
          homeroomSigUrl,
          principalSigUrl,
          schoolStampUrl,
        ],
      );
      ids.push(upsertRes.rows[0]!.id);
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'ERAPOR', 'CREATE', 'ReportCard', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        `${input.classRoomId}:${input.semesterId}`,
        JSON.stringify({
          generatedCount: ids.length,
          classRoomId: input.classRoomId,
          semesterId: input.semesterId,
        }),
        ipAddress ?? null,
      ],
    );

    return ids;
  });

  if (cardIds.length === 0) return [];

  const { data: generatedCards, error: fetchErr } = await supabaseAdmin
    .from("ReportCard")
    .select(
      `
      *,
      student:Student(id, nis, fullName),
      classRoom:ClassRoom(id, name),
      semester:Semester(id, name, number)
    `,
    )
    .in("id", cardIds);

  if (fetchErr) throw fetchErr;
  return generatedCards ?? [];
}

export async function listReportCards(
  auth: AuthenticatedContext,
  query: ListReportCardsQuery,
) {
  const { page, limit, classRoomId, semesterId, studentId, status } = query;

  if (auth.roleCode === "SISWA" && !auth.studentId) {
    return {
      items: [],
      meta: { page, limit, total: 0, totalPages: 0 },
    };
  }

  let q = supabaseAdmin
    .from("ReportCard")
    .select(
      `
      *,
      student:Student(id, nis, nisn, fullName),
      classRoom:ClassRoom(id, name, gradeLevel, major:Major(code, name)),
      semester:Semester(id, name, number, academicYear:AcademicYear(id, name))
    `,
      { count: "exact" },
    );

  if (auth.roleCode === "SISWA" && auth.studentId) {
    q = q.eq("studentId", auth.studentId).eq("status", "PUBLISHED");
  } else {
    if (studentId) q = q.eq("studentId", studentId);
    if (status) q = q.eq("status", status);
  }

  if (classRoomId) q = q.eq("classRoomId", classRoomId);
  if (semesterId) q = q.eq("semesterId", semesterId);

  const skip = (page - 1) * limit;
  const { data, count, error } = await q
    .order("createdAt", { ascending: false })
    .range(skip, skip + limit - 1);

  if (error) throw error;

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

export async function publishReportCard(
  auth: AuthenticatedContext,
  reportCardId: string,
  input: PublishReportCardInput,
  ipAddress?: string | null,
) {
  const { data: existingData, error: findErr } = await supabaseAdmin
    .from("ReportCard")
    .select(
      `
      *,
      student:Student(id, userId, fullName),
      semester:Semester(id, name)
    `,
    )
    .eq("id", reportCardId)
    .maybeSingle();

  if (findErr) throw findErr;
  if (!existingData) {
    throw new AppError("NOT_FOUND", "E-Rapor tidak ditemukan");
  }

  const existing = existingData as unknown as {
    id: string;
    status: string;
    homeroomNotes: string | null;
    student: { id: string; userId: string; fullName: string };
    semester: { id: string; name: string };
  };

  if (existing.status !== "DRAFT" && existing.status !== "FINALIZED") {
    throw new AppError(
      "CONFLICT",
      "E-Rapor sudah berstatus PUBLISHED sebelumnya",
    );
  }

  await withPgTransaction(async (client) => {
    await client.query(
      `UPDATE "ReportCard"
       SET "status" = 'PUBLISHED',
           "publishedAt" = NOW(),
           "homeroomNotes" = COALESCE($1, "homeroomNotes"),
           "updatedAt" = NOW()
       WHERE id = $2`,
      [
        input.homeroomNotes !== undefined ? input.homeroomNotes : null,
        reportCardId,
      ],
    );

    await client.query(
      `INSERT INTO "Notification" ("userId", "module", "title", "message", "actionUrl")
       VALUES ($1, 'ERAPOR', $2, $3, '/erapor')`,
      [
        existing.student.userId,
        "E-Rapor Telah Dipublikasikan",
        `Rapor semester ${existing.semester.name} Anda telah dipublikasikan dan siap diunduh.`,
      ],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "oldValues", "newValues", "ipAddress")
       VALUES ($1, $2, 'ERAPOR', 'APPROVE', 'ReportCard', $3, $4::jsonb, $5::jsonb, $6)`,
      [
        auth.userId,
        auth.roleCode,
        reportCardId,
        JSON.stringify({ status: existing.status }),
        JSON.stringify({ status: "PUBLISHED" }),
        ipAddress ?? null,
      ],
    );
  });

  const { data: updated, error: fetchErr } = await supabaseAdmin
    .from("ReportCard")
    .select(
      `
      *,
      student:Student(id, nis, fullName),
      classRoom:ClassRoom(id, name),
      semester:Semester(id, name, number)
    `,
    )
    .eq("id", reportCardId)
    .single();

  if (fetchErr || !updated) {
    throw fetchErr ?? new Error("Failed to fetch published report card");
  }

  return updated;
}

export async function getReportCardPdfBuffer(
  auth: AuthenticatedContext,
  reportCardId: string,
): Promise<{ buffer: Buffer; filename: string }> {
  const { data: cardData, error: cardErr } = await supabaseAdmin
    .from("ReportCard")
    .select(
      `
      *,
      student:Student(id, nis, nisn, fullName),
      classRoom:ClassRoom(
        name,
        major:Major(name),
        homeroomTeacher:TeacherStaff(fullName, signatureUrl)
      ),
      semester:Semester(
        name,
        academicYear:AcademicYear(name)
      )
    `,
    )
    .eq("id", reportCardId)
    .maybeSingle();

  if (cardErr) throw cardErr;
  if (!cardData) {
    throw new AppError("NOT_FOUND", "E-Rapor tidak ditemukan");
  }

  const card = cardData as unknown as {
    id: string;
    studentId: string;
    semesterId: string;
    status: string;
    averageScore: number | string;
    attendanceSummary: Record<string, number> | null;
    epoinSummary: Record<string, number> | null;
    homeroomNotes: string | null;
    publishedAt: string | Date | null;
    student: { id: string; nis: string; nisn: string | null; fullName: string };
    classRoom: {
      name: string;
      major: { name: string };
      homeroomTeacher: { fullName: string } | null;
    };
    semester: {
      name: string;
      academicYear: { name: string };
    };
  };

  assertStudentAccess(auth, card.studentId);
  if (auth.roleCode === "SISWA" && card.status !== "PUBLISHED") {
    throw new AppError(
      "FORBIDDEN",
      "E-Rapor belum dipublikasikan untuk siswa",
    );
  }

  const [schoolRes, compRes, gradeRes, notesRes, templateRes] = await Promise.all([
    supabaseAdmin.from("SchoolSetting").select("*").limit(1).maybeSingle(),
    supabaseAdmin
      .from("GradeComponent")
      .select("*, subject:Subject(id, code, name)")
      .eq("semesterId", card.semesterId),
    supabaseAdmin
      .from("StudentGrade")
      .select("*")
      .eq("studentId", card.studentId)
      .eq("semesterId", card.semesterId),
    supabaseAdmin
      .from("TeacherSubjectReportNote")
      .select("subjectId, noteText, competencyPredicate")
      .eq("studentId", card.studentId)
      .eq("semesterId", card.semesterId),
    supabaseAdmin
      .from("EraporTemplate")
      .select("headerTitle, footerNote")
      .eq("isActive", true)
      .order("updatedAt", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (schoolRes.error) throw schoolRes.error;
  if (compRes.error) throw compRes.error;
  if (gradeRes.error) throw gradeRes.error;

  const schoolSetting = schoolRes.data;
  const components = (compRes.data ?? []) as unknown as Array<{
    id: string;
    subjectId: string;
    weightPercent: number;
    subject: { id: string; code: string; name: string };
  }>;
  const grades = gradeRes.data ?? [];

  // Group components by subject
  const subjectMap = new Map<
    string,
    {
      code: string;
      name: string;
      components: Array<{ id: string; weightPercent: number }>;
    }
  >();

  for (const comp of components) {
    const entry = subjectMap.get(comp.subjectId) ?? {
      code: comp.subject.code,
      name: comp.subject.name,
      components: [],
    };
    entry.components.push({
      id: comp.id,
      weightPercent: comp.weightPercent,
    });
    subjectMap.set(comp.subjectId, entry);
  }

  const noteBySubjectId = new Map<string, string>();
  for (const n of (notesRes?.data ?? []) as Array<{
    subjectId: string;
    noteText: string;
    competencyPredicate?: string | null;
  }>) {
    noteBySubjectId.set(
      n.subjectId,
      n.competencyPredicate ? `[${n.competencyPredicate}] ${n.noteText}` : n.noteText,
    );
  }

  const subjectRows: Array<{
    subjectCode: string;
    subjectName: string;
    averageScore: number;
    predicate: string;
    teacherNote?: string | null;
  }> = [];

  for (const [subjectId, subj] of subjectMap.entries()) {
    const weightSum = subj.components.reduce(
      (sum, c) => sum + c.weightPercent,
      0,
    );
    if (weightSum !== 100) continue;

    const subjGrades = grades.filter((g) => g.subjectId === subjectId);
    if (subjGrades.length === 0) continue;

    const avg = computeWeightedSubjectAverage(subj.components, subjGrades);
    subjectRows.push({
      subjectCode: subj.code,
      subjectName: subj.name,
      averageScore: avg,
      predicate: getPredicate(avg),
      teacherNote: noteBySubjectId.get(subjectId) ?? null,
    });
  }

  const cardExtras = cardData as unknown as {
    homeroomSignatureUrl?: string | null;
    principalSignatureUrl?: string | null;
    schoolStampUrl?: string | null;
  };
  const classRoomTeacherRel = card.classRoom.homeroomTeacher as unknown as {
    fullName?: string;
    signatureUrl?: string | null;
  } | null;

  const [principalSignatureDataUri, schoolStampDataUri, homeroomSignatureDataUri] =
    await Promise.all([
      resolveStoredImageDataUri(
        cardExtras.principalSignatureUrl ?? schoolSetting?.principalSignatureUrl,
      ),
      resolveStoredImageDataUri(
        cardExtras.schoolStampUrl ?? schoolSetting?.schoolStampUrl,
      ),
      resolveStoredImageDataUri(
        cardExtras.homeroomSignatureUrl ?? classRoomTeacherRel?.signatureUrl,
      ),
    ]);

  const att = (card.attendanceSummary ?? {}) as Record<string, number>;
  const epoin = (card.epoinSummary ?? {}) as Record<string, number>;

  const publishedAtStr = card.publishedAt
    ? card.publishedAt instanceof Date
      ? card.publishedAt.toISOString()
      : String(card.publishedAt)
    : null;

  const docElement = React.createElement(ReportCardPdfDocument, {
    schoolName: schoolSetting?.schoolName ?? "SMK EduCore Nusantara",
    schoolAddress: schoolSetting?.address ?? null,
    principalName: schoolSetting?.principalName ?? null,
    principalNip: schoolSetting?.principalNip ?? null,
    studentName: card.student.fullName,
    nis: card.student.nis,
    nisn: card.student.nisn,
    className: card.classRoom.name,
    majorName: card.classRoom.major.name,
    semesterName: card.semester.name,
    academicYearName: card.semester.academicYear.name,
    averageScore: toNumericScore(card.averageScore),
    subjectRows,
    attendanceSummary: {
      hadir: att.hadir ?? 0,
      sakit: att.sakit ?? 0,
      izin: att.izin ?? 0,
      alpha: att.alpha ?? 0,
    },
    epoinSummary: {
      violationPoints: epoin.violationPoints ?? 0,
      achievementPoints: epoin.achievementPoints ?? 0,
      netPoints: epoin.netPoints ?? 0,
    },
    homeroomTeacherName: card.classRoom.homeroomTeacher?.fullName ?? null,
    homeroomNotes: card.homeroomNotes,
    publishedAt: publishedAtStr,
    templateHeaderTitle: templateRes?.data?.headerTitle ?? null,
    templateFooterNote: templateRes?.data?.footerNote ?? null,
    principalSignatureDataUri,
    schoolStampDataUri,
    homeroomSignatureDataUri,
  });

  const buffer = await renderToBuffer(
    docElement as Parameters<typeof renderToBuffer>[0],
  );

  return {
    buffer: Buffer.from(buffer),
    filename: `rapor-${card.student.nis}-${card.semester.name.replace(/\s+/g, "-")}.pdf`,
  };
}
