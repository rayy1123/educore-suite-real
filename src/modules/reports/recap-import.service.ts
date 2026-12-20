import ExcelJS from "exceljs";
import Papa from "papaparse";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import { recordAuditLog } from "@/modules/auth/audit.service";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";

export type RecapImportType = "STUDENTS" | "ATTENDANCE" | "EPOIN";
export type RecapTemplateKey = "students" | "attendance" | "epoin";

const MAX_RECAP_FILE_BYTES = 5 * 1024 * 1024;

const studentRecapRowSchema = z.object({
  nis: z.string().trim().min(3, "NIS minimal 3 karakter"),
  fullName: z.string().trim().min(2, "Nama lengkap minimal 2 karakter"),
  gender: z.enum(["L", "P"]).default("L"),
  nisn: z.string().trim().optional(),
  birthPlace: z.string().trim().optional(),
  birthDate: z.string().trim().optional(),
  className: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  address: z.string().trim().optional(),
});

const attendanceRecapRowSchema = z.object({
  nis: z.string().trim().min(3, "NIS minimal 3 karakter"),
  status: z.enum(["HADIR", "IZIN", "SAKIT", "ALPHA"], {
    errorMap: () => ({ message: "Status harus HADIR, IZIN, SAKIT, atau ALPHA" }),
  }),
  date: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(Date.parse(v)), "Format tanggal tidak valid (YYYY-MM-DD)"),
  notes: z.string().trim().optional(),
});

const epoinRecapRowSchema = z.object({
  nis: z.string().trim().min(3, "NIS minimal 3 karakter"),
  categoryCode: z.string().trim().min(1, "Kode kategori poin wajib diisi"),
  occurredAt: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(Date.parse(v)), "Format tanggal occurredAt tidak valid"),
  notes: z.string().trim().optional(),
});

export interface RecapParsedRowPreview {
  rowNumber: number;
  valid: boolean;
  errors: string[];
  raw: Record<string, string>;
}

function normalizeHeaderKey(header: string): string {
  return header.trim().toLowerCase().replace(/[\s_-]+/g, "");
}

function normalizeRowKeys(row: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(row)) {
    const norm = normalizeHeaderKey(k);
    if (!norm) continue;
    out[norm] = v === null || v === undefined ? "" : String(v).trim();
  }
  return out;
}

/**
 * Auto-detect recap type from normalized column headers.
 */
export function detectRecapType(headers: string[]): RecapImportType {
  const normalized = new Set(headers.map(normalizeHeaderKey));

  if (normalized.has("nis") && normalized.has("fullname")) {
    return "STUDENTS";
  }
  if (normalized.has("nis") && normalized.has("status") && normalized.has("date")) {
    return "ATTENDANCE";
  }
  if (
    normalized.has("nis") &&
    normalized.has("categorycode") &&
    normalized.has("occurredat")
  ) {
    return "EPOIN";
  }

  throw new AppError(
    "VALIDATION_ERROR",
    "Header kolom tidak dikenali. Gunakan kolom wajib: STUDENTS (nis, fullName), ATTENDANCE (nis, status, date), atau EPOIN (nis, categoryCode, occurredAt).",
  );
}

export function getRecapTemplateCsv(template: RecapTemplateKey): {
  filename: string;
  content: string;
} {
  if (template === "students") {
    return {
      filename: "template-rekap-siswa.csv",
      content: [
        "nis,nisn,fullName,gender,birthPlace,birthDate,className,phone,address",
        "2026101,0081234567,Ahmad Fauzi,L,Bandung,2010-05-12,X RPL 1,081234567890,Jl. Merdeka No. 1",
        "2026102,0081234568,Siti Rahmawati,P,Jakarta,2010-08-21,X RPL 1,081234567891,Jl. Sudirman No. 2",
      ].join("\n"),
    };
  }
  if (template === "attendance") {
    return {
      filename: "template-rekap-absensi.csv",
      content: [
        "nis,status,date,notes",
        "2026101,HADIR,2026-08-10,Tepat waktu",
        "2026102,SAKIT,2026-08-10,Surat keterangan dokter",
      ].join("\n"),
    };
  }
  return {
    filename: "template-rekap-epoin.csv",
    content: [
      "nis,categoryCode,occurredAt,notes",
      "2026101,ACH-01,2026-08-10,Juara Lomba LKS",
      "2026102,VIO-01,2026-08-10,Terlambat apel pagi",
    ].join("\n"),
  };
}

async function parseRecapFile(
  file: File,
): Promise<{ headers: string[]; rows: Record<string, unknown>[] }> {
  if (file.size === 0) {
    throw new AppError("VALIDATION_ERROR", "File rekap kosong");
  }
  if (file.size > MAX_RECAP_FILE_BYTES) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Ukuran file melebihi batas maksimal 5 MB",
    );
  }

  const fileName = file.name.toLowerCase();

  if (fileName.endsWith(".csv")) {
    const text = await file.text();
    const parsed = Papa.parse<Record<string, unknown>>(text, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim(),
    });
    if (parsed.errors.length > 0 && parsed.data.length === 0) {
      throw new AppError("VALIDATION_ERROR", "Gagal membaca file CSV", [
        { message: parsed.errors[0]?.message ?? "Format CSV tidak valid" },
      ]);
    }
    const headers = parsed.meta.fields ?? Object.keys(parsed.data[0] ?? {});
    return { headers, rows: parsed.data };
  }

  if (fileName.endsWith(".xlsx")) {
    const buffer = await file.arrayBuffer();
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    const worksheet = workbook.worksheets[0];
    if (!worksheet) {
      throw new AppError("VALIDATION_ERROR", "Worksheet Excel tidak ditemukan");
    }

    const headers: string[] = [];
    const rows: Record<string, unknown>[] = [];

    worksheet.eachRow((row, rowNumber) => {
      const values = row.values as unknown[];
      if (rowNumber === 1) {
        for (let i = 1; i < values.length; i += 1) {
          headers.push(String(values[i] ?? "").trim());
        }
        return;
      }
      const obj: Record<string, unknown> = {};
      let hasValue = false;
      for (let i = 1; i <= headers.length; i += 1) {
        const key = headers[i - 1];
        if (!key) continue;
        const val = values[i];
        if (val !== undefined && val !== null && String(val).trim() !== "") {
          hasValue = true;
        }
        obj[key] = val ?? "";
      }
      if (hasValue) rows.push(obj);
    });

    return { headers, rows };
  }

  throw new AppError(
    "VALIDATION_ERROR",
    "Format file harus .csv atau .xlsx",
  );
}

export async function importRecapData(
  auth: AuthenticatedContext,
  file: File,
  dryRun: boolean,
  ipAddress?: string | null,
) {
  const { headers, rows: rawRows } = await parseRecapFile(file);
  if (rawRows.length === 0) {
    throw new AppError("VALIDATION_ERROR", "Tidak ada baris data pada file");
  }

  const detectedType = detectRecapType(headers);
  const parsedRows: RecapParsedRowPreview[] = [];
  const validStudents: Array<z.infer<typeof studentRecapRowSchema>> = [];
  const validAttendance: Array<z.infer<typeof attendanceRecapRowSchema>> = [];
  const validEpoin: Array<z.infer<typeof epoinRecapRowSchema>> = [];

  for (let i = 0; i < rawRows.length; i += 1) {
    const rowNumber = i + 2;
    const norm = normalizeRowKeys(rawRows[i] ?? {});

    if (detectedType === "STUDENTS") {
      const candidate = {
        nis: norm.nis ?? "",
        fullName: norm.fullname ?? "",
        gender: (norm.gender || "L").toUpperCase(),
        nisn: norm.nisn || undefined,
        birthPlace: norm.birthplace || undefined,
        birthDate: norm.birthdate || undefined,
        className: norm.classname || undefined,
        phone: norm.phone || undefined,
        address: norm.address || undefined,
      };
      const res = studentRecapRowSchema.safeParse(candidate);
      if (!res.success) {
        parsedRows.push({
          rowNumber,
          valid: false,
          errors: res.error.issues.map(
            (iss) => `${iss.path.join(".") || "row"}: ${iss.message}`,
          ),
          raw: norm,
        });
      } else {
        parsedRows.push({ rowNumber, valid: true, errors: [], raw: norm });
        validStudents.push(res.data);
      }
    } else if (detectedType === "ATTENDANCE") {
      const candidate = {
        nis: norm.nis ?? "",
        status: (norm.status || "").toUpperCase(),
        date: norm.date ?? "",
        notes: norm.notes || undefined,
      };
      const res = attendanceRecapRowSchema.safeParse(candidate);
      if (!res.success) {
        parsedRows.push({
          rowNumber,
          valid: false,
          errors: res.error.issues.map(
            (iss) => `${iss.path.join(".") || "row"}: ${iss.message}`,
          ),
          raw: norm,
        });
      } else {
        parsedRows.push({ rowNumber, valid: true, errors: [], raw: norm });
        validAttendance.push(res.data);
      }
    } else {
      const candidate = {
        nis: norm.nis ?? "",
        categoryCode: norm.categorycode ?? "",
        occurredAt: norm.occurredat ?? "",
        notes: norm.notes || undefined,
      };
      const res = epoinRecapRowSchema.safeParse(candidate);
      if (!res.success) {
        parsedRows.push({
          rowNumber,
          valid: false,
          errors: res.error.issues.map(
            (iss) => `${iss.path.join(".") || "row"}: ${iss.message}`,
          ),
          raw: norm,
        });
      } else {
        parsedRows.push({ rowNumber, valid: true, errors: [], raw: norm });
        validEpoin.push(res.data);
      }
    }
  }

  const validCount = parsedRows.filter((r) => r.valid).length;
  const errorCount = parsedRows.length - validCount;

  if (dryRun) {
    return {
      dryRun: true,
      detectedType,
      headers,
      totalRows: parsedRows.length,
      validCount,
      errorCount,
      rows: parsedRows.slice(0, 100),
    };
  }

  if (validCount === 0 || errorCount > 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Import rekap dibatalkan karena terdapat ${errorCount} baris tidak valid`,
      parsedRows
        .filter((r) => !r.valid)
        .slice(0, 10)
        .map((r) => ({
          field: `row_${r.rowNumber}`,
          message: r.errors.join("; "),
        })),
    );
  }

  let processedCount = 0;

  if (detectedType === "STUDENTS") {
    const nisList = validStudents.map((s) => s.nis);
    const [existingRes, activeYearRes] = await Promise.all([
      supabaseAdmin
        .from("Student")
        .select("id, nis")
        .in("nis", nisList),
      supabaseAdmin
        .from("AcademicYear")
        .select("id")
        .eq("isActive", true)
        .limit(1)
        .maybeSingle(),
    ]);

    if (existingRes.error) throw existingRes.error;
    if (activeYearRes.error) throw activeYearRes.error;

    const existingMap = new Map(
      (existingRes.data ?? []).map((s) => [s.nis, s.id]),
    );

    const classRoomMap = new Map<string, string>();
    if (activeYearRes.data) {
      const { data: classes, error: clsErr } = await supabaseAdmin
        .from("ClassRoom")
        .select("id, name")
        .eq("academicYearId", activeYearRes.data.id);
      if (clsErr) throw clsErr;
      for (const c of classes ?? []) {
        classRoomMap.set(c.name.trim().toLowerCase(), c.id);
      }
    }

    for (const row of validStudents) {
      const existingId = existingMap.get(row.nis);
      let studentId = existingId;

      if (existingId) {
        const { error: updErr } = await supabaseAdmin
          .from("Student")
          .update({
            fullName: row.fullName,
            gender: row.gender,
            nisn: row.nisn ?? null,
            birthPlace: row.birthPlace ?? null,
            birthDate: row.birthDate ? new Date(row.birthDate).toISOString() : null,
            phone: row.phone ?? null,
            address: row.address ?? null,
          })
          .eq("id", existingId);
        if (updErr) throw updErr;
      } else {
        const { data: inserted, error: insErr } = await supabaseAdmin
          .from("Student")
          .insert({
            nis: row.nis,
            fullName: row.fullName,
            gender: row.gender,
            nisn: row.nisn ?? null,
            birthPlace: row.birthPlace ?? null,
            birthDate: row.birthDate ? new Date(row.birthDate).toISOString() : null,
            phone: row.phone ?? null,
            address: row.address ?? null,
            status: "ACTIVE",
          })
          .select("id")
          .single();
        if (insErr) throw insErr;
        studentId = inserted.id;
      }

      if (studentId && row.className && activeYearRes.data) {
        const classRoomId = classRoomMap.get(row.className.trim().toLowerCase());
        if (classRoomId) {
          await supabaseAdmin.from("ClassEnrollment").upsert(
            {
              studentId,
              classRoomId,
              academicYearId: activeYearRes.data.id,
              isActive: true,
            },
            { onConflict: "studentId,academicYearId" },
          );
        }
      }

      processedCount += 1;
    }
  } else if (detectedType === "ATTENDANCE") {
    const nisList = Array.from(new Set(validAttendance.map((a) => a.nis)));
    const [studentsRes, semesterRes] = await Promise.all([
      supabaseAdmin
        .from("Student")
        .select("id, nis, enrollments:ClassEnrollment(classRoomId, isActive)")
        .in("nis", nisList)
        .is("deletedAt", null),
      supabaseAdmin
        .from("Semester")
        .select("id")
        .eq("isActive", true)
        .limit(1)
        .maybeSingle(),
    ]);

    if (studentsRes.error) throw studentsRes.error;
    if (semesterRes.error) throw semesterRes.error;
    if (!semesterRes.data) {
      throw new AppError("VALIDATION_ERROR", "Semester aktif belum dikonfigurasi");
    }

    const studentMap = new Map<
      string,
      { id: string; classRoomId: string | null }
    >();
    for (const st of studentsRes.data ?? []) {
      const enrollments = (st.enrollments ?? []) as Array<{
        classRoomId: string;
        isActive: boolean;
      }>;
      const activeEnroll = enrollments.find((e) => e.isActive) ?? enrollments[0];
      studentMap.set(st.nis, {
        id: st.id,
        classRoomId: activeEnroll?.classRoomId ?? null,
      });
    }

    // Group attendance rows by classRoomId + date
    const sessionGroups = new Map<
      string,
      {
        classRoomId: string;
        dateKey: string;
        records: Array<{ studentId: string; status: string; notes: string | null }>;
      }
    >();

    for (const row of validAttendance) {
      const st = studentMap.get(row.nis);
      if (!st || !st.classRoomId) {
        throw new AppError(
          "VALIDATION_ERROR",
          `Siswa dengan NIS ${row.nis} tidak ditemukan atau belum memiliki kelas aktif`,
        );
      }
      const dateKey = new Date(row.date).toISOString().slice(0, 10);
      const groupKey = `${st.classRoomId}::${dateKey}`;
      let group = sessionGroups.get(groupKey);
      if (!group) {
        group = { classRoomId: st.classRoomId, dateKey, records: [] };
        sessionGroups.set(groupKey, group);
      }
      group.records.push({
        studentId: st.id,
        status: row.status,
        notes: row.notes ?? null,
      });
    }

    for (const group of sessionGroups.values()) {
      const { data: existingSess, error: findErr } = await supabaseAdmin
        .from("AttendanceSession")
        .select("id")
        .eq("classRoomId", group.classRoomId)
        .eq("semesterId", semesterRes.data.id)
        .eq("scope", "DAILY")
        .eq("date", group.dateKey)
        .is("teachingAssignmentId", null)
        .limit(1)
        .maybeSingle();

      if (findErr) throw findErr;

      let sessionId = existingSess?.id;
      if (!sessionId) {
        const { data: newSess, error: insSessErr } = await supabaseAdmin
          .from("AttendanceSession")
          .insert({
            scope: "DAILY",
            classRoomId: group.classRoomId,
            semesterId: semesterRes.data.id,
            date: group.dateKey,
            recordedByUserId: auth.userId,
          })
          .select("id")
          .single();
        if (insSessErr) throw insSessErr;
        sessionId = newSess.id;
      }

      const upsertPayload = group.records.map((r) => ({
        sessionId,
        studentId: r.studentId,
        status: r.status,
        notes: r.notes,
      }));

      const { error: recErr } = await supabaseAdmin
        .from("AttendanceRecord")
        .upsert(upsertPayload, { onConflict: "sessionId,studentId" });
      if (recErr) throw recErr;

      processedCount += group.records.length;
    }
  } else {
    // EPOIN
    const nisList = Array.from(new Set(validEpoin.map((e) => e.nis)));
    const catCodes = Array.from(new Set(validEpoin.map((e) => e.categoryCode)));

    const [studentsRes, categoriesRes] = await Promise.all([
      supabaseAdmin
        .from("Student")
        .select("id, nis")
        .in("nis", nisList)
        .is("deletedAt", null),
      supabaseAdmin
        .from("PointCategory")
        .select("id, code, type, points")
        .in("code", catCodes),
    ]);

    if (studentsRes.error) throw studentsRes.error;
    if (categoriesRes.error) throw categoriesRes.error;

    const studentMap = new Map(
      (studentsRes.data ?? []).map((s) => [s.nis, s.id]),
    );
    const categoryMap = new Map(
      (categoriesRes.data ?? []).map((c) => [c.code, c]),
    );

    const nowIso = new Date().toISOString();
    const insertRows = validEpoin.map((row) => {
      const studentId = studentMap.get(row.nis);
      if (!studentId) {
        throw new AppError(
          "VALIDATION_ERROR",
          `Siswa dengan NIS ${row.nis} tidak ditemukan`,
        );
      }
      const cat = categoryMap.get(row.categoryCode);
      if (!cat) {
        throw new AppError(
          "VALIDATION_ERROR",
          `Kategori E-Poin dengan kode ${row.categoryCode} tidak ditemukan`,
        );
      }
      return {
        studentId,
        categoryId: cat.id,
        type: cat.type,
        pointsSnapshot: cat.points,
        occurredAt: new Date(row.occurredAt).toISOString(),
        notes: row.notes ?? null,
        status: "APPROVED",
        recordedByUserId: auth.userId,
        approvedByUserId: auth.userId,
        approvedAt: nowIso,
      };
    });

    const { error: insErr } = await supabaseAdmin
      .from("PointRecord")
      .insert(insertRows);
    if (insErr) throw insErr;

    processedCount = insertRows.length;
  }

  await recordAuditLog({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "REPORTS",
    action: "RECAP_IMPORT",
    entityType: detectedType,
    entityId: detectedType,
    newValues: {
      detectedType,
      totalRows: parsedRows.length,
      processedCount,
      fileName: file.name,
    },
    ipAddress,
  });

  return {
    dryRun: false,
    detectedType,
    totalRows: parsedRows.length,
    processedCount,
  };
}
