import { AppError } from "@/lib/api-response";
import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import type { ExamEventStatus, ProctorScreenShareStatus } from "@/lib/enums";
import {
  getLiveKitConfig,
  issueProctoringLiveKitToken,
} from "@/lib/media/livekit-adapter";
import type {
  MediaTokenRequestInput,
  ProctoringMediaEventInput,
} from "@/lib/validators/proctoring";
import { recordAuditLog } from "@/modules/auth/audit.service";
import {
  proctoringMediaTokenRateLimiter,
  proctoringScreenShareEventRateLimiter,
} from "@/modules/auth/rate-limit";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ALLOWED_MEDIA_ROLES = new Set([
  "SISWA",
  "GURU",
  "WAKIL_KEPALA_SEKOLAH",
  "ADMIN",
]);

const STUDENT_MEDIA_EVENTS = new Set([
  "SCREEN_SHARE_REQUESTED",
  "SCREEN_SHARE_GRANTED",
  "SCREEN_SHARE_DECLINED",
  "SCREEN_SHARE_STOPPED",
  "SCREEN_SHARE_UNSUPPORTED",
  "STREAM_CONNECTED",
  "STREAM_DISCONNECTED",
]);

const PROCTOR_MEDIA_EVENTS = new Set([
  "PROCTOR_OPENED_STREAM",
  "PROCTOR_CLOSED_STREAM",
]);

function assertValidUuid(value: string, label = "ID"): void {
  if (!UUID_REGEX.test(value)) {
    throw new AppError("VALIDATION_ERROR", `${label} tidak valid`);
  }
}

interface MediaRoomContext {
  id: string;
  examEventId: string;
  code: string;
  name: string;
  event:
    | {
        id: string;
        title: string;
        status: ExamEventStatus;
        startsAt: string;
        endsAt: string;
        eventExams?: Array<{ examId: string }>;
      }
    | Array<{
        id: string;
        title: string;
        status: ExamEventStatus;
        startsAt: string;
        endsAt: string;
        eventExams?: Array<{ examId: string }>;
      }>
    | null;
  proctors?: Array<{
    teacherId: string;
    teacher?: { id: string; fullName: string } | Array<{ id: string; fullName: string }> | null;
  }>;
  students?: Array<{
    studentId: string;
    participantNumber: string;
    student?: { id: string; fullName: string } | Array<{ id: string; fullName: string }> | null;
  }>;
}

async function fetchMediaRoomContext(roomId: string) {
  const { data, error } = await supabaseAdmin
    .from("ExamRoom")
    .select(
      `
      id, examEventId, code, name,
      event:ExamEvent(id, title, status, startsAt, endsAt, eventExams:ExamEventExam(examId)),
      proctors:ExamRoomProctor(teacherId, teacher:TeacherStaff(id, fullName)),
      students:ExamRoomStudent(studentId, participantNumber, student:Student(id, fullName))
    `,
    )
    .eq("id", roomId)
    .maybeSingle();

  if (error) throw error;
  if (!data) {
    throw new AppError("NOT_FOUND", "Ruang ujian tidak ditemukan");
  }

  const room = data as unknown as MediaRoomContext;
  const eventObj = Array.isArray(room.event) ? room.event[0] : room.event;
  if (!eventObj) {
    throw new AppError("NOT_FOUND", "Event ujian tidak ditemukan");
  }

  return { room, eventObj };
}

function assertActiveEventWindow(
  eventObj: { status: ExamEventStatus; startsAt: string; endsAt: string },
  now: Date,
): void {
  if (
    eventObj.status === "DRAFT" ||
    eventObj.status === "CLOSED" ||
    eventObj.status === "CANCELLED"
  ) {
    throw new AppError(
      "CONFLICT",
      `Sesi media pengawasan tidak aktif karena event berstatus ${eventObj.status}`,
    );
  }

  const endsAtMs = new Date(eventObj.endsAt).getTime();
  if (!Number.isFinite(endsAtMs) || now.getTime() > endsAtMs) {
    throw new AppError("CONFLICT", "Waktu event ujian telah berakhir");
  }

  if (eventObj.status === "PUBLISHED") {
    const startsAtMs = new Date(eventObj.startsAt).getTime();
    if (Number.isFinite(startsAtMs) && now.getTime() < startsAtMs) {
      throw new AppError(
        "CONFLICT",
        "Event ujian belum memasuki jadwal pelaksanaan",
      );
    }
  }
}

export async function issueRoomMediaToken(
  auth: AuthenticatedContext,
  roomId: string,
  input: MediaTokenRequestInput,
  ipAddress: string | null = null,
  configOverride?: Partial<{
    url: string;
    apiKey: string;
    apiSecret: string;
    defaultTtlSeconds: number;
  }>,
) {
  if (!ALLOWED_MEDIA_ROLES.has(auth.roleCode)) {
    throw new AppError(
      "FORBIDDEN",
      "Peran Anda tidak diizinkan mengakses sesi media pengawasan ujian",
    );
  }
  assertValidUuid(roomId, "ID ruang ujian");

  const rate = proctoringMediaTokenRateLimiter.check(auth.userId);
  if (!rate.allowed) {
    throw new AppError(
      "RATE_LIMITED",
      `Terlalu banyak permintaan token media. Coba lagi dalam ${rate.retryAfterSeconds} detik`,
      undefined,
      429,
    );
  }

  const now = new Date();
  const { room, eventObj } = await fetchMediaRoomContext(roomId);
  assertActiveEventWindow(eventObj, now);

  let tokenRole: "STUDENT" | "PROCTOR";
  let participantId: string;
  let participantDisplayName: string;

  if (auth.roleCode === "SISWA") {
    if (!auth.studentId) {
      throw new AppError("FORBIDDEN", "Profil siswa tidak ditemukan");
    }
    const placement = (room.students ?? []).find(
      (s) => s.studentId === auth.studentId,
    );
    if (!placement) {
      throw new AppError(
        "FORBIDDEN",
        "Anda tidak terdaftar pada ruang ujian ini",
      );
    }

    const examIds = (eventObj.eventExams ?? []).map((ee) => ee.examId);
    if (examIds.length === 0) {
      throw new AppError("CONFLICT", "Event belum memiliki ujian CBT terkait");
    }

    const { data: attempts, error: attErr } = await supabaseAdmin
      .from("ExamAttempt")
      .select("id, examId, examRoomId, status, expiresAt")
      .eq("studentId", auth.studentId)
      .in("examId", examIds);

    if (attErr) throw attErr;

    const matchingAttempts = (attempts ?? []) as Array<{
      id: string;
      examId: string;
      examRoomId: string | null;
      status: string;
      expiresAt: string;
    }>;

    const activeAttempt = input.attemptId
      ? matchingAttempts.find((a) => a.id === input.attemptId)
      : matchingAttempts.find((a) => a.status === "IN_PROGRESS");

    if (!activeAttempt || activeAttempt.status !== "IN_PROGRESS") {
      throw new AppError(
        "CONFLICT",
        "Anda harus memiliki sesi ujian yang sedang berlangsung untuk membagikan layar",
      );
    }

    if (activeAttempt.examRoomId && activeAttempt.examRoomId !== roomId) {
      throw new AppError(
        "FORBIDDEN",
        "Sesi ujian Anda terdaftar di ruang ujian yang berbeda",
      );
    }

    if (now.getTime() > new Date(activeAttempt.expiresAt).getTime() + 15_000) {
      throw new AppError("CONFLICT", "Waktu pengerjaan ujian Anda telah berakhir");
    }

    const stuObj = Array.isArray(placement.student)
      ? placement.student[0]
      : placement.student;
    tokenRole = "STUDENT";
    participantId = auth.studentId;
    participantDisplayName = `#${placement.participantNumber} ${stuObj?.fullName ?? auth.username}`;
  } else {
    // ADMIN and WAKIL_KEPALA_SEKOLAH also require explicit ExamRoomProctor assignment to view live streams
    if (!auth.teacherId) {
      throw new AppError(
        "FORBIDDEN",
        "Akses media ruang ujian memerlukan penugasan pengawas aktif pada ruang ini",
      );
    }
    const proctorRow = (room.proctors ?? []).find(
      (p) => p.teacherId === auth.teacherId,
    );
    if (!proctorRow) {
      throw new AppError(
        "FORBIDDEN",
        "Anda tidak memiliki penugasan pengawas aktif untuk melihat layar peserta di ruang ini",
      );
    }

    const tObj = Array.isArray(proctorRow.teacher)
      ? proctorRow.teacher[0]
      : proctorRow.teacher;
    tokenRole = "PROCTOR";
    participantId = auth.teacherId;
    participantDisplayName = tObj?.fullName ?? auth.username;
  }

  const issued = await issueProctoringLiveKitToken({
    role: tokenRole,
    examEventId: eventObj.id,
    examRoomId: room.id,
    participantId,
    participantDisplayName,
    eventEndsAt: eventObj.endsAt,
    now,
    configOverride,
  });

  await recordAuditLog({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "CBT",
    action: "ISSUE_MEDIA_TOKEN",
    entityType: "ExamRoom",
    entityId: roomId,
    newValues: {
      examEventId: eventObj.id,
      mediaRole: tokenRole,
      roomName: issued.roomName,
      participantIdentity: issued.participantIdentity,
      configured: issued.configured,
      ttlSeconds: issued.ttlSeconds,
    },
    ipAddress,
  });

  return {
    ...issued,
    eventId: eventObj.id,
    roomId: room.id,
    mode: issued.configured ? "LIVEKIT_SFU" : "STATUS_ONLY",
  };
}

function mapEventToScreenShareStatus(
  event: ProctoringMediaEventInput["event"],
): ProctorScreenShareStatus | null {
  switch (event) {
    case "SCREEN_SHARE_GRANTED":
    case "STREAM_CONNECTED":
      return "SHARING";
    case "SCREEN_SHARE_DECLINED":
      return "DECLINED";
    case "SCREEN_SHARE_STOPPED":
    case "STREAM_DISCONNECTED":
      return "STOPPED";
    case "SCREEN_SHARE_UNSUPPORTED":
      return "UNSUPPORTED";
    default:
      return null;
  }
}

export async function recordProctoringMediaEvent(
  auth: AuthenticatedContext,
  roomId: string,
  input: ProctoringMediaEventInput,
  ipAddress: string | null = null,
) {
  if (!ALLOWED_MEDIA_ROLES.has(auth.roleCode)) {
    throw new AppError(
      "FORBIDDEN",
      "Peran Anda tidak diizinkan mengirim event media pengawasan",
    );
  }
  assertValidUuid(roomId, "ID ruang ujian");

  const rate = proctoringScreenShareEventRateLimiter.check(auth.userId);
  if (!rate.allowed) {
    throw new AppError(
      "RATE_LIMITED",
      `Terlalu banyak pembaruan status media. Coba lagi dalam ${rate.retryAfterSeconds} detik`,
      undefined,
      429,
    );
  }

  const now = new Date();
  const { room, eventObj } = await fetchMediaRoomContext(roomId);
  if (eventObj.status === "DRAFT" || eventObj.status === "CANCELLED") {
    throw new AppError(
      "CONFLICT",
      `Event media tidak dapat dicatat saat event berstatus ${eventObj.status}`,
    );
  }

  let targetStudentId: string;
  let targetAttemptId: string | null = null;
  let severity: "INFO" | "WARNING" = "INFO";
  let defaultDetail: string;

  if (auth.roleCode === "SISWA") {
    if (!STUDENT_MEDIA_EVENTS.has(input.event)) {
      throw new AppError(
        "FORBIDDEN",
        "Siswa tidak diizinkan mengirim event khusus pengawas",
      );
    }
    if (!auth.studentId) {
      throw new AppError("FORBIDDEN", "Profil siswa tidak ditemukan");
    }
    const placed = (room.students ?? []).some(
      (s) => s.studentId === auth.studentId,
    );
    if (!placed) {
      throw new AppError(
        "FORBIDDEN",
        "Anda tidak terdaftar pada ruang ujian ini",
      );
    }

    // Never trust client-supplied studentId
    targetStudentId = auth.studentId;

    const examIds = (eventObj.eventExams ?? []).map((ee) => ee.examId);
    if (examIds.length > 0) {
      const { data: attempts, error: attErr } = await supabaseAdmin
        .from("ExamAttempt")
        .select("id, examRoomId, status")
        .eq("studentId", targetStudentId)
        .in("examId", examIds);
      if (attErr) throw attErr;

      const attList = (attempts ?? []) as Array<{
        id: string;
        examRoomId: string | null;
        status: string;
      }>;
      const matched = input.attemptId
        ? attList.find((a) => a.id === input.attemptId)
        : (attList.find((a) => a.examRoomId === roomId) ?? attList[0]);
      if (input.attemptId && !matched) {
        throw new AppError("FORBIDDEN", "Sesi ujian tidak cocok dengan peserta");
      }
      targetAttemptId = matched?.id ?? null;
    }

    if (
      input.event === "SCREEN_SHARE_DECLINED" ||
      input.event === "SCREEN_SHARE_STOPPED" ||
      input.event === "STREAM_DISCONNECTED"
    ) {
      severity = "WARNING";
    }

    const labelMap: Record<string, string> = {
      SCREEN_SHARE_REQUESTED: "Siswa membuka dialog permintaan izin berbagi layar",
      SCREEN_SHARE_GRANTED: "Siswa menyetujui izin berbagi layar",
      SCREEN_SHARE_DECLINED: "Siswa menolak atau membatalkan izin berbagi layar",
      SCREEN_SHARE_STOPPED: "Siswa menghentikan berbagi layar",
      SCREEN_SHARE_UNSUPPORTED: "Perangkat/browser siswa tidak mendukung berbagi layar",
      STREAM_CONNECTED: "Stream layar siswa terhubung ke media server",
      STREAM_DISCONNECTED: "Stream layar siswa terputus",
    };
    defaultDetail = labelMap[input.event] ?? input.event;
  } else {
    if (!PROCTOR_MEDIA_EVENTS.has(input.event)) {
      throw new AppError(
        "FORBIDDEN",
        "Pengawas hanya dapat mencatat event membuka/menutup tampilan layar peserta",
      );
    }
    if (
      !auth.teacherId ||
      !(room.proctors ?? []).some((p) => p.teacherId === auth.teacherId)
    ) {
      throw new AppError(
        "FORBIDDEN",
        "Anda tidak memiliki penugasan pengawas aktif untuk ruang ini",
      );
    }
    if (!input.studentId) {
      throw new AppError("VALIDATION_ERROR", "studentId wajib diisi");
    }
    assertValidUuid(input.studentId, "ID siswa");
    const enrolled = (room.students ?? []).some(
      (s) => s.studentId === input.studentId,
    );
    if (!enrolled) {
      throw new AppError(
        "NOT_FOUND",
        "Siswa tidak terdaftar pada ruang ujian ini",
      );
    }
    targetStudentId = input.studentId;
    defaultDetail =
      input.event === "PROCTOR_OPENED_STREAM"
        ? "Pengawas membuka tampilan fokus layar peserta"
        : "Pengawas menutup tampilan fokus layar peserta";
  }

  const nextShareStatus = mapEventToScreenShareStatus(input.event);
  const nowIso = now.toISOString();

  await withPgTransaction(async (client) => {
    if (nextShareStatus) {
      const nextConnection =
        input.event === "STREAM_CONNECTED" ||
        input.event === "SCREEN_SHARE_GRANTED"
          ? "ONLINE"
          : input.event === "STREAM_DISCONNECTED"
            ? "DISCONNECTED"
            : null;

      await client.query(
        `INSERT INTO "ProctorParticipantState" (
           "examEventId", "examRoomId", "studentId", "attemptId",
           "connectionStatus", "lastActivityAt",
           "screenShareStatus", "screenShareConsentAt", "screenShareUpdatedAt"
         ) VALUES (
           $1, $2, $3, $4,
           COALESCE($5::"ProctorConnectionStatus", 'ONLINE'::"ProctorConnectionStatus"),
           $6::timestamptz,
           $7::"ProctorScreenShareStatus",
           CASE WHEN $7 = 'SHARING' THEN $6::timestamptz ELSE NULL END,
           $6::timestamptz
         )
         ON CONFLICT ("examRoomId", "studentId")
         DO UPDATE SET
           "attemptId" = COALESCE(EXCLUDED."attemptId", "ProctorParticipantState"."attemptId"),
           "connectionStatus" = COALESCE($5::"ProctorConnectionStatus", "ProctorParticipantState"."connectionStatus"),
           "lastActivityAt" = $6::timestamptz,
           "screenShareStatus" = EXCLUDED."screenShareStatus",
           "screenShareConsentAt" = COALESCE("ProctorParticipantState"."screenShareConsentAt", EXCLUDED."screenShareConsentAt"),
           "screenShareUpdatedAt" = EXCLUDED."screenShareUpdatedAt"`,
        [
          eventObj.id,
          roomId,
          targetStudentId,
          targetAttemptId,
          nextConnection,
          nowIso,
          nextShareStatus,
        ],
      );
    }

    await client.query(
      `INSERT INTO "ExamProctorLog" (
         "examEventId", "examRoomId", "studentId", "attemptId",
         "actorUserId", "eventType", severity, detail, metadata
       ) VALUES ($1, $2, $3, $4, $5, $6, $7::"ProctorActivitySeverity", $8, $9::jsonb)`,
      [
        eventObj.id,
        roomId,
        targetStudentId,
        targetAttemptId,
        auth.userId,
        input.event,
        severity,
        input.detail ?? defaultDetail,
        JSON.stringify({
          liveKitConfigured: getLiveKitConfig().configured,
          actorRole: auth.roleCode,
        }),
      ],
    );
  });

  await recordAuditLog({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "CBT",
    action: input.event,
    entityType: "ProctorParticipantState",
    entityId: `${roomId}:${targetStudentId}`,
    newValues: {
      examEventId: eventObj.id,
      examRoomId: roomId,
      studentId: targetStudentId,
      screenShareStatus: nextShareStatus,
    },
    ipAddress,
  });

  return {
    recorded: true,
    event: input.event,
    screenShareStatus: nextShareStatus,
    recordedAt: nowIso,
  };
}
