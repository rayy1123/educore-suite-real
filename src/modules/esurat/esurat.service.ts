import React from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import { recordAuditLog } from "@/modules/auth/audit.service";
import {
  assertStudentAccess,
  type AuthenticatedContext,
} from "@/modules/auth/rbac.guard";
import type {
  CreateLetterInput,
  CreateLetterTemplateInput,
  ListLettersQuery,
} from "@/lib/validators/esurat";
import { LetterPdfDocument } from "@/modules/esurat/esurat-pdf";

const ROMAN_MONTHS = [
  "I",
  "II",
  "III",
  "IV",
  "V",
  "VI",
  "VII",
  "VIII",
  "IX",
  "X",
  "XI",
  "XII",
] as const;

/**
 * Pure helper: formats sequential letter reference number as
 * {seq}/{categoryCode}/{schoolCode}/{monthRoman}/{year}.
 */
export function formatLetterReferenceNumber(
  seq: number,
  categoryCode: string,
  schoolCode: string,
  date: Date,
): string {
  const paddedSeq = String(seq).padStart(3, "0");
  const monthRoman = ROMAN_MONTHS[date.getMonth()] ?? "I";
  const year = date.getFullYear();
  return `${paddedSeq}/${categoryCode.toUpperCase()}/${schoolCode.toUpperCase()}/${monthRoman}/${year}`;
}

/**
 * Pure helper: replaces mustache-style {{placeholder}} tokens in a template.
 */
export function renderTemplatePlaceholders(
  template: string,
  vars: Record<string, string>,
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) => {
    return Object.prototype.hasOwnProperty.call(vars, key)
      ? (vars[key] ?? "")
      : "";
  });
}

function htmlToPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

export async function listTemplates() {
  const { data, error } = await supabaseAdmin
    .from("LetterTemplate")
    .select("*")
    .order("isActive", { ascending: false })
    .order("code", { ascending: true });

  if (error) {
    throw error;
  }
  return data ?? [];
}

export async function createTemplate(
  auth: AuthenticatedContext,
  input: CreateLetterTemplateInput,
  ipAddress?: string | null,
) {
  const { data: existing, error: findErr } = await supabaseAdmin
    .from("LetterTemplate")
    .select("id")
    .eq("code", input.code)
    .maybeSingle();

  if (findErr) {
    throw findErr;
  }
  if (existing) {
    throw new AppError(
      "CONFLICT",
      `Template dengan kode ${input.code} sudah ada`,
    );
  }

  const { data: template, error: createErr } = await supabaseAdmin
    .from("LetterTemplate")
    .insert({
      code: input.code,
      name: input.name,
      categoryCode: input.categoryCode,
      bodyHtml: input.bodyHtml,
      isActive: input.isActive,
    })
    .select("*")
    .single();

  if (createErr || !template) {
    throw createErr ?? new Error("Failed to create letter template");
  }

  await recordAuditLog({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "ESURAT",
    action: "CREATE",
    entityType: "LetterTemplate",
    entityId: template.id,
    newValues: { code: template.code, categoryCode: template.categoryCode },
    ipAddress,
  });

  return template;
}

export async function listLetters(
  auth: AuthenticatedContext,
  query: ListLettersQuery,
) {
  const { page, limit, direction, categoryCode, search } = query;

  if (auth.roleCode === "SISWA" && !auth.studentId) {
    return {
      items: [],
      meta: { page, limit, total: 0, totalPages: 0 },
    };
  }

  let q = supabaseAdmin
    .from("Letter")
    .select(
      `
      *,
      template:LetterTemplate(id, code, name),
      relatedStudent:Student(id, nis, fullName),
      createdByUser:User(id, username, roleCode),
      sanctionCases:SanctionCase(id, tier, status)
    `,
      { count: "exact" },
    );

  if (auth.roleCode === "SISWA" && auth.studentId) {
    q = q.eq("relatedStudentId", auth.studentId);
  }
  if (direction) {
    q = q.eq("direction", direction);
  }
  if (categoryCode) {
    q = q.eq("categoryCode", categoryCode);
  }
  if (search) {
    q = q.or(
      `referenceNumber.ilike.%${search}%,subject.ilike.%${search}%,recipientOrSender.ilike.%${search}%`,
    );
  }

  const skip = (page - 1) * limit;
  const { data, count, error } = await q
    .order("letterDate", { ascending: false })
    .order("createdAt", { ascending: false })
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

export async function createLetter(
  auth: AuthenticatedContext,
  input: CreateLetterInput,
  ipAddress?: string | null,
) {
  const letterDate = new Date(input.letterDate);
  const year = letterDate.getFullYear();
  const yearStart = new Date(year, 0, 1).toISOString();
  const yearEnd = new Date(year, 11, 31).toISOString();

  const [schoolRes, countRes, templateRes] = await Promise.all([
    supabaseAdmin
      .from("SchoolSetting")
      .select("npsn, schoolName")
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from("Letter")
      .select("id", { count: "exact", head: true })
      .gte("letterDate", yearStart)
      .lte("letterDate", yearEnd),
    input.templateId
      ? supabaseAdmin
          .from("LetterTemplate")
          .select("*")
          .eq("id", input.templateId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (schoolRes.error) throw schoolRes.error;
  if (countRes.error) throw countRes.error;
  if (templateRes.error) throw templateRes.error;

  const schoolSetting = schoolRes.data;
  const yearCount = countRes.count ?? 0;
  const template = templateRes.data;

  if (input.templateId && !template) {
    throw new AppError("NOT_FOUND", "Template surat tidak ditemukan");
  }

  if (input.sanctionCaseId) {
    const { data: sanction, error: sanctionErr } = await supabaseAdmin
      .from("SanctionCase")
      .select("id")
      .eq("id", input.sanctionCaseId)
      .maybeSingle();

    if (sanctionErr) throw sanctionErr;
    if (!sanction) {
      throw new AppError("NOT_FOUND", "Kasus sanksi tidak ditemukan");
    }
  }

  const schoolCode = schoolSetting?.npsn?.trim() || "SMK-EC";
  const seq = yearCount + 1;
  const referenceNumber = formatLetterReferenceNumber(
    seq,
    input.categoryCode,
    schoolCode,
    letterDate,
  );

  let enrichedVars: Record<string, string> = { ...(input.templateVars ?? {}) };
  if (input.relatedStudentId && !enrichedVars.className) {
    const { data: enr } = await supabaseAdmin
      .from("ClassEnrollment")
      .select("classRoom:ClassRoom(name)")
      .eq("studentId", input.relatedStudentId)
      .eq("isActive", true)
      .limit(1)
      .maybeSingle();
    const cls = enr?.classRoom as unknown as { name: string } | Array<{ name: string }> | null;
    const className = Array.isArray(cls) ? (cls[0]?.name ?? "-") : (cls?.name ?? "-");
    enrichedVars = { ...enrichedVars, className };
  }

  let finalContentHtml = input.contentHtml ?? null;
  if (!finalContentHtml && template) {
    finalContentHtml = renderTemplatePlaceholders(
      template.bodyHtml,
      enrichedVars,
    );
  } else if (finalContentHtml && Object.keys(enrichedVars).length > 0) {
    finalContentHtml = renderTemplatePlaceholders(finalContentHtml, enrichedVars);
  }

  const createdLetterId = await withPgTransaction(async (client) => {
    const letterRes = await client.query<{ id: string }>(
      `INSERT INTO "Letter" (
         "referenceNumber", "direction", "categoryCode", "subject",
         "recipientOrSender", "letterDate", "contentHtml", "fileUrl",
         "templateId", "relatedStudentId", "createdByUserId"
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id`,
      [
        referenceNumber,
        input.direction,
        input.categoryCode,
        input.subject,
        input.recipientOrSender,
        letterDate,
        finalContentHtml,
        input.fileUrl || null,
        input.templateId ?? null,
        input.relatedStudentId ?? null,
        auth.userId,
      ],
    );
    const letterId = letterRes.rows[0]!.id;

    if (input.sanctionCaseId) {
      await client.query(
        `UPDATE "SanctionCase" SET "letterId" = $1, "updatedAt" = NOW() WHERE id = $2`,
        [letterId, input.sanctionCaseId],
      );
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'ESURAT', 'CREATE', 'Letter', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        letterId,
        JSON.stringify({
          referenceNumber,
          direction: input.direction,
          categoryCode: input.categoryCode,
          sanctionCaseId: input.sanctionCaseId ?? null,
        }),
        ipAddress ?? null,
      ],
    );

    return letterId;
  });

  const { data: created, error: fetchErr } = await supabaseAdmin
    .from("Letter")
    .select(
      `
      *,
      template:LetterTemplate(id, code, name),
      relatedStudent:Student(id, nis, fullName),
      createdByUser:User(id, username, roleCode)
    `,
    )
    .eq("id", createdLetterId)
    .single();

  if (fetchErr || !created) {
    throw fetchErr ?? new Error("Failed to fetch created letter");
  }

  return created;
}

export async function getLetterPdfBuffer(
  auth: AuthenticatedContext,
  letterId: string,
): Promise<{ buffer: Buffer; filename: string }> {
  const { data: letter, error: letterErr } = await supabaseAdmin
    .from("Letter")
    .select(
      `
      *,
      relatedStudent:Student(id, fullName, nis)
    `,
    )
    .eq("id", letterId)
    .maybeSingle();

  if (letterErr) {
    throw letterErr;
  }
  if (!letter) {
    throw new AppError("NOT_FOUND", "Surat tidak ditemukan");
  }

  if (auth.roleCode === "SISWA") {
    if (!letter.relatedStudentId) {
      throw new AppError("FORBIDDEN", "Akses surat ditolak");
    }
    assertStudentAccess(auth, letter.relatedStudentId);
  }

  const { data: schoolSetting, error: schoolErr } = await supabaseAdmin
    .from("SchoolSetting")
    .select("*")
    .limit(1)
    .maybeSingle();

  if (schoolErr) {
    throw schoolErr;
  }

  const bodyText = letter.contentHtml
    ? htmlToPlainText(letter.contentHtml)
    : `Perihal: ${letter.subject}\nKepada/Dari: ${letter.recipientOrSender}`;

  const letterDateText =
    letter.letterDate instanceof Date
      ? letter.letterDate.toISOString().slice(0, 10)
      : String(letter.letterDate).slice(0, 10);

  const docElement = React.createElement(LetterPdfDocument, {
    schoolName: schoolSetting?.schoolName ?? "SMK EduCore Nusantara",
    schoolAddress: schoolSetting?.address ?? null,
    schoolPhone: schoolSetting?.phone ?? null,
    schoolEmail: schoolSetting?.email ?? null,
    principalName: schoolSetting?.principalName ?? null,
    principalNip: schoolSetting?.principalNip ?? null,
    referenceNumber: letter.referenceNumber,
    direction: letter.direction,
    categoryCode: letter.categoryCode,
    subject: letter.subject,
    recipientOrSender: letter.recipientOrSender,
    letterDateText,
    bodyText,
  });

  const buffer = await renderToBuffer(
    docElement as Parameters<typeof renderToBuffer>[0],
  );

  const safeRef = letter.referenceNumber.replace(/[^a-zA-Z0-9_-]/g, "_");
  return {
    buffer: Buffer.from(buffer),
    filename: `surat-${safeRef}.pdf`,
  };
}
