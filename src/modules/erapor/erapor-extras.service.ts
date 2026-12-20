import ExcelJS from "exceljs";
import { z } from "zod";
import { AppError } from "@/lib/api-response";
import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import { getStorageAdapter } from "@/lib/storage";
import {
  decodeFileId,
  detectMagicMimeType,
  encodeFileId,
  MAX_DOCUMENT_BYTES,
  MAX_IMAGE_BYTES,
} from "@/lib/storage/magic-bytes";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import { recordAuditLog } from "@/modules/auth/audit.service";
import { assertTeacherAssignedToSubject } from "@/modules/erapor/erapor.service";

export const upsertSubjectNotesSchema = z
  .object({
    subjectId: z.string().uuid(),
    semesterId: z.string().uuid(),
    notes: z
      .array(
        z.object({
          studentId: z.string().uuid(),
          noteText: z.string().trim().min(1).max(1000),
          competencyPredicate: z.string().trim().max(100).optional().nullable(),
        }),
      )
      .min(1)
      .max(100),
  })
  .strict();

export const upsertHomeroomEventSchema = z
  .object({
    title: z.string().trim().min(3).max(150),
    classRoomId: z.string().uuid(),
    academicYearId: z.string().uuid().optional(),
    semesterId: z.string().uuid().optional().nullable(),
    teacherId: z.string().uuid(),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
    status: z.enum(["SCHEDULED", "ACTIVE", "ENDED"]).default("ACTIVE"),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .strict()
  .refine((d) => d.endsAt > d.startsAt, {
    message: "Tanggal selesai event wali kelas harus lebih besar dari tanggal mulai",
    path: ["endsAt"],
  });

export interface ParsedMaterialRow {
  pertemuan: string;
  tanggal: string;
  kompetensi: string;
  ringkasanMateri: string;
  metode: string;
  targetCapaian: string;
}

export async function generateMonthlyMaterialTemplateXlsx(): Promise<{
  buffer: Buffer;
  filename: string;
}> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "EduCore Suite — SMK Nusantara Jakarta";
  const ws = wb.addWorksheet("Materi Bulanan");

  ws.columns = [
    { header: "Pertemuan", key: "pertemuan", width: 14 },
    { header: "Tanggal (YYYY-MM-DD)", key: "tanggal", width: 22 },
    { header: "Pokok Bahasan / Kompetensi", key: "kompetensi", width: 34 },
    { header: "Ringkasan Materi", key: "ringkasanMateri", width: 42 },
    { header: "Metode & Media", key: "metode", width: 28 },
    { header: "Target Capaian E-Rapor", key: "targetCapaian", width: 36 },
  ];

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF1E3A8A" },
  };

  ws.addRow({
    pertemuan: "Pertemuan 1",
    tanggal: "2026-12-07",
    kompetensi: "Arsitektur REST API & Validasi Skema",
    ringkasanMateri: "Pengenalan endpoint terstruktur menggunakan Zod dan Next.js Route Handler.",
    metode: "Praktikum Lab & Studi Kasus",
    targetCapaian: "Siswa mampu merancang API tervalidasi dengan penanganan error yang konsisten.",
  });

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    filename: "template-materi-pembelajaran-bulanan-educore.xlsx",
  };
}

export async function listMonthlyMaterials(
  auth: AuthenticatedContext,
  filters?: { subjectId?: string; classRoomId?: string; semesterId?: string },
) {
  let query = supabaseAdmin
    .from("MonthlyLearningMaterial")
    .select(
      `
      *,
      teacher:TeacherStaff(id, nip, fullName),
      subject:Subject(id, code, name),
      classRoom:ClassRoom(id, name, gradeLevel),
      semester:Semester(id, name)
    `,
    )
    .order("yearNumber", { ascending: false })
    .order("monthNumber", { ascending: false })
    .order("createdAt", { ascending: false })
    .limit(100);

  if (auth.roleCode === "GURU") {
    if (!auth.teacherId) return [];
    query = query.eq("teacherId", auth.teacherId);
  }
  if (filters?.subjectId) query = query.eq("subjectId", filters.subjectId);
  if (filters?.classRoomId) query = query.eq("classRoomId", filters.classRoomId);
  if (filters?.semesterId) query = query.eq("semesterId", filters.semesterId);

  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

export async function uploadMonthlyMaterial(
  auth: AuthenticatedContext,
  params: {
    teachingAssignmentId: string;
    monthNumber: number;
    yearNumber: number;
    title: string;
    summaryNotes?: string | null;
    filename: string;
    buffer: Buffer;
  },
  ipAddress?: string | null,
) {
  if (
    auth.roleCode !== "GURU" &&
    auth.roleCode !== "ADMIN" &&
    auth.roleCode !== "WAKIL_KEPALA_SEKOLAH"
  ) {
    throw new AppError(
      "FORBIDDEN",
      "Hanya Guru Mata Pelajaran, Wakil Kurikulum, atau Admin yang dapat mengunggah materi bulanan",
    );
  }

  if (params.buffer.length === 0 || params.buffer.length > MAX_DOCUMENT_BYTES) {
    throw new AppError("VALIDATION_ERROR", "Ukuran file Excel materi maksimal 5 MB");
  }

  const mime = detectMagicMimeType(params.buffer, params.filename);
  if (mime !== "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") {
    throw new AppError(
      "VALIDATION_ERROR",
      "File materi bulanan harus berupa dokumen Excel (.xlsx) yang valid",
    );
  }

  const { data: assign, error: assignErr } = await supabaseAdmin
    .from("TeachingAssignment")
    .select("id, teacherId, subjectId, classRoomId, semesterId")
    .eq("id", params.teachingAssignmentId)
    .maybeSingle();

  if (assignErr) throw assignErr;
  if (!assign) {
    throw new AppError("NOT_FOUND", "Penugasan mengajar tidak ditemukan");
  }

  if (auth.roleCode === "GURU" && auth.teacherId !== assign.teacherId) {
    throw new AppError(
      "FORBIDDEN",
      "Anda hanya dapat mengunggah Excel materi untuk kelas dan mata pelajaran yang Anda ampu",
    );
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(params.buffer as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) {
    throw new AppError("VALIDATION_ERROR", "Workbook Excel tidak memiliki sheet data");
  }

  const parsedRows: ParsedMaterialRow[] = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const vals = row.values as Array<unknown>;
    const pertemuan = String(vals[1] ?? "").trim();
    const tanggal = String(vals[2] ?? "").trim();
    const kompetensi = String(vals[3] ?? "").trim();
    const ringkasanMateri = String(vals[4] ?? "").trim();
    const metode = String(vals[5] ?? "").trim();
    const targetCapaian = String(vals[6] ?? "").trim();
    if (!pertemuan && !kompetensi && !ringkasanMateri) return;
    parsedRows.push({
      pertemuan,
      tanggal,
      kompetensi,
      ringkasanMateri,
      metode,
      targetCapaian,
    });
  });

  if (parsedRows.length === 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "File Excel tidak berisi baris materi pembelajaran yang valid",
    );
  }

  const saved = await getStorageAdapter().save(
    "erapor-materials",
    params.filename || `materi-${assign.teacherId}-${params.monthNumber}.xlsx`,
    params.buffer,
  );
  const fileUrl = `/api/v1/files/${encodeFileId(saved.key)}`;

  const { data: inserted, error: insErr } = await supabaseAdmin
    .from("MonthlyLearningMaterial")
    .insert({
      teachingAssignmentId: assign.id,
      teacherId: assign.teacherId,
      subjectId: assign.subjectId,
      classRoomId: assign.classRoomId,
      semesterId: assign.semesterId,
      monthNumber: params.monthNumber,
      yearNumber: params.yearNumber,
      title: params.title,
      fileUrl,
      fileName: params.filename,
      parsedRows,
      summaryNotes: params.summaryNotes ?? null,
    })
    .select("*")
    .single();

  if (insErr || !inserted) {
    throw insErr ?? new Error("Gagal menyimpan materi bulanan");
  }

  await recordAuditLog({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "ERAPOR",
    action: "UPLOAD_MONTHLY_MATERIAL",
    entityType: "MonthlyLearningMaterial",
    entityId: inserted.id,
    newValues: {
      subjectId: assign.subjectId,
      classRoomId: assign.classRoomId,
      monthNumber: params.monthNumber,
      rowCount: parsedRows.length,
    },
    ipAddress,
  });

  return inserted;
}

export async function listTeacherSubjectNotes(
  auth: AuthenticatedContext,
  subjectId: string,
  semesterId: string,
) {
  if (auth.roleCode === "GURU") {
    await assertTeacherAssignedToSubject(auth, subjectId, semesterId);
  } else if (auth.roleCode === "SISWA") {
    throw new AppError("FORBIDDEN", "Siswa tidak dapat mengakses catatan guru mapel secara massal");
  }

  const { data, error } = await supabaseAdmin
    .from("TeacherSubjectReportNote")
    .select("*")
    .eq("subjectId", subjectId)
    .eq("semesterId", semesterId);
  if (error) throw error;
  return data ?? [];
}

export async function upsertTeacherSubjectNotes(
  auth: AuthenticatedContext,
  input: z.infer<typeof upsertSubjectNotesSchema>,
  ipAddress?: string | null,
) {
  await assertTeacherAssignedToSubject(auth, input.subjectId, input.semesterId);

  let effectiveTeacherId = auth.teacherId;
  if (!effectiveTeacherId) {
    const { data: anyAssign } = await supabaseAdmin
      .from("TeachingAssignment")
      .select("teacherId")
      .eq("subjectId", input.subjectId)
      .eq("semesterId", input.semesterId)
      .limit(1)
      .maybeSingle();
    if (!anyAssign?.teacherId) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Belum ada guru pengampu untuk mata pelajaran dan semester ini",
      );
    }
    effectiveTeacherId = anyAssign.teacherId;
  }

  const saved = await withPgTransaction(async (client) => {
    const out: unknown[] = [];
    for (const item of input.notes) {
      const res = await client.query(
        `INSERT INTO "TeacherSubjectReportNote" ("studentId", "subjectId", "semesterId", "teacherId", "noteText", "competencyPredicate")
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT ("studentId", "subjectId", "semesterId") DO UPDATE SET
           "teacherId" = EXCLUDED."teacherId",
           "noteText" = EXCLUDED."noteText",
           "competencyPredicate" = EXCLUDED."competencyPredicate",
           "updatedAt" = now()
         RETURNING *`,
        [
          item.studentId,
          input.subjectId,
          input.semesterId,
          effectiveTeacherId,
          item.noteText,
          item.competencyPredicate ?? null,
        ],
      );
      out.push(res.rows[0]!);
    }
    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'ERAPOR', 'UPSERT_SUBJECT_NOTES', 'TeacherSubjectReportNote', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        `${input.subjectId}:${input.semesterId}`,
        JSON.stringify({ count: out.length }),
        ipAddress ?? null,
      ],
    );
    return out;
  });

  return { savedCount: saved.length, notes: saved };
}

export async function listEraporTemplates() {
  const { data, error } = await supabaseAdmin
    .from("EraporTemplate")
    .select("*, uploadedBy:User(id, username, roleCode)")
    .order("isActive", { ascending: false })
    .order("updatedAt", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function uploadEraporTemplate(
  auth: AuthenticatedContext,
  params: {
    name: string;
    academicYearId?: string | null;
    headerTitle?: string | null;
    footerNote?: string | null;
    isActive?: boolean;
    filename: string;
    buffer: Buffer;
  },
  ipAddress?: string | null,
) {
  if (auth.roleCode !== "WAKIL_KEPALA_SEKOLAH" && auth.roleCode !== "ADMIN") {
    throw new AppError(
      "FORBIDDEN",
      "Hanya Wakil Kepala Sekolah Bidang Kurikulum atau Admin yang dapat mengunggah template E-Rapor",
    );
  }

  if (params.buffer.length === 0 || params.buffer.length > MAX_DOCUMENT_BYTES) {
    throw new AppError("VALIDATION_ERROR", "Ukuran file template maksimal 5 MB");
  }

  const mime = detectMagicMimeType(params.buffer, params.filename);
  if (
    mime !== "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" &&
    mime !== "application/pdf" &&
    mime !== "image/png" &&
    mime !== "image/jpeg"
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Template E-Rapor harus berupa file Excel (.xlsx), PDF, PNG, atau JPG yang valid",
    );
  }

  const saved = await getStorageAdapter().save(
    "erapor-templates",
    params.filename || `template-erapor-${Date.now()}.xlsx`,
    params.buffer,
  );
  const fileUrl = `/api/v1/files/${encodeFileId(saved.key)}`;
  const activate = params.isActive !== false;

  const created = await withPgTransaction(async (client) => {
    if (activate) {
      await client.query(`UPDATE "EraporTemplate" SET "isActive" = false WHERE "isActive" = true`);
    }
    const res = await client.query<{ id: string }>(
      `INSERT INTO "EraporTemplate" ("name", "academicYearId", "fileUrl", "fileName", "headerTitle", "footerNote", "isActive", "uploadedByUserId")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        params.name,
        params.academicYearId ?? null,
        fileUrl,
        params.filename,
        params.headerTitle ?? null,
        params.footerNote ?? null,
        activate,
        auth.userId,
      ],
    );
    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'ERAPOR', 'UPLOAD_ERAPOR_TEMPLATE', 'EraporTemplate', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        res.rows[0]!.id,
        JSON.stringify({ name: params.name, fileName: params.filename, isActive: activate }),
        ipAddress ?? null,
      ],
    );
    return res.rows[0]!;
  });

  return created;
}

export async function listHomeroomEvents() {
  const { data, error } = await supabaseAdmin
    .from("HomeroomAssignmentEvent")
    .select(
      `
      *,
      classRoom:ClassRoom(id, name, gradeLevel),
      academicYear:AcademicYear(id, name),
      semester:Semester(id, name),
      teacher:TeacherStaff(id, nip, fullName, signatureUrl)
    `,
    )
    .order("startsAt", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function upsertHomeroomEvent(
  auth: AuthenticatedContext,
  input: z.infer<typeof upsertHomeroomEventSchema>,
  ipAddress?: string | null,
) {
  if (auth.roleCode !== "WAKIL_KEPALA_SEKOLAH" && auth.roleCode !== "ADMIN") {
    throw new AppError(
      "FORBIDDEN",
      "Hanya Wakil Kepala Sekolah Bidang Kurikulum atau Admin yang dapat membuat Event Wali Kelas",
    );
  }

  let academicYearId = input.academicYearId;
  if (!academicYearId) {
    const { data: activeYear } = await supabaseAdmin
      .from("AcademicYear")
      .select("id")
      .eq("isActive", true)
      .limit(1)
      .maybeSingle();
    if (!activeYear?.id) {
      throw new AppError("VALIDATION_ERROR", "Tahun ajaran aktif belum disetel");
    }
    academicYearId = activeYear.id;
  }

  const { data: teacherRow } = await supabaseAdmin
    .from("TeacherStaff")
    .select("id, signatureUrl")
    .eq("id", input.teacherId)
    .maybeSingle();
  if (!teacherRow) {
    throw new AppError("NOT_FOUND", "Guru wali kelas tidak ditemukan");
  }

  const created = await withPgTransaction(async (client) => {
    if (input.status === "ACTIVE") {
      await client.query(
        `UPDATE "HomeroomAssignmentEvent"
         SET "status" = 'ENDED', "updatedAt" = now()
         WHERE "classRoomId" = $1 AND "status" = 'ACTIVE'`,
        [input.classRoomId],
      );
      await client.query(
        `UPDATE "ClassRoom" SET "homeroomTeacherId" = $1, "updatedAt" = now() WHERE id = $2`,
        [input.teacherId, input.classRoomId],
      );
    }

    const res = await client.query<{ id: string }>(
      `INSERT INTO "HomeroomAssignmentEvent" (
         "title", "classRoomId", "academicYearId", "semesterId",
         "teacherId", "signatureUrl", "startsAt", "endsAt", "status", "assignedByUserId", "notes"
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        input.title,
        input.classRoomId,
        academicYearId,
        input.semesterId ?? null,
        input.teacherId,
        teacherRow.signatureUrl ?? null,
        input.startsAt,
        input.endsAt,
        input.status,
        auth.userId,
        input.notes ?? null,
      ],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'ERAPOR', 'CREATE_HOMEROOM_EVENT', 'HomeroomAssignmentEvent', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        res.rows[0]!.id,
        JSON.stringify({
          classRoomId: input.classRoomId,
          teacherId: input.teacherId,
          status: input.status,
        }),
        ipAddress ?? null,
      ],
    );

    return res.rows[0]!;
  });

  return created;
}

export async function uploadSignatureOrStamp(
  auth: AuthenticatedContext,
  params: {
    kind: "WALAS_TEACHER" | "PRINCIPAL" | "SCHOOL_STAMP";
    teacherId?: string | null;
    filename: string;
    buffer: Buffer;
  },
  ipAddress?: string | null,
) {
  if (params.buffer.length === 0 || params.buffer.length > MAX_IMAGE_BYTES) {
    throw new AppError("VALIDATION_ERROR", "Ukuran gambar tanda tangan/stempel maksimal 2 MB");
  }
  const mime = detectMagicMimeType(params.buffer, params.filename);
  if (mime !== "image/png" && mime !== "image/jpeg") {
    throw new AppError(
      "VALIDATION_ERROR",
      "File tanda tangan & stempel harus berupa gambar PNG (disarankan transparan) atau JPEG agar tercetak rapi di PDF E-Rapor",
    );
  }

  if (params.kind === "PRINCIPAL" || params.kind === "SCHOOL_STAMP") {
    if (auth.roleCode !== "ADMIN" && auth.roleCode !== "WAKIL_KEPALA_SEKOLAH") {
      throw new AppError(
        "FORBIDDEN",
        "Hanya Admin atau Wakil Kepala Sekolah yang dapat mengunggah tanda tangan Kepala Sekolah / Stempel Sekolah",
      );
    }
    const saved = await getStorageAdapter().save(
      "erapor-signatures",
      `${params.kind.toLowerCase()}-${Date.now()}${mime === "image/png" ? ".png" : ".jpg"}`,
      params.buffer,
    );
    const url = `/api/v1/files/${encodeFileId(saved.key)}`;
    const col =
      params.kind === "PRINCIPAL" ? "principalSignatureUrl" : "schoolStampUrl";
    await supabaseAdmin
      .from("SchoolSetting")
      .update({ [col]: url })
      .eq("id", "default");
    await recordAuditLog({
      actorUserId: auth.userId,
      actorRole: auth.roleCode,
      module: "ERAPOR",
      action: "UPLOAD_SCHOOL_SIGNATURE_OR_STAMP",
      entityType: "SchoolSetting",
      entityId: "default",
      newValues: { kind: params.kind, url },
      ipAddress,
    });
    return { kind: params.kind, url };
  }

  // WALAS_TEACHER
  const targetTeacherId =
    auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH"
      ? (params.teacherId ?? auth.teacherId)
      : auth.teacherId;

  if (!targetTeacherId) {
    throw new AppError("VALIDATION_ERROR", "Akun guru / teacherId target tidak ditemukan");
  }
  if (auth.roleCode === "GURU" && auth.teacherId !== targetTeacherId) {
    throw new AppError("FORBIDDEN", "Anda hanya dapat mengunggah tanda tangan milik Anda sendiri");
  }

  const saved = await getStorageAdapter().save(
    "erapor-signatures",
    `walas-${targetTeacherId}-${Date.now()}${mime === "image/png" ? ".png" : ".jpg"}`,
    params.buffer,
  );
  const url = `/api/v1/files/${encodeFileId(saved.key)}`;

  await withPgTransaction(async (client) => {
    await client.query(
      `UPDATE "TeacherStaff" SET "signatureUrl" = $1, "updatedAt" = now() WHERE id = $2`,
      [url, targetTeacherId],
    );
    await client.query(
      `UPDATE "HomeroomAssignmentEvent" SET "signatureUrl" = $1, "updatedAt" = now()
       WHERE "teacherId" = $2 AND "status" = 'ACTIVE'`,
      [url, targetTeacherId],
    );
  });

  await recordAuditLog({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "ERAPOR",
    action: "UPLOAD_TEACHER_SIGNATURE",
    entityType: "TeacherStaff",
    entityId: targetTeacherId,
    newValues: { url },
    ipAddress,
  });

  return { kind: "WALAS_TEACHER", teacherId: targetTeacherId, url };
}

/**
 * Resolves a stored `/api/v1/files/<encoded>` URL directly from StorageAdapter
 * into a data URI for crisp offline PDF embedding via @react-pdf/renderer.
 */
export async function resolveStoredImageDataUri(
  fileUrl?: string | null,
): Promise<string | null> {
  if (!fileUrl) return null;
  if (fileUrl.startsWith("data:image/")) return fileUrl;
  const prefix = "/api/v1/files/";
  if (!fileUrl.startsWith(prefix)) return null;
  try {
    const fileId = fileUrl.slice(prefix.length);
    const key = decodeFileId(fileId);
    const buf = await getStorageAdapter().read(key);
    const mime = detectMagicMimeType(buf);
    if (mime !== "image/png" && mime !== "image/jpeg") return null;
    return `data:${mime};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}
