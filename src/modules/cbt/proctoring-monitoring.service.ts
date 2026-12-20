import { AppError } from "@/lib/api-response";
import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import type { ExamEventStatus, ProctorScreenShareStatus } from "@/lib/enums";
import type {
  CreateProctorNoteInput,
  MonitoringDisplayStatus,
  RoomMonitoringQuery,
  UpdateParticipantFlagInput,
} from "@/lib/validators/proctoring";
import { recordAuditLog } from "@/modules/auth/audit.service";
import { proctoringMutationRateLimiter } from "@/modules/auth/rate-limit";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const DEFAULT_HEARTBEAT_TIMEOUT_SECONDS = 45;

export function getHeartbeatTimeoutMs(): number {
  const parsed = Number.parseInt(
    process.env.PROCTOR_HEARTBEAT_TIMEOUT_SECONDS ?? "",
    10,
  );
  const seconds =
    Number.isFinite(parsed) && parsed >= 15 && parsed <= 300
      ? parsed
      : DEFAULT_HEARTBEAT_TIMEOUT_SECONDS;
  return seconds * 1000;
}

function assertValidUuid(value: string, label = "ID"): void {
  if (!UUID_REGEX.test(value)) {
    throw new AppError("VALIDATION_ERROR", `${label} tidak valid`);
  }
}

function assertStaffOrProctorViewer(auth: AuthenticatedContext): void {
  if (
    auth.roleCode !== "ADMIN" &&
    auth.roleCode !== "WAKIL_KEPALA_SEKOLAH" &&
    auth.roleCode !== "GURU"
  ) {
    throw new AppError(
      "FORBIDDEN",
      "Hanya pengawas atau pimpinan berwenang yang dapat mengakses monitoring ujian",
    );
  }
}

function assertProctorMonitorMutationAllowed(auth: AuthenticatedContext): void {
  assertStaffOrProctorViewer(auth);
  const rate = proctoringMutationRateLimiter.check(auth.userId);
  if (!rate.allowed) {
    throw new AppError(
      "RATE_LIMITED",
      `Terlalu banyak permintaan pengawasan. Coba lagi dalam ${rate.retryAfterSeconds} detik`,
      undefined,
      429,
    );
  }
}

export type MonitoringWorkStatus =
  | "NOT_STARTED"
  | "IN_PROGRESS"
  | "SUBMITTED"
  | "EXPIRED";

export type MonitoringConnectionStatus = "OFFLINE" | "ONLINE" | "DISCONNECTED";

export type ParticipantDisplayStatus = Exclude<MonitoringDisplayStatus, "ALL">;

export function deriveParticipantMonitoringStatus(params: {
  attempt: {
    status: string;
    startedAt: string | Date;
    expiresAt: string | Date;
    submittedAt?: string | Date | null;
  } | null;
  state: {
    connectionStatus?: string | null;
    lastHeartbeatAt?: string | Date | null;
    flaggedForReview?: boolean | null;
  } | null;
  nowMs?: number;
  heartbeatTimeoutMs?: number;
}): {
  workStatus: MonitoringWorkStatus;
  connectionStatus: MonitoringConnectionStatus;
  displayStatus: ParticipantDisplayStatus;
  flaggedForReview: boolean;
  remainingSeconds: number | null;
} {
  const nowMs = params.nowMs ?? Date.now();
  const heartbeatTimeoutMs =
    params.heartbeatTimeoutMs ?? getHeartbeatTimeoutMs();
  const flaggedForReview = Boolean(params.state?.flaggedForReview);

  const att = params.attempt;
  if (!att) {
    return {
      workStatus: "NOT_STARTED",
      connectionStatus: "OFFLINE",
      displayStatus: flaggedForReview ? "FLAGGED" : "NOT_STARTED",
      flaggedForReview,
      remainingSeconds: null,
    };
  }

  if (att.status === "SUBMITTED" || att.status === "GRADED") {
    return {
      workStatus: "SUBMITTED",
      connectionStatus: "OFFLINE",
      displayStatus: "SUBMITTED",
      flaggedForReview,
      remainingSeconds: 0,
    };
  }

  const expiresAtMs = new Date(att.expiresAt).getTime();
  if (
    att.status === "EXPIRED" ||
    (att.status === "IN_PROGRESS" &&
      Number.isFinite(expiresAtMs) &&
      nowMs > expiresAtMs + 15_000)
  ) {
    return {
      workStatus: "EXPIRED",
      connectionStatus: "OFFLINE",
      displayStatus: "EXPIRED",
      flaggedForReview,
      remainingSeconds: 0,
    };
  }

  const remainingSeconds = Number.isFinite(expiresAtMs)
    ? Math.max(0, Math.floor((expiresAtMs - nowMs) / 1000))
    : null;

  const hbRaw = params.state?.lastHeartbeatAt;
  const hbMs = hbRaw ? new Date(hbRaw).getTime() : NaN;
  const isHeartbeatFresh =
    Number.isFinite(hbMs) &&
    nowMs - hbMs <= heartbeatTimeoutMs &&
    params.state?.connectionStatus !== "DISCONNECTED";

  const connectionStatus: MonitoringConnectionStatus = isHeartbeatFresh
    ? "ONLINE"
    : "DISCONNECTED";

  // Disconnection must NEVER be treated automatically as flagged/cheating
  const displayStatus: ParticipantDisplayStatus =
    connectionStatus === "DISCONNECTED"
      ? "DISCONNECTED"
      : flaggedForReview
        ? "FLAGGED"
        : "IN_PROGRESS";

  return {
    workStatus: "IN_PROGRESS",
    connectionStatus,
    displayStatus,
    flaggedForReview,
    remainingSeconds,
  };
}

interface RoomContextRaw {
  id: string;
  examEventId: string;
  code: string;
  name: string;
  location: string | null;
  capacity: number;
  displayOrder: number;
  event:
    | {
        id: string;
        title: string;
        status: ExamEventStatus;
        startsAt: string;
        endsAt: string;
        eventExams?: Array<{
          examId: string;
          exam?:
            | {
                id: string;
                title: string;
                durationMinutes: number;
                status: string;
                subject?:
                  | { id: string; code: string; name: string }
                  | Array<{ id: string; code: string; name: string }>
                  | null;
                examQuestions?: Array<{ id: string }>;
              }
            | Array<{
                id: string;
                title: string;
                durationMinutes: number;
                status: string;
                subject?:
                  | { id: string; code: string; name: string }
                  | Array<{ id: string; code: string; name: string }>
                  | null;
                examQuestions?: Array<{ id: string }>;
              }>
            | null;
        }>;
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
    id: string;
    teacherId: string;
    isLeadProctor: boolean;
    teacher?:
      | { id: string; nip: string; fullName: string }
      | Array<{ id: string; nip: string; fullName: string }>
      | null;
  }>;
  students?: Array<{
    id: string;
    seatNumber: number;
    participantNumber: string;
    studentId: string;
    student?:
      | {
          id: string;
          nis: string;
          fullName: string;
          enrollments?: Array<{
            id: string;
            isActive: boolean;
            classRoom?:
              | { id: string; name: string }
              | Array<{ id: string; name: string }>
              | null;
          }>;
        }
      | Array<{ id: string; nis: string; fullName: string }>
      | null;
  }>;
}

async function fetchAuthorizedRoomForMonitoring(
  auth: AuthenticatedContext,
  roomId: string,
) {
  assertStaffOrProctorViewer(auth);
  assertValidUuid(roomId, "ID ruang ujian");

  const { data: rawRoom, error } = await supabaseAdmin
    .from("ExamRoom")
    .select(
      `
      id, examEventId, code, name, location, capacity, displayOrder,
      event:ExamEvent(
        id, title, status, startsAt, endsAt,
        eventExams:ExamEventExam(
          examId,
          exam:Exam(
            id, title, durationMinutes, status,
            subject:Subject(id, code, name),
            examQuestions:ExamQuestion(id)
          )
        )
      ),
      proctors:ExamRoomProctor(id, teacherId, isLeadProctor, teacher:TeacherStaff(id, nip, fullName)),
      students:ExamRoomStudent(
        id, seatNumber, participantNumber, studentId,
        student:Student(
          id, nis, fullName,
          enrollments:ClassEnrollment(id, isActive, classRoom:ClassRoom(id, name))
        )
      )
    `,
    )
    .eq("id", roomId)
    .maybeSingle();

  if (error) throw error;
  if (!rawRoom) {
    throw new AppError("NOT_FOUND", "Ruang ujian tidak ditemukan");
  }

  const room = rawRoom as unknown as RoomContextRaw;
  const eventObj = Array.isArray(room.event) ? room.event[0] : room.event;
  if (!eventObj) {
    throw new AppError("NOT_FOUND", "Event ujian tidak ditemukan");
  }

  const proctors = room.proctors ?? [];
  if (auth.roleCode === "GURU") {
    if (!auth.teacherId) {
      throw new AppError("FORBIDDEN", "Profil guru pengawas tidak ditemukan");
    }
    const isAssigned = proctors.some((p) => p.teacherId === auth.teacherId);
    if (!isAssigned) {
      throw new AppError(
        "FORBIDDEN",
        "Anda hanya dapat memantau ruang ujian yang ditugaskan kepada Anda",
      );
    }
    if (eventObj.status === "DRAFT" || eventObj.status === "CANCELLED") {
      throw new AppError(
        "FORBIDDEN",
        "Event ujian belum aktif atau telah dibatalkan",
      );
    }
  }

  return { room, eventObj };
}

type AttemptSummaryRow = {
  id: string;
  examId: string;
  examRoomId: string | null;
  studentId: string;
  status: string;
  startedAt: string;
  expiresAt: string;
  submittedAt: string | null;
  tabSwitchCount: number;
  fullscreenExitCount: number;
};

type StateRow = {
  id: string;
  examRoomId: string;
  studentId: string;
  attemptId: string | null;
  connectionStatus: string;
  flaggedForReview: boolean;
  flagReason: string | null;
  flaggedByTeacherId: string | null;
  flaggedAt: string | null;
  lastHeartbeatAt: string | null;
  lastActivityAt: string | null;
  screenShareStatus?: ProctorScreenShareStatus | null;
  screenShareConsentAt?: string | null;
  screenShareUpdatedAt?: string | null;
  updatedAt: string;
  flaggedByTeacher?:
    | { id: string; fullName: string }
    | Array<{ id: string; fullName: string }>
    | null;
};

function selectBestAttemptForStudent(
  attempts: AttemptSummaryRow[],
  roomId: string,
  examIds: string[],
): AttemptSummaryRow | null {
  const matching = attempts.filter((a) => examIds.includes(a.examId));
  if (matching.length === 0) return null;
  const exactRoom = matching.find((a) => a.examRoomId === roomId);
  if (exactRoom) return exactRoom;
  return matching
    .slice()
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0]!;
}

export async function getRoomMonitoringSnapshot(
  auth: AuthenticatedContext,
  roomId: string,
  query: RoomMonitoringQuery,
) {
  const { room, eventObj } = await fetchAuthorizedRoomForMonitoring(auth, roomId);
  const now = new Date();
  const nowMs = now.getTime();
  const heartbeatTimeoutMs = getHeartbeatTimeoutMs();

  const sortedStudents = (room.students ?? [])
    .slice()
    .sort((a, b) => a.seatNumber - b.seatNumber);

  const eventExams =
    (eventObj as {
      eventExams?: Array<{
        examId: string;
        exam?:
          | {
              id: string;
              title: string;
              durationMinutes: number;
              status: string;
              subject?:
                | { id: string; code: string; name: string }
                | Array<{ id: string; code: string; name: string }>
                | null;
              examQuestions?: Array<{ id: string }>;
            }
          | Array<{
              id: string;
              title: string;
              durationMinutes: number;
              status: string;
              subject?:
                | { id: string; code: string; name: string }
                | Array<{ id: string; code: string; name: string }>
                | null;
              examQuestions?: Array<{ id: string }>;
            }>
          | null;
      }>;
    }).eventExams ?? [];

  const examIds = eventExams.map((ee) => ee.examId);
  const examTitleById = new Map<string, string>();
  const questionCountByExamId = new Map<string, number>();

  for (const ee of eventExams) {
    const ex = Array.isArray(ee.exam) ? ee.exam[0] : ee.exam;
    if (ex) {
      examTitleById.set(ex.id, ex.title);
      questionCountByExamId.set(ex.id, ex.examQuestions?.length ?? 0);
    }
  }

  const studentIds = sortedStudents.map((s) => s.studentId);

  // Batch fetch states and attempts (zero N+1, never fetching ExamAnswer payload)
  const [statesRes, attemptsRes] = await Promise.all([
    studentIds.length > 0
      ? supabaseAdmin
          .from("ProctorParticipantState")
          .select(
            "id, examRoomId, studentId, attemptId, connectionStatus, flaggedForReview, flagReason, flaggedByTeacherId, flaggedAt, lastHeartbeatAt, lastActivityAt, screenShareStatus, screenShareConsentAt, screenShareUpdatedAt, updatedAt, flaggedByTeacher:TeacherStaff(id, fullName)",
          )
          .eq("examRoomId", roomId)
      : Promise.resolve({ data: [], error: null }),
    studentIds.length > 0 && examIds.length > 0
      ? supabaseAdmin
          .from("ExamAttempt")
          .select(
            "id, examId, examRoomId, studentId, status, startedAt, expiresAt, submittedAt, tabSwitchCount, fullscreenExitCount",
          )
          .in("examId", examIds)
          .in("studentId", studentIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (statesRes.error) throw statesRes.error;
  if (attemptsRes.error) throw attemptsRes.error;

  const stateByStudentId = new Map<string, StateRow>();
  for (const st of (statesRes.data ?? []) as StateRow[]) {
    stateByStudentId.set(st.studentId, st);
  }

  const attemptsByStudentId = new Map<string, AttemptSummaryRow[]>();
  for (const att of (attemptsRes.data ?? []) as AttemptSummaryRow[]) {
    const arr = attemptsByStudentId.get(att.studentId) ?? [];
    arr.push(att);
    attemptsByStudentId.set(att.studentId, arr);
  }

  const allParticipants = sortedStudents.map((rs) => {
    const stObj = Array.isArray(rs.student) ? rs.student[0] : rs.student;
    const enrollments =
      (stObj as {
        enrollments?: Array<{
          isActive: boolean;
          classRoom?: { id: string; name: string } | Array<{ id: string; name: string }> | null;
        }>;
      } | null)?.enrollments ?? [];
    const activeEnr = enrollments.find((e) => e.isActive) ?? enrollments[0];
    const classObj = activeEnr?.classRoom
      ? Array.isArray(activeEnr.classRoom)
        ? activeEnr.classRoom[0]
        : activeEnr.classRoom
      : null;

    const state = stateByStudentId.get(rs.studentId) ?? null;
    const attempt = selectBestAttemptForStudent(
      attemptsByStudentId.get(rs.studentId) ?? [],
      roomId,
      examIds,
    );

    const derived = deriveParticipantMonitoringStatus({
      attempt,
      state,
      nowMs,
      heartbeatTimeoutMs,
    });

    const flaggedByObj = state?.flaggedByTeacher
      ? Array.isArray(state.flaggedByTeacher)
        ? state.flaggedByTeacher[0]
        : state.flaggedByTeacher
      : null;

    const lastActivityAt =
      state?.lastActivityAt ??
      attempt?.submittedAt ??
      state?.lastHeartbeatAt ??
      attempt?.startedAt ??
      null;

    return {
      studentId: rs.studentId,
      seatNumber: rs.seatNumber,
      participantNumber: rs.participantNumber,
      nis: stObj?.nis ?? "-",
      fullName: stObj?.fullName ?? "-",
      className: classObj?.name ?? "-",
      attemptId: attempt?.id ?? null,
      examId: attempt?.examId ?? examIds[0] ?? null,
      examTitle:
        (attempt?.examId ? examTitleById.get(attempt.examId) : null) ??
        examTitleById.get(examIds[0] ?? "") ??
        "-",
      totalQuestions:
        questionCountByExamId.get(attempt?.examId ?? examIds[0] ?? "") ?? 0,
      startedAt: attempt?.startedAt ?? null,
      expiresAt: attempt?.expiresAt ?? null,
      submittedAt: attempt?.submittedAt ?? null,
      remainingSeconds: derived.remainingSeconds,
      workStatus: derived.workStatus,
      connectionStatus: derived.connectionStatus,
      displayStatus: derived.displayStatus,
      flaggedForReview: derived.flaggedForReview,
      flagReason: state?.flagReason ?? null,
      flaggedAt: state?.flaggedAt ?? null,
      flaggedByTeacherName: flaggedByObj?.fullName ?? null,
      lastHeartbeatAt: state?.lastHeartbeatAt ?? null,
      lastActivityAt,
      screenShareStatus: (state?.screenShareStatus ??
        "NOT_SHARING") as ProctorScreenShareStatus,
      screenShareConsentAt: state?.screenShareConsentAt ?? null,
      screenShareUpdatedAt: state?.screenShareUpdatedAt ?? null,
      tabSwitchCount: attempt?.tabSwitchCount ?? 0,
      fullscreenExitCount: attempt?.fullscreenExitCount ?? 0,
    };
  });

  const summary = {
    totalParticipants: allParticipants.length,
    notStarted: allParticipants.filter((p) => p.workStatus === "NOT_STARTED").length,
    inProgress: allParticipants.filter((p) => p.workStatus === "IN_PROGRESS").length,
    online: allParticipants.filter((p) => p.connectionStatus === "ONLINE").length,
    offline: allParticipants.filter((p) => p.connectionStatus !== "ONLINE").length,
    disconnected: allParticipants.filter(
      (p) => p.connectionStatus === "DISCONNECTED",
    ).length,
    submitted: allParticipants.filter((p) => p.workStatus === "SUBMITTED").length,
    flagged: allParticipants.filter((p) => p.flaggedForReview).length,
    expired: allParticipants.filter((p) => p.workStatus === "EXPIRED").length,
    sharing: allParticipants.filter((p) => p.screenShareStatus === "SHARING")
      .length,
    notSharing: allParticipants.filter((p) => p.screenShareStatus !== "SHARING")
      .length,
  };

  let filtered = allParticipants;
  if (query.status !== "ALL") {
    if (query.status === "FLAGGED") {
      filtered = filtered.filter((p) => p.flaggedForReview);
    } else if (query.status === "DISCONNECTED") {
      filtered = filtered.filter((p) => p.connectionStatus === "DISCONNECTED");
    } else if (query.status === "OFFLINE") {
      filtered = filtered.filter((p) => p.connectionStatus !== "ONLINE");
    } else if (query.status === "NOT_SHARING") {
      filtered = filtered.filter((p) => p.screenShareStatus !== "SHARING");
    } else if (
      query.status === "NOT_STARTED" ||
      query.status === "IN_PROGRESS" ||
      query.status === "SUBMITTED" ||
      query.status === "EXPIRED"
    ) {
      filtered = filtered.filter((p) => p.workStatus === query.status);
    } else {
      filtered = filtered.filter((p) => p.displayStatus === query.status);
    }
  }

  if (query.search) {
    const q = query.search.toLowerCase();
    filtered = filtered.filter(
      (p) =>
        p.fullName.toLowerCase().includes(q) ||
        p.nis.toLowerCase().includes(q) ||
        p.participantNumber.toLowerCase().includes(q) ||
        String(p.seatNumber).includes(q),
    );
  }

  const limit = Math.min(36, Math.max(1, query.limit));
  const totalFiltered = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / limit));
  const page = Math.min(query.page, totalPages);
  const start = (page - 1) * limit;
  const participants = filtered.slice(start, start + limit);

  return {
    serverNow: now.toISOString(),
    heartbeatTimeoutSeconds: Math.round(heartbeatTimeoutMs / 1000),
    room: {
      id: room.id,
      code: room.code,
      name: room.name,
      location: room.location,
      capacity: room.capacity,
      proctors: (room.proctors ?? []).map((p) => {
        const t = Array.isArray(p.teacher) ? p.teacher[0] : p.teacher;
        return {
          teacherId: p.teacherId,
          isLeadProctor: p.isLeadProctor,
          fullName: t?.fullName ?? "-",
          nip: t?.nip ?? "-",
        };
      }),
    },
    event: {
      id: eventObj.id,
      title: eventObj.title,
      status: eventObj.status,
      startsAt: eventObj.startsAt,
      endsAt: eventObj.endsAt,
      exams: eventExams.map((ee) => {
        const ex = Array.isArray(ee.exam) ? ee.exam[0] : ee.exam;
        const sub = ex?.subject
          ? Array.isArray(ex.subject)
            ? ex.subject[0]
            : ex.subject
          : null;
        return {
          id: ee.examId,
          title: ex?.title ?? "-",
          durationMinutes: ex?.durationMinutes ?? 0,
          subjectCode: sub?.code ?? "-",
          subjectName: sub?.name ?? "-",
        };
      }),
    },
    summary,
    pagination: {
      page,
      limit,
      total: totalFiltered,
      totalPages,
    },
    participants,
  };
}

export async function getRoomParticipantDetail(
  auth: AuthenticatedContext,
  roomId: string,
  studentId: string,
) {
  assertValidUuid(studentId, "ID siswa");
  const snapshot = await getRoomMonitoringSnapshot(auth, roomId, {
    page: 1,
    limit: 36,
    status: "ALL",
  });

  // Fetch room student placement directly to guarantee complete unpaginated match even if >36 students
  const { room, eventObj } = await fetchAuthorizedRoomForMonitoring(auth, roomId);
  const placement = (room.students ?? []).find((s) => s.studentId === studentId);
  if (!placement) {
    throw new AppError(
      "NOT_FOUND",
      "Peserta tidak terdaftar pada ruang ujian ini",
    );
  }

  let participant = snapshot.participants.find((p) => p.studentId === studentId);
  if (!participant) {
    const fullSnapshot = await getRoomMonitoringSnapshot(auth, roomId, {
      page: Math.ceil(placement.seatNumber / 36) || 1,
      limit: 36,
      status: "ALL",
    });
    participant = fullSnapshot.participants.find((p) => p.studentId === studentId);
  }

  if (!participant) {
    throw new AppError(
      "NOT_FOUND",
      "Detail peserta tidak ditemukan pada ruang ujian ini",
    );
  }

  // Count answered questions cleanly without fetching answer values (no answer keys or student text exposed)
  let answeredCount = 0;
  if (participant.attemptId) {
    const { count, error: ansCountErr } = await supabaseAdmin
      .from("ExamAnswer")
      .select("id", { count: "exact", head: true })
      .eq("attemptId", participant.attemptId);
    if (ansCountErr) throw ansCountErr;
    answeredCount = count ?? 0;
  }

  const { data: logs, error: logsErr } = await supabaseAdmin
    .from("ExamProctorLog")
    .select(
      "id, eventType, severity, detail, metadata, createdAt, actor:User(id, username, roleCode, teacherStaff:TeacherStaff(fullName))",
    )
    .eq("examRoomId", roomId)
    .eq("studentId", studentId)
    .order("createdAt", { ascending: false })
    .limit(50);

  if (logsErr) throw logsErr;

  type LogRow = {
    id: string;
    eventType: string;
    severity: string;
    detail: string | null;
    metadata: Record<string, unknown> | null;
    createdAt: string;
    actor?:
      | {
          id: string;
          username: string;
          roleCode: string;
          teacherStaff?: { fullName: string } | Array<{ fullName: string }> | null;
        }
      | Array<{
          id: string;
          username: string;
          roleCode: string;
          teacherStaff?: { fullName: string } | Array<{ fullName: string }> | null;
        }>
      | null;
  };

  const formattedLogs = ((logs ?? []) as LogRow[]).map((l) => {
    const actorObj = Array.isArray(l.actor) ? l.actor[0] : l.actor;
    const teacherObj = actorObj?.teacherStaff
      ? Array.isArray(actorObj.teacherStaff)
        ? actorObj.teacherStaff[0]
        : actorObj.teacherStaff
      : null;

    return {
      id: l.id,
      eventType: l.eventType,
      severity: l.severity,
      detail: l.detail,
      metadata: l.metadata ?? {},
      createdAt: l.createdAt,
      actorName: teacherObj?.fullName ?? actorObj?.username ?? "Sistem",
      actorRole: actorObj?.roleCode ?? "SYSTEM",
    };
  });

  return {
    serverNow: snapshot.serverNow,
    room: {
      id: room.id,
      code: room.code,
      name: room.name,
      eventId: eventObj.id,
      eventTitle: eventObj.title,
      eventStatus: eventObj.status,
    },
    participant: {
      ...participant,
      answeredCount,
    },
    logs: formattedLogs,
  };
}

export async function addParticipantProctorNote(
  auth: AuthenticatedContext,
  roomId: string,
  studentId: string,
  input: CreateProctorNoteInput,
  ipAddress: string | null = null,
) {
  assertProctorMonitorMutationAllowed(auth);
  assertValidUuid(studentId, "ID siswa");

  const { room, eventObj } = await fetchAuthorizedRoomForMonitoring(auth, roomId);
  if (eventObj.status === "DRAFT" || eventObj.status === "CANCELLED") {
    throw new AppError(
      "CONFLICT",
      `Catatan pengawas tidak dapat ditambahkan saat event berstatus ${eventObj.status}`,
    );
  }

  const enrolled = (room.students ?? []).some((s) => s.studentId === studentId);
  if (!enrolled) {
    throw new AppError(
      "NOT_FOUND",
      "Siswa tidak terdaftar pada ruang ujian ini",
    );
  }

  const inserted = await withPgTransaction(async (client) => {
    const attemptRes = await client.query<{ id: string }>(
      `SELECT a.id
       FROM "ExamAttempt" a
       JOIN "ExamEventExam" ee ON ee."examId" = a."examId"
       WHERE ee."examEventId" = $1 AND a."studentId" = $2
       ORDER BY (a."examRoomId" = $3) DESC, a."startedAt" DESC
       LIMIT 1`,
      [eventObj.id, studentId, roomId],
    );
    const attemptId = attemptRes.rows[0]?.id ?? null;

    const logRes = await client.query<{ id: string; createdAt: Date }>(
      `INSERT INTO "ExamProctorLog" (
         "examEventId", "examRoomId", "studentId", "attemptId",
         "actorUserId", "eventType", severity, detail, metadata
       ) VALUES ($1, $2, $3, $4, $5, 'PROCTOR_NOTE', 'INFO', $6, $7::jsonb)
       RETURNING id, "createdAt"`,
      [
        eventObj.id,
        roomId,
        studentId,
        attemptId,
        auth.userId,
        input.note,
        JSON.stringify({
          teacherId: auth.teacherId,
          actorRole: auth.roleCode,
        }),
      ],
    );

    return logRes.rows[0]!;
  });

  await recordAuditLog({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "CBT",
    action: "CREATE_PROCTOR_NOTE",
    entityType: "ExamProctorLog",
    entityId: inserted.id,
    newValues: {
      examEventId: eventObj.id,
      examRoomId: roomId,
      studentId,
      noteLength: input.note.length,
    },
    ipAddress,
  });

  return getRoomParticipantDetail(auth, roomId, studentId);
}

export async function updateParticipantFlag(
  auth: AuthenticatedContext,
  roomId: string,
  studentId: string,
  input: UpdateParticipantFlagInput,
  ipAddress: string | null = null,
) {
  assertProctorMonitorMutationAllowed(auth);
  assertValidUuid(studentId, "ID siswa");

  const { room, eventObj } = await fetchAuthorizedRoomForMonitoring(auth, roomId);
  if (eventObj.status === "DRAFT" || eventObj.status === "CANCELLED") {
    throw new AppError(
      "CONFLICT",
      `Penandaan peserta tidak dapat diubah saat event berstatus ${eventObj.status}`,
    );
  }

  const enrolled = (room.students ?? []).some((s) => s.studentId === studentId);
  if (!enrolled) {
    throw new AppError(
      "NOT_FOUND",
      "Siswa tidak terdaftar pada ruang ujian ini",
    );
  }

  const nowIso = new Date().toISOString();

  await withPgTransaction(async (client) => {
    const attemptRes = await client.query<{ id: string }>(
      `SELECT a.id
       FROM "ExamAttempt" a
       JOIN "ExamEventExam" ee ON ee."examId" = a."examId"
       WHERE ee."examEventId" = $1 AND a."studentId" = $2
       ORDER BY (a."examRoomId" = $3) DESC, a."startedAt" DESC
       LIMIT 1`,
      [eventObj.id, studentId, roomId],
    );
    const attemptId = attemptRes.rows[0]?.id ?? null;

    await client.query(
      `INSERT INTO "ProctorParticipantState" (
         "examEventId", "examRoomId", "studentId", "attemptId",
         "flaggedForReview", "flagReason", "flaggedByTeacherId", "flaggedAt"
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz)
       ON CONFLICT ("examRoomId", "studentId")
       DO UPDATE SET
         "attemptId" = COALESCE(EXCLUDED."attemptId", "ProctorParticipantState"."attemptId"),
         "flaggedForReview" = EXCLUDED."flaggedForReview",
         "flagReason" = EXCLUDED."flagReason",
         "flaggedByTeacherId" = EXCLUDED."flaggedByTeacherId",
         "flaggedAt" = EXCLUDED."flaggedAt"`,
      [
        eventObj.id,
        roomId,
        studentId,
        attemptId,
        input.flagged,
        input.flagged ? input.reason ?? null : null,
        input.flagged ? auth.teacherId : null,
        input.flagged ? nowIso : null,
      ],
    );

    const logDetail = input.flagged
      ? input.reason!
      : input.reason ?? "Penandaan tinjauan dicabut oleh pengawas";

    await client.query(
      `INSERT INTO "ExamProctorLog" (
         "examEventId", "examRoomId", "studentId", "attemptId",
         "actorUserId", "eventType", severity, detail, metadata
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
      [
        eventObj.id,
        roomId,
        studentId,
        attemptId,
        auth.userId,
        input.flagged ? "FLAGGED" : "UNFLAGGED",
        input.flagged ? "WARNING" : "INFO",
        logDetail,
        JSON.stringify({
          flagged: input.flagged,
          teacherId: auth.teacherId,
          actorRole: auth.roleCode,
        }),
      ],
    );
  });

  await recordAuditLog({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "CBT",
    action: input.flagged ? "FLAG_PARTICIPANT" : "UNFLAG_PARTICIPANT",
    entityType: "ProctorParticipantState",
    entityId: `${roomId}:${studentId}`,
    newValues: {
      examEventId: eventObj.id,
      examRoomId: roomId,
      studentId,
      flagged: input.flagged,
      reason: input.reason ?? null,
    },
    ipAddress,
  });

  return getRoomParticipantDetail(auth, roomId, studentId);
}

export async function getMonitoringSummary(auth: AuthenticatedContext) {
  assertStaffOrProctorViewer(auth);
  const nowMs = Date.now();
  const heartbeatTimeoutMs = getHeartbeatTimeoutMs();

  type RoomSummaryInput = {
    id: string;
    code: string;
    name: string;
    capacity: number;
    displayOrder: number;
    event: {
      id: string;
      title: string;
      status: ExamEventStatus;
      startsAt: string;
      endsAt: string;
      eventExams?: Array<{ examId: string }>;
    };
    proctors: Array<{ teacherId: string; fullName: string }>;
    studentIds: string[];
  };

  let accessibleRooms: RoomSummaryInput[] = [];

  if (auth.roleCode === "GURU") {
    if (!auth.teacherId) {
      return {
        serverNow: new Date(nowMs).toISOString(),
        rooms: [],
        totals: {
          rooms: 0,
          totalParticipants: 0,
          notStarted: 0,
          inProgress: 0,
          online: 0,
          disconnected: 0,
          submitted: 0,
          flagged: 0,
          expired: 0,
        },
      };
    }

    const { data, error } = await supabaseAdmin
      .from("ExamRoomProctor")
      .select(
        `
        room:ExamRoom(
          id, code, name, capacity, displayOrder,
          event:ExamEvent(id, title, status, startsAt, endsAt, eventExams:ExamEventExam(examId)),
          proctors:ExamRoomProctor(teacherId, teacher:TeacherStaff(fullName)),
          students:ExamRoomStudent(studentId)
        )
      `,
      )
      .eq("teacherId", auth.teacherId);

    if (error) throw error;

    type ProctorAssignRow = {
      room?:
        | {
            id: string;
            code: string;
            name: string;
            capacity: number;
            displayOrder: number;
            event?:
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
              teacher?: { fullName: string } | Array<{ fullName: string }> | null;
            }>;
            students?: Array<{ studentId: string }>;
          }
        | Array<never>
        | null;
    };

    for (const row of (data ?? []) as ProctorAssignRow[]) {
      const r = Array.isArray(row.room) ? row.room[0] : row.room;
      if (!r) continue;
      const ev = Array.isArray(r.event) ? r.event[0] : r.event;
      if (!ev || ev.status === "DRAFT" || ev.status === "CANCELLED") continue;
      accessibleRooms.push({
        id: r.id,
        code: r.code,
        name: r.name,
        capacity: r.capacity,
        displayOrder: r.displayOrder,
        event: ev,
        proctors: (r.proctors ?? []).map((p) => {
          const t = Array.isArray(p.teacher) ? p.teacher[0] : p.teacher;
          return { teacherId: p.teacherId, fullName: t?.fullName ?? "-" };
        }),
        studentIds: (r.students ?? []).map((s) => s.studentId),
      });
    }
  } else {
    const { data, error } = await supabaseAdmin
      .from("ExamRoom")
      .select(
        `
        id, code, name, capacity, displayOrder,
        event:ExamEvent(id, title, status, startsAt, endsAt, eventExams:ExamEventExam(examId)),
        proctors:ExamRoomProctor(teacherId, teacher:TeacherStaff(fullName)),
        students:ExamRoomStudent(studentId)
      `,
      )
      .order("displayOrder", { ascending: true });

    if (error) throw error;

    type ManagerRoomRow = {
      id: string;
      code: string;
      name: string;
      capacity: number;
      displayOrder: number;
      event?:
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
        teacher?: { fullName: string } | Array<{ fullName: string }> | null;
      }>;
      students?: Array<{ studentId: string }>;
    };

    accessibleRooms = ((data ?? []) as ManagerRoomRow[])
      .map((r) => {
        const ev = Array.isArray(r.event) ? r.event[0] : r.event;
        if (
          !ev ||
          (ev.status !== "PUBLISHED" &&
            ev.status !== "ONGOING" &&
            ev.status !== "CLOSED")
        ) {
          return null;
        }
        return {
          id: r.id,
          code: r.code,
          name: r.name,
          capacity: r.capacity,
          displayOrder: r.displayOrder,
          event: ev,
          proctors: (r.proctors ?? []).map((p) => {
            const t = Array.isArray(p.teacher) ? p.teacher[0] : p.teacher;
            return { teacherId: p.teacherId, fullName: t?.fullName ?? "-" };
          }),
          studentIds: (r.students ?? []).map((s) => s.studentId),
        };
      })
      .filter((x): x is RoomSummaryInput => Boolean(x));
  }

  const allRoomIds = [...new Set(accessibleRooms.map((r) => r.id))];
  const allExamIds = [
    ...new Set(
      accessibleRooms.flatMap((r) =>
        (r.event.eventExams ?? []).map((ee) => ee.examId),
      ),
    ),
  ];
  const allStudentIds = [
    ...new Set(accessibleRooms.flatMap((r) => r.studentIds)),
  ];

  const [statesRes, attemptsRes] = await Promise.all([
    allRoomIds.length > 0
      ? supabaseAdmin
          .from("ProctorParticipantState")
          .select(
            "examRoomId, studentId, connectionStatus, flaggedForReview, lastHeartbeatAt",
          )
          .in("examRoomId", allRoomIds)
      : Promise.resolve({ data: [], error: null }),
    allExamIds.length > 0 && allStudentIds.length > 0
      ? supabaseAdmin
          .from("ExamAttempt")
          .select(
            "id, examId, examRoomId, studentId, status, startedAt, expiresAt, submittedAt, tabSwitchCount, fullscreenExitCount",
          )
          .in("examId", allExamIds)
          .in("studentId", allStudentIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (statesRes.error) throw statesRes.error;
  if (attemptsRes.error) throw attemptsRes.error;

  const stateByRoomStudent = new Map<
    string,
    {
      examRoomId: string;
      studentId: string;
      connectionStatus: string;
      flaggedForReview: boolean;
      lastHeartbeatAt: string | null;
    }
  >();
  for (const st of (statesRes.data ?? []) as Array<{
    examRoomId: string;
    studentId: string;
    connectionStatus: string;
    flaggedForReview: boolean;
    lastHeartbeatAt: string | null;
  }>) {
    stateByRoomStudent.set(`${st.examRoomId}:${st.studentId}`, st);
  }

  const attemptsByStudent = new Map<string, AttemptSummaryRow[]>();
  for (const att of (attemptsRes.data ?? []) as AttemptSummaryRow[]) {
    const arr = attemptsByStudent.get(att.studentId) ?? [];
    arr.push(att);
    attemptsByStudent.set(att.studentId, arr);
  }

  const roomSummaries = accessibleRooms.map((r) => {
    const evExamIds = (r.event.eventExams ?? []).map((ee) => ee.examId);
    const counts = {
      totalParticipants: r.studentIds.length,
      started: 0,
      notStarted: 0,
      inProgress: 0,
      online: 0,
      disconnected: 0,
      submitted: 0,
      flagged: 0,
      expired: 0,
    };

    for (const sid of r.studentIds) {
      const state = stateByRoomStudent.get(`${r.id}:${sid}`) ?? null;
      const attempt = selectBestAttemptForStudent(
        attemptsByStudent.get(sid) ?? [],
        r.id,
        evExamIds,
      );
      const derived = deriveParticipantMonitoringStatus({
        attempt,
        state,
        nowMs,
        heartbeatTimeoutMs,
      });

      if (derived.workStatus !== "NOT_STARTED") counts.started++;
      if (derived.workStatus === "NOT_STARTED") counts.notStarted++;
      if (derived.workStatus === "IN_PROGRESS") counts.inProgress++;
      if (derived.connectionStatus === "ONLINE") counts.online++;
      if (derived.connectionStatus === "DISCONNECTED") counts.disconnected++;
      if (derived.workStatus === "SUBMITTED") counts.submitted++;
      if (derived.flaggedForReview) counts.flagged++;
      if (derived.workStatus === "EXPIRED") counts.expired++;
    }

    return {
      roomId: r.id,
      code: r.code,
      name: r.name,
      capacity: r.capacity,
      eventId: r.event.id,
      eventTitle: r.event.title,
      eventStatus: r.event.status,
      startsAt: r.event.startsAt,
      endsAt: r.event.endsAt,
      proctors: r.proctors,
      summary: counts,
    };
  });

  const totals = roomSummaries.reduce(
    (acc, item) => ({
      rooms: acc.rooms + 1,
      totalParticipants: acc.totalParticipants + item.summary.totalParticipants,
      notStarted: acc.notStarted + item.summary.notStarted,
      inProgress: acc.inProgress + item.summary.inProgress,
      online: acc.online + item.summary.online,
      disconnected: acc.disconnected + item.summary.disconnected,
      submitted: acc.submitted + item.summary.submitted,
      flagged: acc.flagged + item.summary.flagged,
      expired: acc.expired + item.summary.expired,
    }),
    {
      rooms: 0,
      totalParticipants: 0,
      notStarted: 0,
      inProgress: 0,
      online: 0,
      disconnected: 0,
      submitted: 0,
      flagged: 0,
      expired: 0,
    },
  );

  return {
    serverNow: new Date(nowMs).toISOString(),
    rooms: roomSummaries,
    totals,
  };
}
