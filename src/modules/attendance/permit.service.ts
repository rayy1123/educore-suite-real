import { z } from "zod";
import { toJakartaIsoDate } from "@/lib/utils";
import { AppError } from "@/lib/api-response";
import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import { getStorageAdapter } from "@/lib/storage";
import {
  detectMagicMimeType,
  encodeFileId,
  MAX_IMAGE_BYTES,
} from "@/lib/storage/magic-bytes";
import { getActiveDutyAssignment } from "@/modules/duty/duty.service";
import { dispatchNotification } from "@/modules/notifications/notification.service";
import { getSchoolSetting } from "@/modules/settings/settings.service";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";

export const createPermitSchema = z
  .object({
    permitType: z.enum(["SAKIT", "IZIN", "DISPENSASI"]),
    startDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal mulai harus YYYY-MM-DD"),
    endDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal selesai harus YYYY-MM-DD"),
    reason: z
      .string()
      .trim()
      .min(5, "Alasan surat minimal 5 karakter")
      .max(1000),
    attachmentBase64: z.string().max(4_000_000).optional().nullable(),
    attachmentName: z.string().trim().max(200).optional().nullable(),
    attachmentUrl: z.string().trim().max(500).optional().nullable(),
    studentId: z.string().uuid().optional(),
  })
  .strict()
  .refine((d) => d.endDate >= d.startDate, {
    message: "Tanggal selesai harus >= tanggal mulai",
    path: ["endDate"],
  });

export const forwardPermitSchema = z
  .object({
    piketNotes: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const resolvePermitSchema = z
  .object({
    decision: z.enum(["APPROVED", "REJECTED"]),
    walasNotes: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export type CreatePermitInput = z.infer<typeof createPermitSchema>;
export type ForwardPermitInput = z.infer<typeof forwardPermitSchema>;
export type ResolvePermitInput = z.infer<typeof resolvePermitSchema>;

function getJakartaClockHHMM(): { dateStr: string; hhmm: string } {
  const wib = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const hh = String(wib.getUTCHours()).padStart(2, "0");
  const mm = String(wib.getUTCMinutes()).padStart(2, "0");
  return {
    dateStr: toJakartaIsoDate(new Date()),
    hhmm: `${hh}:${mm}`,
  };
}

function expandIsoDateRange(startDate: string, endDate: string): string[] {
  const result: string[] = [];
  const cursor = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  let safety = 0;
  while (cursor <= end && safety < 14) {
    result.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    safety += 1;
  }
  return result;
}

/**
 * Checks active students without an AttendanceRecord past the configured school
 * attendance deadline (default 07:15 WIB) and sends Edu-Info Centre notification
 * instructing them to submit a Sakit / Izin / Dispensasi letter.
 */
export async function checkAndNotifyAttendanceDeadline(params?: {
  targetDate?: string;
  forceNotify?: boolean;
}) {
  const setting = await getSchoolSetting();
  const clock = getJakartaClockHHMM();
  const targetDate = params?.targetDate ?? clock.dateStr;
  const deadlineTime = String(setting.attendanceDeadlineTime ?? "07:15");
  const autoEnabled = Boolean(setting.autoNotifyAbsentAfterDeadline ?? true);

  if (!params?.forceNotify) {
    if (!autoEnabled) {
      return { skipped: true, reason: "autoNotifyAbsentAfterDeadline is disabled", notifiedCount: 0 };
    }
    if (clock.hhmm < deadlineTime) {
      return {
        skipped: true,
        reason: `Belum melewati batas jadwal absen (${clock.hhmm} < ${deadlineTime} WIB)`,
        notifiedCount: 0,
      };
    }
  }

  const { data: activeSemester } = await supabaseAdmin
    .from("Semester")
    .select("id, academicYearId")
    .eq("isActive", true)
    .limit(1)
    .maybeSingle();

  if (!activeSemester) {
    return { skipped: true, reason: "Semester aktif belum disetel", notifiedCount: 0 };
  }

  const [enrollmentsRes, sessionsRes, permitsRes] = await Promise.all([
    supabaseAdmin
      .from("ClassEnrollment")
      .select(
        "studentId, classRoomId, student:Student!inner(id, userId, fullName, status, deletedAt), classRoom:ClassRoom(name)",
      )
      .eq("academicYearId", activeSemester.academicYearId)
      .eq("isActive", true)
      .eq("student.status", "ACTIVE")
      .is("student.deletedAt", null),
    supabaseAdmin
      .from("AttendanceSession")
      .select("id, records:AttendanceRecord(studentId)")
      .eq("semesterId", activeSemester.id)
      .eq("date", targetDate),
    supabaseAdmin
      .from("AttendancePermitRequest")
      .select("studentId")
      .lte("startDate", targetDate)
      .gte("endDate", targetDate),
  ]);

  if (enrollmentsRes.error) throw enrollmentsRes.error;
  if (sessionsRes.error) throw sessionsRes.error;
  if (permitsRes.error) throw permitsRes.error;

  const presentOrRecordedStudentIds = new Set<string>();
  for (const s of sessionsRes.data ?? []) {
    const recs = (s.records ?? []) as Array<{ studentId: string }>;
    for (const r of recs) presentOrRecordedStudentIds.add(r.studentId);
  }
  const hasPermitStudentIds = new Set<string>(
    (permitsRes.data ?? []).map((p) => p.studentId),
  );

  // Deduplicate: do not re-send same deadline reminder to same user today
  const dayStartIso = new Date(`${targetDate}T00:00:00+07:00`).toISOString();
  const { data: existingNotifs } = await supabaseAdmin
    .from("Notification")
    .select("userId")
    .eq("module", "ATTENDANCE")
    .ilike("title", "%Edu-Info Centre%Batas Absen%")
    .gte("createdAt", dayStartIso);
  const alreadyNotifiedUsers = new Set<string>(
    (existingNotifs ?? []).map((n) => n.userId),
  );

  let notifiedCount = 0;
  for (const enr of enrollmentsRes.data ?? []) {
    if (presentOrRecordedStudentIds.has(enr.studentId)) continue;
    if (hasPermitStudentIds.has(enr.studentId)) continue;

    const stu = Array.isArray(enr.student) ? enr.student[0] : enr.student;
    if (!stu?.userId || alreadyNotifiedUsers.has(stu.userId)) continue;
    const cls = Array.isArray(enr.classRoom) ? enr.classRoom[0] : enr.classRoom;

    await dispatchNotification({
      userIds: [stu.userId],
      module: "ATTENDANCE",
      title: `Edu-Info Centre: Batas Absen ${deadlineTime} WIB Terlewati`,
      message: `Halo ${stu.fullName} (${cls?.name ?? "-"}), Anda belum tercatat melakukan absensi hingga pukul ${deadlineTime} WIB pada ${targetDate}. Segera lengkapi Surat Sakit / Izin / Dispensasi agar dapat diverifikasi Guru Piket dan Wali Kelas.`,
      actionUrl: "/attendance?tab=PERMIT",
    });
    alreadyNotifiedUsers.add(stu.userId);
    notifiedCount += 1;
  }

  return {
    skipped: false,
    targetDate,
    deadlineTime,
    notifiedCount,
  };
}

export async function listAttendancePermits(
  auth: AuthenticatedContext,
  statusFilter?: string,
) {
  let isActivePiket = false;
  if (auth.roleCode === "GURU" && auth.teacherId) {
    const duty = await getActiveDutyAssignment(auth);
    isActivePiket = Boolean(duty);
  }

  let query = supabaseAdmin
    .from("AttendancePermitRequest")
    .select(
      `
      *,
      student:Student(id, nis, fullName),
      classRoom:ClassRoom(id, name, homeroomTeacherId, homeroomTeacher:TeacherStaff(id, fullName, userId)),
      piketTeacher:TeacherStaff!AttendancePermitRequest_piketTeacherId_fkey(id, fullName),
      walasTeacher:TeacherStaff!AttendancePermitRequest_walasTeacherId_fkey(id, fullName)
    `,
    )
    .order("createdAt", { ascending: false })
    .limit(100);

  if (statusFilter) {
    query = query.eq("status", statusFilter);
  }

  if (auth.roleCode === "SISWA") {
    if (!auth.studentId) {
      throw new AppError("FORBIDDEN", "Akun siswa tidak terhubung");
    }
    query = query.eq("studentId", auth.studentId);
  }

  const { data, error } = await query;
  if (error) throw error;

  let rows = data ?? [];
  if (auth.roleCode === "GURU") {
    rows = rows.filter((row) => {
      const cls = Array.isArray(row.classRoom) ? row.classRoom[0] : row.classRoom;
      const isHomeroom = Boolean(
        auth.teacherId && cls?.homeroomTeacherId === auth.teacherId,
      );
      if (isActivePiket) {
        return row.status === "SUBMITTED_TO_PIKET" || isHomeroom;
      }
      return isHomeroom;
    });
  }

  return rows.map((row) => {
    const cls = Array.isArray(row.classRoom) ? row.classRoom[0] : row.classRoom;
    const isHomeroom = Boolean(
      auth.teacherId && cls?.homeroomTeacherId === auth.teacherId,
    );
    const canForwardAsPiket =
      row.status === "SUBMITTED_TO_PIKET" &&
      (isActivePiket ||
        auth.roleCode === "ADMIN" ||
        auth.roleCode === "WAKIL_KEPALA_SEKOLAH");
    const canResolveAsWalas =
      row.status === "FORWARDED_TO_WALAS" &&
      (isHomeroom ||
        auth.roleCode === "ADMIN" ||
        auth.roleCode === "WAKIL_KEPALA_SEKOLAH");

    return {
      ...row,
      canForwardAsPiket,
      canResolveAsWalas,
    };
  });
}

export async function submitAttendancePermit(
  auth: AuthenticatedContext,
  input: CreatePermitInput,
  ipAddress: string | null = null,
) {
  let targetStudentId = input.studentId;
  if (auth.roleCode === "SISWA") {
    if (!auth.studentId) {
      throw new AppError("FORBIDDEN", "Akun siswa tidak terhubung");
    }
    targetStudentId = auth.studentId;
  } else if (!targetStudentId) {
    throw new AppError("VALIDATION_ERROR", "studentId wajib diisi");
  }

  const spanDays = expandIsoDateRange(input.startDate, input.endDate);
  if (spanDays.length > 14) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Rentang surat izin maksimal 14 hari per pengajuan",
    );
  }

  const [enrollmentRes, semesterRes, studentRes] = await Promise.all([
    supabaseAdmin
      .from("ClassEnrollment")
      .select("classRoomId, classRoom:ClassRoom(id, name, homeroomTeacherId)")
      .eq("studentId", targetStudentId)
      .eq("isActive", true)
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from("Semester")
      .select("id")
      .eq("isActive", true)
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from("Student")
      .select("id, nis, fullName")
      .eq("id", targetStudentId)
      .maybeSingle(),
  ]);

  if (enrollmentRes.error) throw enrollmentRes.error;
  if (semesterRes.error) throw semesterRes.error;
  if (studentRes.error) throw studentRes.error;

  if (!enrollmentRes.data || !semesterRes.data || !studentRes.data) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Siswa belum terdaftar pada kelas atau semester aktif",
    );
  }

  let attachmentUrl = input.attachmentUrl ?? null;
  if (input.attachmentBase64) {
    const stripped = input.attachmentBase64
      .trim()
      .replace(/^data:[^;]+;base64,/, "");
    const buffer = Buffer.from(stripped, "base64");
    if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Ukuran lampiran surat izin maksimal 2 MB",
      );
    }
    const detected = detectMagicMimeType(buffer);
    if (
      detected !== "image/jpeg" &&
      detected !== "image/png" &&
      detected !== "image/webp" &&
      detected !== "application/pdf"
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Lampiran surat harus berupa JPG, PNG, WebP, atau PDF yang valid",
      );
    }
    const ext =
      detected === "application/pdf"
        ? ".pdf"
        : detected === "image/png"
          ? ".png"
          : detected === "image/webp"
            ? ".webp"
            : ".jpg";
    const saved = await getStorageAdapter().save(
      "attendance-permits",
      `permit-${targetStudentId}-${Date.now()}${ext}`,
      buffer,
    );
    attachmentUrl = `/api/v1/files/${encodeFileId(saved.key)}`;
  }

  const permitId = await withPgTransaction(async (client) => {
    const res = await client.query<{ id: string }>(
      `INSERT INTO "AttendancePermitRequest" (
         "studentId", "classRoomId", "semesterId", "permitType",
         "startDate", "endDate", "reason", "attachmentUrl", "status"
       )
       VALUES ($1, $2, $3, $4, $5::date, $6::date, $7, $8, 'SUBMITTED_TO_PIKET')
       RETURNING id`,
      [
        targetStudentId,
        enrollmentRes.data!.classRoomId,
        semesterRes.data!.id,
        input.permitType,
        input.startDate,
        input.endDate,
        input.reason,
        attachmentUrl,
      ],
    );

    const insertedId = res.rows[0]!.id;

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'ATTENDANCE', 'SUBMIT_PERMIT_TO_PIKET', 'AttendancePermitRequest', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        insertedId,
        JSON.stringify({
          studentId: targetStudentId,
          permitType: input.permitType,
          startDate: input.startDate,
          endDate: input.endDate,
        }),
        ipAddress,
      ],
    );

    return insertedId;
  });

  // Notify active Guru Piket (or fallback Wakasek / Admin) so permit is processed immediately
  const nowIso = new Date().toISOString();
  const { data: activeAssignments } = await supabaseAdmin
    .from("DutyEventAssignment")
    .select(
      "teacher:TeacherStaff(userId), dutyEvent:DutyEvent!inner(status, startsAt, endsAt)",
    )
    .eq("dutyEvent.status", "ACTIVE")
    .lte("dutyEvent.startsAt", nowIso)
    .gte("dutyEvent.endsAt", nowIso);

  const recipientUserIds = new Set<string>();
  for (const row of activeAssignments ?? []) {
    const t = Array.isArray(row.teacher) ? row.teacher[0] : row.teacher;
    if (t?.userId) recipientUserIds.add(t.userId);
  }

  if (recipientUserIds.size === 0) {
    const { data: fallbackLeaders } = await supabaseAdmin
      .from("User")
      .select("id")
      .in("roleCode", ["WAKIL_KEPALA_SEKOLAH", "ADMIN"])
      .eq("isActive", true)
      .is("deletedAt", null);
    for (const u of fallbackLeaders ?? []) recipientUserIds.add(u.id);
  }

  const cls = Array.isArray(enrollmentRes.data.classRoom)
    ? enrollmentRes.data.classRoom[0]
    : enrollmentRes.data.classRoom;

  if (recipientUserIds.size > 0) {
    await dispatchNotification({
      userIds: Array.from(recipientUserIds),
      module: "ATTENDANCE",
      title: `Surat ${input.permitType} Baru Menunggu Guru Piket`,
      message: `${studentRes.data.fullName} (${cls?.name ?? "-"}) mengajukan surat ${input.permitType} untuk ${input.startDate} s.d. ${input.endDate}. Harap verifikasi dan teruskan ke Wali Kelas.`,
      actionUrl: "/attendance?tab=PERMIT",
    });
  }

  return { id: permitId, status: "SUBMITTED_TO_PIKET" };
}

export async function forwardPermitToWalas(
  auth: AuthenticatedContext,
  permitId: string,
  input: ForwardPermitInput,
  ipAddress: string | null = null,
) {
  let allowed = auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH";
  if (auth.roleCode === "GURU" && auth.teacherId) {
    const duty = await getActiveDutyAssignment(auth);
    if (duty) allowed = true;
  }
  if (!allowed) {
    throw new AppError(
      "FORBIDDEN",
      "Hanya Guru Piket aktif, Wakil Kepala Sekolah, atau Admin yang dapat meneruskan surat ke Wali Kelas.",
    );
  }

  const { data: existing, error: findErr } = await supabaseAdmin
    .from("AttendancePermitRequest")
    .select(
      "id, status, permitType, startDate, endDate, studentId, classRoomId, student:Student(fullName, userId), classRoom:ClassRoom(name, homeroomTeacherId, homeroomTeacher:TeacherStaff(id, userId, fullName))",
    )
    .eq("id", permitId)
    .maybeSingle();

  if (findErr) throw findErr;
  if (!existing) {
    throw new AppError("NOT_FOUND", "Surat keterangan absen tidak ditemukan");
  }
  if (existing.status !== "SUBMITTED_TO_PIKET") {
    throw new AppError(
      "CONFLICT",
      `Surat berstatus ${existing.status} dan tidak berada pada antrean Guru Piket.`,
    );
  }

  await withPgTransaction(async (client) => {
    await client.query(
      `UPDATE "AttendancePermitRequest"
       SET "status" = 'FORWARDED_TO_WALAS',
           "piketTeacherId" = $1,
           "piketUserId" = $2,
           "piketNotes" = $3,
           "forwardedToWalasAt" = now(),
           "updatedAt" = now()
       WHERE id = $4`,
      [auth.teacherId, auth.userId, input.piketNotes ?? null, permitId],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'ATTENDANCE', 'FORWARD_PERMIT_TO_WALAS', 'AttendancePermitRequest', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        permitId,
        JSON.stringify({ piketNotes: input.piketNotes ?? null }),
        ipAddress,
      ],
    );
  });

  const stu = Array.isArray(existing.student) ? existing.student[0] : existing.student;
  const cls = Array.isArray(existing.classRoom) ? existing.classRoom[0] : existing.classRoom;
  const walas = cls?.homeroomTeacher
    ? Array.isArray(cls.homeroomTeacher)
      ? cls.homeroomTeacher[0]
      : cls.homeroomTeacher
    : null;

  if (walas?.userId) {
    await dispatchNotification({
      userIds: [walas.userId],
      module: "ATTENDANCE",
      title: `Surat ${existing.permitType} Diteruskan dari Guru Piket`,
      message: `Guru Piket meneruskan pengajuan ${existing.permitType} milik ${stu?.fullName ?? "Siswa"} (${cls?.name ?? "-"}) tanggal ${existing.startDate} s.d. ${existing.endDate}. Mohon tinjau & putuskan status absensi.`,
      actionUrl: "/attendance?tab=PERMIT",
    });
  }

  if (stu?.userId) {
    await dispatchNotification({
      userIds: [stu.userId],
      module: "ATTENDANCE",
      title: "Surat Anda Diteruskan ke Wali Kelas",
      message: `Pengajuan ${existing.permitType} (${existing.startDate}) telah diverifikasi Guru Piket dan diteruskan ke Wali Kelas ${walas?.fullName ?? ""}.`,
      actionUrl: "/attendance?tab=PERMIT",
    });
  }

  return { id: permitId, status: "FORWARDED_TO_WALAS" };
}

export async function resolvePermitByWalas(
  auth: AuthenticatedContext,
  permitId: string,
  input: ResolvePermitInput,
  ipAddress: string | null = null,
) {
  const { data: existing, error: findErr } = await supabaseAdmin
    .from("AttendancePermitRequest")
    .select(
      "id, status, permitType, startDate, endDate, studentId, classRoomId, semesterId, student:Student(fullName, userId), classRoom:ClassRoom(name, homeroomTeacherId)",
    )
    .eq("id", permitId)
    .maybeSingle();

  if (findErr) throw findErr;
  if (!existing) {
    throw new AppError("NOT_FOUND", "Surat keterangan absen tidak ditemukan");
  }

  const cls = Array.isArray(existing.classRoom) ? existing.classRoom[0] : existing.classRoom;
  const isHomeroom = Boolean(auth.teacherId && cls?.homeroomTeacherId === auth.teacherId);
  const isLeader = auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH";

  if (!isHomeroom && !isLeader) {
    throw new AppError(
      "FORBIDDEN",
      "Hanya Wali Kelas terkait, Wakil Kepala Sekolah, atau Admin yang dapat menyetujui/menolak surat izin ini.",
    );
  }

  if (
    existing.status !== "FORWARDED_TO_WALAS" &&
    existing.status !== "SUBMITTED_TO_PIKET"
  ) {
    throw new AppError(
      "CONFLICT",
      `Surat ini sudah diproses dengan status ${existing.status}.`,
    );
  }

  const attendanceStatus =
    existing.permitType === "SAKIT"
      ? "SAKIT"
      : existing.permitType === "IZIN"
        ? "IZIN"
        : "HADIR";

  const dates = expandIsoDateRange(existing.startDate, existing.endDate);

  await withPgTransaction(async (client) => {
    await client.query(
      `UPDATE "AttendancePermitRequest"
       SET "status" = $1,
           "walasTeacherId" = $2,
           "walasUserId" = $3,
           "walasNotes" = $4,
           "resolvedAt" = now(),
           "updatedAt" = now()
       WHERE id = $5`,
      [input.decision, auth.teacherId, auth.userId, input.walasNotes ?? null, permitId],
    );

    if (input.decision === "APPROVED") {
      const weekdayDates = dates.filter((d) => {
        const day = new Date(`${d.slice(0, 10)}T00:00:00Z`).getUTCDay();
        return day !== 0 && day !== 6;
      });
      for (const d of weekdayDates) {
        const sessRes = await client.query<{ id: string }>(
          `SELECT id FROM "AttendanceSession"
           WHERE "classRoomId" = $1 AND "semesterId" = $2 AND "scope" = 'DAILY' AND "date" = $3::date AND "teachingAssignmentId" IS NULL
           LIMIT 1`,
          [existing.classRoomId, existing.semesterId, d],
        );
        let sessionId = sessRes.rows[0]?.id;
        if (!sessionId) {
          const insSess = await client.query<{ id: string }>(
            `INSERT INTO "AttendanceSession" ("scope", "classRoomId", "semesterId", "teachingAssignmentId", "date", "recordedByUserId")
             VALUES ('DAILY', $1, $2, NULL, $3::date, $4)
             RETURNING id`,
            [existing.classRoomId, existing.semesterId, d, auth.userId],
          );
          sessionId = insSess.rows[0]!.id;
        }

        const noteText =
          existing.permitType === "DISPENSASI"
            ? `Dispensasi disetujui Wali Kelas${input.walasNotes ? `: ${input.walasNotes}` : ""}`
            : `Surat ${existing.permitType} disetujui Wali Kelas${input.walasNotes ? `: ${input.walasNotes}` : ""}`;

        await client.query(
          `INSERT INTO "AttendanceRecord" ("sessionId", "studentId", "status", "notes", "verificationMethod")
           VALUES ($1, $2, $3, $4, 'PERMIT_APPROVED')
           ON CONFLICT ("sessionId", "studentId")
           DO UPDATE SET "status" = $3, "notes" = $4, "verificationMethod" = 'PERMIT_APPROVED', "updatedAt" = now()`,
          [sessionId, existing.studentId, attendanceStatus, noteText],
        );
      }
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'ATTENDANCE', 'RESOLVE_PERMIT_WALAS', 'AttendancePermitRequest', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        permitId,
        JSON.stringify({ decision: input.decision, dates, attendanceStatus }),
        ipAddress,
      ],
    );
  });

  const stu = Array.isArray(existing.student) ? existing.student[0] : existing.student;
  if (stu?.userId) {
    await dispatchNotification({
      userIds: [stu.userId],
      module: "ATTENDANCE",
      title:
        input.decision === "APPROVED"
          ? `Surat ${existing.permitType} Disetujui Wali Kelas`
          : `Surat ${existing.permitType} Ditolak Wali Kelas`,
      message:
        input.decision === "APPROVED"
          ? `Pengajuan ${existing.permitType} (${existing.startDate} s.d. ${existing.endDate}) disetujui. Status kehadiran tercatat sebagai ${attendanceStatus}.`
          : `Pengajuan ${existing.permitType} (${existing.startDate}) ditolak Wali Kelas.${input.walasNotes ? ` Alasan: ${input.walasNotes}` : ""}`,
      actionUrl: "/attendance?tab=PERMIT",
    });
  }

  return { id: permitId, status: input.decision };
}
