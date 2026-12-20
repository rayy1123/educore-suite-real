import type { PoolClient } from "pg";
import { AppError } from "@/lib/api-response";
import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import type { ExamEventStatus } from "@/lib/enums";
import { formatPdfDateId, renderStructuredPdfBuffer } from "@/lib/pdf/report-document";
import type {
  AutoAllocateEventInput,
  CreateExamEventInput,
  CreateExamRoomInput,
  ExamEventListQuery,
  UpdateExamEventInput,
  UpdateExamRoomInput,
  UpdateRoomRosterInput,
} from "@/lib/validators/proctoring";
import { recordAuditLog } from "@/modules/auth/audit.service";
import { proctoringMutationRateLimiter } from "@/modules/auth/rate-limit";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertValidUuid(value: string, label = "ID"): void {
  if (!UUID_REGEX.test(value)) {
    throw new AppError("VALIDATION_ERROR", `${label} tidak valid`);
  }
}

const EDITABLE_EVENT_STATUSES = new Set<ExamEventStatus>(["DRAFT", "PUBLISHED"]);
const ALLOWED_STATUS_TRANSITIONS: Record<ExamEventStatus, ExamEventStatus[]> = {
  DRAFT: ["DRAFT", "PUBLISHED", "CANCELLED"],
  PUBLISHED: ["DRAFT", "PUBLISHED", "ONGOING", "CANCELLED"],
  ONGOING: ["ONGOING", "CLOSED"],
  CLOSED: ["CLOSED"],
  CANCELLED: ["CANCELLED"],
};

function assertProctoringManager(auth: AuthenticatedContext): void {
  if (auth.roleCode !== "ADMIN" && auth.roleCode !== "WAKIL_KEPALA_SEKOLAH") {
    throw new AppError(
      "FORBIDDEN",
      "Hanya Wakil Kepala Sekolah Bidang Kurikulum atau Admin yang dapat mengelola event & ruang pengawasan ujian",
    );
  }
}

function assertProctoringMutationAllowed(auth: AuthenticatedContext): void {
  assertProctoringManager(auth);
  const rate = proctoringMutationRateLimiter.check(auth.userId);
  if (!rate.allowed) {
    throw new AppError(
      "RATE_LIMITED",
      `Terlalu banyak permintaan perubahan data proctoring. Coba lagi dalam ${rate.retryAfterSeconds} detik`,
      undefined,
      429,
    );
  }
}

async function lockRoomAndParentEvent(client: PoolClient, roomId: string) {
  // Always lock parent ExamEvent BEFORE child ExamRoom to preserve ExamEvent -> ExamRoom -> ExamRoomStudent order
  const evRes = await client.query<{
    id: string;
    academicYearId: string;
    status: ExamEventStatus;
    startsAt: Date;
    endsAt: Date;
  }>(
    `SELECT ev.id, ev."academicYearId", ev.status, ev."startsAt", ev."endsAt"
     FROM "ExamEvent" ev
     WHERE ev.id = (SELECT "examEventId" FROM "ExamRoom" WHERE id = $1)
     FOR UPDATE`,
    [roomId],
  );
  const ev = evRes.rows[0];
  if (!ev) {
    throw new AppError("NOT_FOUND", "Ruang ujian tidak ditemukan");
  }

  const roomRes = await client.query<{
    id: string;
    examEventId: string;
    code: string;
    name: string;
    location: string | null;
    capacity: number;
    displayOrder: number;
  }>(
    `SELECT id, "examEventId", code, name, location, capacity, "displayOrder"
     FROM "ExamRoom"
     WHERE id = $1
     FOR UPDATE`,
    [roomId],
  );
  const room = roomRes.rows[0];
  if (!room) {
    throw new AppError("NOT_FOUND", "Ruang ujian tidak ditemukan");
  }

  return {
    ...room,
    academicYearId: ev.academicYearId,
    eventStatus: ev.status,
    startsAt: ev.startsAt,
    endsAt: ev.endsAt,
  };
}

function assertStaffOrProctorViewer(auth: AuthenticatedContext): void {
  if (
    auth.roleCode !== "ADMIN" &&
    auth.roleCode !== "WAKIL_KEPALA_SEKOLAH" &&
    auth.roleCode !== "GURU"
  ) {
    throw new AppError(
      "FORBIDDEN",
      "Hanya pengawas atau pimpinan berwenang yang dapat mengakses ruang pengawasan ujian",
    );
  }
}

function formatParticipantNumber(seatNumber: number): string {
  return String(seatNumber).padStart(2, "0");
}

function padRoomCode(index: number): string {
  return `R-${String(index).padStart(2, "0")}`;
}

async function resolveSemesterAndYear(
  client: PoolClient,
  requestedSemesterId?: string,
): Promise<{ semesterId: string; academicYearId: string }> {
  if (requestedSemesterId) {
    const res = await client.query<{ id: string; academicYearId: string }>(
      `SELECT id, "academicYearId" FROM "Semester" WHERE id = $1 LIMIT 1`,
      [requestedSemesterId],
    );
    if (!res.rows[0]) {
      throw new AppError("NOT_FOUND", "Semester tidak ditemukan");
    }
    return {
      semesterId: res.rows[0].id,
      academicYearId: res.rows[0].academicYearId,
    };
  }

  const activeSem = await client.query<{ id: string; academicYearId: string }>(
    `SELECT id, "academicYearId" FROM "Semester" WHERE "isActive" = true ORDER BY "createdAt" DESC LIMIT 1`,
  );
  if (!activeSem.rows[0]) {
    throw new AppError("NOT_FOUND", "Tidak ada semester aktif");
  }
  return {
    semesterId: activeSem.rows[0].id,
    academicYearId: activeSem.rows[0].academicYearId,
  };
}

async function validateLinkedExams(
  client: PoolClient,
  examIds: string[],
  semesterId: string,
): Promise<Array<{ id: string; title: string; classRoomIds: string[]; semesterId: string }>> {
  const uniqueIds = [...new Set(examIds)];
  const { rows } = await client.query<{
    id: string;
    title: string;
    classRoomIds: string[];
    semesterId: string;
    status: string;
  }>(
    `SELECT id, title, "classRoomIds", "semesterId", status
     FROM "Exam"
     WHERE id = ANY($1::uuid[])`,
    [uniqueIds],
  );

  if (rows.length !== uniqueIds.length) {
    throw new AppError("NOT_FOUND", "Satu atau lebih ujian CBT tidak ditemukan");
  }
  for (const exam of rows) {
    if (exam.semesterId !== semesterId) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Ujian "${exam.title}" berada pada semester yang berbeda dengan event`,
      );
    }
    if (exam.status === "ARCHIVED") {
      throw new AppError(
        "CONFLICT",
        `Ujian "${exam.title}" sudah diarsipkan dan tidak dapat dikaitkan ke event baru`,
      );
    }
  }
  return rows;
}

async function fetchEligibleStudentsForEvent(
  client: PoolClient,
  eventId: string,
  academicYearId: string,
): Promise<
  Array<{
    studentId: string;
    nis: string;
    fullName: string;
    classRoomId: string;
    className: string;
  }>
> {
  const examsRes = await client.query<{ classRoomIds: string[] }>(
    `SELECT e."classRoomIds"
     FROM "ExamEventExam" ee
     JOIN "Exam" e ON e.id = ee."examId"
     WHERE ee."examEventId" = $1`,
    [eventId],
  );

  const classRoomIds = [
    ...new Set(examsRes.rows.flatMap((r) => r.classRoomIds ?? [])),
  ];
  if (classRoomIds.length === 0) {
    return [];
  }

  const studentsRes = await client.query<{
    studentId: string;
    nis: string;
    fullName: string;
    classRoomId: string;
    className: string;
  }>(
    `SELECT DISTINCT ON (s.id)
       s.id AS "studentId",
       s.nis,
       s."fullName",
       cr.id AS "classRoomId",
       cr.name AS "className"
     FROM "ClassEnrollment" ce
     JOIN "Student" s ON s.id = ce."studentId"
     JOIN "ClassRoom" cr ON cr.id = ce."classRoomId"
     WHERE ce."isActive" = true
       AND ce."academicYearId" = $1
       AND ce."classRoomId" = ANY($2::uuid[])
       AND s."deletedAt" IS NULL
       AND s.status = 'ACTIVE'
     ORDER BY s.id, cr.name ASC, s."fullName" ASC`,
    [academicYearId, classRoomIds],
  );

  return studentsRes.rows;
}

async function assertValidProctorTeachers(
  client: PoolClient,
  teacherIds: string[],
): Promise<Map<string, string>> {
  const uniqueIds = [...new Set(teacherIds)];
  if (uniqueIds.length === 0) return new Map();

  const { rows } = await client.query<{ id: string; fullName: string }>(
    `SELECT ts.id, ts."fullName"
     FROM "TeacherStaff" ts
     JOIN "User" u ON u.id = ts."userId"
     WHERE ts.id = ANY($1::uuid[])
       AND ts."deletedAt" IS NULL
       AND ts."isActive" = true
       AND u."roleCode" = 'GURU'
       AND u."isActive" = true
       AND u."deletedAt" IS NULL`,
    [uniqueIds],
  );

  if (rows.length !== uniqueIds.length) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Satu atau lebih guru pengawas tidak aktif, telah dihapus, atau bukan role GURU",
    );
  }
  return new Map(rows.map((r) => [r.id, r.fullName]));
}

async function assertNoProctorScheduleConflict(
  client: PoolClient,
  params: {
    teacherIds: string[];
    targetEventId: string;
    targetRoomId?: string;
    startsAt: string | Date;
    endsAt: string | Date;
  },
): Promise<void> {
  const uniqueTeachers = [...new Set(params.teacherIds)].sort();
  if (uniqueTeachers.length === 0) return;

  const teacherNames = await assertValidProctorTeachers(client, uniqueTeachers);

  // Serialize concurrent proctor assignments for the same teacher across overlapping events
  await client.query(
    `SELECT pg_advisory_xact_lock(hashtext('proctor-teacher:' || t_id))
     FROM unnest($1::text[]) AS t_id`,
    [uniqueTeachers],
  );

  // 1. Check same-event other rooms (1 teacher cannot monitor 2 rooms in the same event)
  const sameEventQuery = params.targetRoomId
    ? await client.query<{ teacherId: string; roomName: string }>(
        `SELECT p."teacherId", r.name AS "roomName"
         FROM "ExamRoomProctor" p
         JOIN "ExamRoom" r ON r.id = p."examRoomId"
         WHERE p."examEventId" = $1
           AND p."examRoomId" <> $2
           AND p."teacherId" = ANY($3::uuid[])
         LIMIT 1`,
        [params.targetEventId, params.targetRoomId, uniqueTeachers],
      )
    : await client.query<{ teacherId: string; roomName: string }>(
        `SELECT p."teacherId", r.name AS "roomName"
         FROM "ExamRoomProctor" p
         JOIN "ExamRoom" r ON r.id = p."examRoomId"
         WHERE p."examEventId" = $1
           AND p."teacherId" = ANY($2::uuid[])
         LIMIT 1`,
        [params.targetEventId, uniqueTeachers],
      );

  if (sameEventQuery.rows[0]) {
    const tName = teacherNames.get(sameEventQuery.rows[0].teacherId) ?? "Guru";
    throw new AppError(
      "CONFLICT",
      `Jadwal bentrok: ${tName} sudah ditugaskan di "${sameEventQuery.rows[0].roomName}" pada event yang sama`,
    );
  }

  // 2. Check time-overlapping active/scheduled ExamEvents
  const overlapRes = await client.query<{
    teacherId: string;
    eventTitle: string;
    roomName: string;
  }>(
    `SELECT p."teacherId", ev.title AS "eventTitle", r.name AS "roomName"
     FROM "ExamRoomProctor" p
     JOIN "ExamEvent" ev ON ev.id = p."examEventId"
     JOIN "ExamRoom" r ON r.id = p."examRoomId"
     WHERE p."teacherId" = ANY($1::uuid[])
       AND ev.id <> $2
       AND ev.status NOT IN ('CANCELLED', 'CLOSED')
       AND ev."startsAt" < $4::timestamptz
       AND ev."endsAt" > $3::timestamptz
     LIMIT 1`,
    [uniqueTeachers, params.targetEventId, params.startsAt, params.endsAt],
  );

  if (overlapRes.rows[0]) {
    const tName = teacherNames.get(overlapRes.rows[0].teacherId) ?? "Guru";
    throw new AppError(
      "CONFLICT",
      `Jadwal bentrok: ${tName} sudah terjadwal mengawas pada "${overlapRes.rows[0].eventTitle}" (${overlapRes.rows[0].roomName}) di rentang waktu yang bertabrakan`,
    );
  }
}

export async function listProctoringEvents(
  auth: AuthenticatedContext,
  query: ExamEventListQuery,
) {
  assertStaffOrProctorViewer(auth);

  if (auth.roleCode === "GURU" && !auth.teacherId) {
    return [];
  }

  let dbQuery = supabaseAdmin
    .from("ExamEvent")
    .select(
      `
      *,
      semester:Semester(id, number, name),
      academicYear:AcademicYear(id, name),
      eventExams:ExamEventExam(
        id,
        examId,
        exam:Exam(id, title, durationMinutes, status, startAt, endAt, subject:Subject(id, code, name))
      ),
      rooms:ExamRoom(
        id,
        code,
        name,
        location,
        capacity,
        displayOrder,
        proctors:ExamRoomProctor(id, teacherId, isLeadProctor, teacher:TeacherStaff(id, nip, fullName)),
        students:ExamRoomStudent(id, studentId)
      )
    `,
    )
    .order("startsAt", { ascending: false });

  if (query.status) {
    dbQuery = dbQuery.eq("status", query.status);
  }
  if (query.semesterId) {
    dbQuery = dbQuery.eq("semesterId", query.semesterId);
  }

  const { data, error } = await dbQuery;
  if (error) throw error;

  const events = (data ?? []) as Array<{
    id: string;
    status: ExamEventStatus;
    rooms?: Array<{
      id: string;
      capacity: number;
      displayOrder: number;
      proctors?: Array<{ teacherId: string }>;
      students?: Array<{ studentId: string }>;
    }>;
  }>;

  const filtered =
    auth.roleCode === "GURU"
      ? events
          .filter(
            (ev) =>
              ev.status !== "DRAFT" &&
              ev.status !== "CANCELLED" &&
              (ev.rooms ?? []).some((r) =>
                (r.proctors ?? []).some((p) => p.teacherId === auth.teacherId),
              ),
          )
          .map((ev) => ({
            ...ev,
            rooms: (ev.rooms ?? [])
              .filter((r) =>
                (r.proctors ?? []).some((p) => p.teacherId === auth.teacherId),
              )
              .sort((a, b) => a.displayOrder - b.displayOrder),
          }))
      : events.map((ev) => ({
          ...ev,
          rooms: (ev.rooms ?? [])
            .slice()
            .sort((a, b) => a.displayOrder - b.displayOrder),
        }));

  return filtered;
}

export async function getProctoringEventDetail(
  auth: AuthenticatedContext,
  eventId: string,
) {
  assertStaffOrProctorViewer(auth);
  assertValidUuid(eventId, "ID event ujian");

  const { data, error } = await supabaseAdmin
    .from("ExamEvent")
    .select(
      `
      *,
      semester:Semester(id, number, name),
      academicYear:AcademicYear(id, name),
      eventExams:ExamEventExam(
        id,
        examId,
        exam:Exam(id, title, durationMinutes, status, startAt, endAt, classRoomIds, subject:Subject(id, code, name))
      ),
      rooms:ExamRoom(
        id,
        code,
        name,
        location,
        capacity,
        displayOrder,
        proctors:ExamRoomProctor(id, teacherId, isLeadProctor, teacher:TeacherStaff(id, nip, fullName)),
        students:ExamRoomStudent(
          id,
          seatNumber,
          participantNumber,
          studentId,
          student:Student(id, nis, fullName)
        )
      )
    `,
    )
    .eq("id", eventId)
    .maybeSingle();

  if (error) throw error;
  if (!data) {
    throw new AppError("NOT_FOUND", "Event ujian tidak ditemukan");
  }

  type RawRoom = {
    id: string;
    displayOrder: number;
    proctors?: Array<{ teacherId: string }>;
    students?: Array<{ seatNumber: number }>;
  };

  const rawRooms = ((data.rooms ?? []) as RawRoom[])
    .slice()
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map((r) => ({
      ...r,
      students: (r.students ?? [])
        .slice()
        .sort((a, b) => a.seatNumber - b.seatNumber),
    }));

  if (auth.roleCode === "GURU") {
    if (data.status === "DRAFT" || data.status === "CANCELLED") {
      throw new AppError("FORBIDDEN", "Event ujian belum dibuka untuk pengawas");
    }
    const myRooms = rawRooms.filter((r) =>
      (r.proctors ?? []).some((p) => p.teacherId === auth.teacherId),
    );
    if (myRooms.length === 0) {
      throw new AppError(
        "FORBIDDEN",
        "Anda tidak memiliki penugasan pengawas pada event ujian ini",
      );
    }
    return {
      ...data,
      rooms: myRooms,
    };
  }

  return {
    ...data,
    rooms: rawRooms,
  };
}

export async function createProctoringEvent(
  auth: AuthenticatedContext,
  input: CreateExamEventInput,
  ipAddress: string | null = null,
) {
  assertProctoringMutationAllowed(auth);

  const created = await withPgTransaction(async (client) => {
    const { semesterId, academicYearId } = await resolveSemesterAndYear(
      client,
      input.semesterId,
    );
    await validateLinkedExams(client, input.examIds, semesterId);

    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO "ExamEvent" (
         title, description, "academicYearId", "semesterId",
         "startsAt", "endsAt", "defaultRoomCapacity", status, "createdByUserId"
       ) VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, $7, $8, $9)
       RETURNING *`,
      [
        input.title,
        input.description ?? null,
        academicYearId,
        semesterId,
        input.startsAt,
        input.endsAt,
        input.defaultRoomCapacity,
        input.status,
        auth.userId,
      ],
    );

    const event = rows[0]!;
    const uniqueExamIds = [...new Set(input.examIds)];
    await client.query(
      `INSERT INTO "ExamEventExam" ("examEventId", "examId")
       SELECT $1, unnest($2::uuid[])`,
      [event.id, uniqueExamIds],
    );

    await recordAuditLog(
      {
        actorUserId: auth.userId,
        actorRole: auth.roleCode,
        module: "CBT",
        action: "CREATE",
        entityType: "ExamEvent",
        entityId: event.id,
        newValues: {
          title: input.title,
          examIds: uniqueExamIds,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          status: input.status,
        },
        ipAddress,
      },
    );

    return event;
  });

  return getProctoringEventDetail(auth, created.id);
}

export async function updateProctoringEvent(
  auth: AuthenticatedContext,
  eventId: string,
  input: UpdateExamEventInput,
  ipAddress: string | null = null,
) {
  assertProctoringMutationAllowed(auth);
  assertValidUuid(eventId, "ID event ujian");

  await withPgTransaction(async (client) => {
    const { rows } = await client.query<{
      id: string;
      status: ExamEventStatus;
      semesterId: string;
      startsAt: Date;
      endsAt: Date;
      title: string;
      description: string | null;
      defaultRoomCapacity: number;
    }>(`SELECT * FROM "ExamEvent" WHERE id = $1 FOR UPDATE`, [eventId]);

    const existing = rows[0];
    if (!existing) {
      throw new AppError("NOT_FOUND", "Event ujian tidak ditemukan");
    }

    const nextStatus = input.status ?? existing.status;
    if (!ALLOWED_STATUS_TRANSITIONS[existing.status].includes(nextStatus)) {
      throw new AppError(
        "CONFLICT",
        `Transisi status event dari ${existing.status} ke ${nextStatus} tidak diizinkan`,
      );
    }

    const hasStructuralFields =
      input.title !== undefined ||
      input.description !== undefined ||
      input.startsAt !== undefined ||
      input.endsAt !== undefined ||
      input.defaultRoomCapacity !== undefined ||
      input.examIds !== undefined;

    if (!EDITABLE_EVENT_STATUSES.has(existing.status) && hasStructuralFields) {
      throw new AppError(
        "CONFLICT",
        `Event berstatus ${existing.status} tidak dapat diubah konfigurasi maupun jadwalnya`,
      );
    }

    if (
      existing.status !== "DRAFT" &&
      (input.startsAt !== undefined ||
        input.endsAt !== undefined ||
        input.examIds !== undefined)
    ) {
      throw new AppError(
        "CONFLICT",
        "Ubah status event kembali ke DRAFT terlebih dahulu sebelum mengubah jadwal atau daftar ujian",
      );
    }

    const nextStartsAt = input.startsAt
      ? new Date(input.startsAt)
      : existing.startsAt;
    const nextEndsAt = input.endsAt ? new Date(input.endsAt) : existing.endsAt;
    if (nextEndsAt <= nextStartsAt) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Waktu selesai harus lebih besar dari waktu mulai",
      );
    }

    if (input.examIds) {
      await validateLinkedExams(client, input.examIds, existing.semesterId);
    }

    // Require at least 1 room & 1 linked exam before publishing/starting
    if (nextStatus === "PUBLISHED" || nextStatus === "ONGOING") {
      const roomCountRes = await client.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM "ExamRoom" WHERE "examEventId" = $1`,
        [eventId],
      );
      if (Number(roomCountRes.rows[0]?.cnt ?? 0) === 0) {
        throw new AppError(
          "CONFLICT",
          "Event ujian minimal harus memiliki 1 ruang ujian sebelum dipublikasikan",
        );
      }
    }

    // Re-check all assigned proctor schedules if time changed
    if (input.startsAt !== undefined || input.endsAt !== undefined) {
      const assignedRes = await client.query<{ teacherId: string }>(
        `SELECT DISTINCT "teacherId" FROM "ExamRoomProctor" WHERE "examEventId" = $1`,
        [eventId],
      );
      const assignedIds = assignedRes.rows.map((r) => r.teacherId);
      if (assignedIds.length > 0) {
        await assertNoProctorScheduleConflict(client, {
          teacherIds: assignedIds,
          targetEventId: eventId,
          startsAt: nextStartsAt,
          endsAt: nextEndsAt,
        });
      }
    }

    await client.query(
      `UPDATE "ExamEvent"
       SET title = $1,
           description = $2,
           "startsAt" = $3::timestamptz,
           "endsAt" = $4::timestamptz,
           "defaultRoomCapacity" = $5,
           status = $6
       WHERE id = $7`,
      [
        input.title ?? existing.title,
        input.description !== undefined
          ? input.description
          : existing.description,
        nextStartsAt.toISOString(),
        nextEndsAt.toISOString(),
        input.defaultRoomCapacity ?? existing.defaultRoomCapacity,
        nextStatus,
        eventId,
      ],
    );

    if (input.examIds) {
      await client.query(
        `DELETE FROM "ExamEventExam" WHERE "examEventId" = $1`,
        [eventId],
      );
      await client.query(
        `INSERT INTO "ExamEventExam" ("examEventId", "examId")
         SELECT $1, unnest($2::uuid[])`,
        [eventId, [...new Set(input.examIds)]],
      );
    }

    await recordAuditLog(
      {
        actorUserId: auth.userId,
        actorRole: auth.roleCode,
        module: "CBT",
        action: "UPDATE",
        entityType: "ExamEvent",
        entityId: eventId,
        oldValues: { status: existing.status, title: existing.title },
        newValues: { ...input, status: nextStatus },
        ipAddress,
      },
    );
  });

  return getProctoringEventDetail(auth, eventId);
}

export async function createProctoringRoom(
  auth: AuthenticatedContext,
  eventId: string,
  input: CreateExamRoomInput,
  ipAddress: string | null = null,
) {
  assertProctoringMutationAllowed(auth);
  assertValidUuid(eventId, "ID event ujian");

  const room = await withPgTransaction(async (client) => {
    const evRes = await client.query<{
      id: string;
      status: ExamEventStatus;
      startsAt: Date;
      endsAt: Date;
    }>(`SELECT id, status, "startsAt", "endsAt" FROM "ExamEvent" WHERE id = $1 FOR UPDATE`, [
      eventId,
    ]);
    const ev = evRes.rows[0];
    if (!ev) {
      throw new AppError("NOT_FOUND", "Event ujian tidak ditemukan");
    }
    if (!EDITABLE_EVENT_STATUSES.has(ev.status)) {
      throw new AppError(
        "CONFLICT",
        `Ruang ujian tidak dapat ditambahkan pada event berstatus ${ev.status}`,
      );
    }

    const dupCode = await client.query<{ id: string }>(
      `SELECT id FROM "ExamRoom" WHERE "examEventId" = $1 AND code = $2 LIMIT 1`,
      [eventId, input.code],
    );
    if (dupCode.rows[0]) {
      throw new AppError(
        "CONFLICT",
        `Kode ruang "${input.code}" sudah digunakan pada event ini`,
      );
    }

    const orderRes = await client.query<{ nextOrder: number }>(
      `SELECT COALESCE(MAX("displayOrder"), 0) + 1 AS "nextOrder" FROM "ExamRoom" WHERE "examEventId" = $1`,
      [eventId],
    );
    const displayOrder = input.displayOrder ?? Number(orderRes.rows[0]?.nextOrder ?? 1);

    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO "ExamRoom" ("examEventId", code, name, location, capacity, "displayOrder")
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        eventId,
        input.code,
        input.name,
        input.location ?? null,
        input.capacity,
        displayOrder,
      ],
    );
    const insertedRoom = rows[0]!;

    if (input.proctorTeacherIds && input.proctorTeacherIds.length > 0) {
      await assertNoProctorScheduleConflict(client, {
        teacherIds: input.proctorTeacherIds,
        targetEventId: eventId,
        targetRoomId: insertedRoom.id,
        startsAt: ev.startsAt,
        endsAt: ev.endsAt,
      });

      const uniqueProctors = [...new Set(input.proctorTeacherIds)];
      for (let i = 0; i < uniqueProctors.length; i++) {
        await client.query(
          `INSERT INTO "ExamRoomProctor" ("examEventId", "examRoomId", "teacherId", "isLeadProctor", "assignedByUserId")
           VALUES ($1, $2, $3, $4, $5)`,
          [eventId, insertedRoom.id, uniqueProctors[i], i === 0, auth.userId],
        );
      }
    }

    await recordAuditLog(
      {
        actorUserId: auth.userId,
        actorRole: auth.roleCode,
        module: "CBT",
        action: "CREATE",
        entityType: "ExamRoom",
        entityId: insertedRoom.id,
        newValues: { examEventId: eventId, ...input },
        ipAddress,
      },
    );

    return insertedRoom;
  });

  return room;
}

export async function updateProctoringRoom(
  auth: AuthenticatedContext,
  roomId: string,
  input: UpdateExamRoomInput,
  ipAddress: string | null = null,
) {
  assertProctoringMutationAllowed(auth);
  assertValidUuid(roomId, "ID ruang ujian");

  return withPgTransaction(async (client) => {
    const room = await lockRoomAndParentEvent(client, roomId);
    if (!EDITABLE_EVENT_STATUSES.has(room.eventStatus)) {
      throw new AppError(
        "CONFLICT",
        `Ruang ujian tidak dapat diubah pada event berstatus ${room.eventStatus}`,
      );
    }

    if (input.capacity !== undefined) {
      const countRes = await client.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM "ExamRoomStudent" WHERE "examRoomId" = $1`,
        [roomId],
      );
      const currentStudents = Number(countRes.rows[0]?.cnt ?? 0);
      if (input.capacity < currentStudents) {
        throw new AppError(
          "CONFLICT",
          `Kapasitas tidak boleh lebih kecil dari jumlah peserta terpasang saat ini (${currentStudents} siswa)`,
        );
      }
    }

    const { rows } = await client.query(
      `UPDATE "ExamRoom"
       SET code = $1, name = $2, location = $3, capacity = $4, "displayOrder" = $5
       WHERE id = $6
       RETURNING *`,
      [
        input.code ?? room.code,
        input.name ?? room.name,
        input.location !== undefined ? input.location : room.location,
        input.capacity ?? room.capacity,
        input.displayOrder ?? room.displayOrder,
        roomId,
      ],
    );

    await recordAuditLog(
      {
        actorUserId: auth.userId,
        actorRole: auth.roleCode,
        module: "CBT",
        action: "UPDATE",
        entityType: "ExamRoom",
        entityId: roomId,
        oldValues: { code: room.code, name: room.name, capacity: room.capacity },
        newValues: input,
        ipAddress,
      },
    );

    return rows[0];
  });
}

export async function deleteProctoringRoom(
  auth: AuthenticatedContext,
  roomId: string,
  ipAddress: string | null = null,
) {
  assertProctoringMutationAllowed(auth);
  assertValidUuid(roomId, "ID ruang ujian");

  return withPgTransaction(async (client) => {
    const room = await lockRoomAndParentEvent(client, roomId);
    if (!EDITABLE_EVENT_STATUSES.has(room.eventStatus)) {
      throw new AppError(
        "CONFLICT",
        `Ruang ujian tidak dapat dihapus pada event berstatus ${room.eventStatus}`,
      );
    }

    await client.query(`DELETE FROM "ExamRoom" WHERE id = $1`, [roomId]);
    await recordAuditLog(
      {
        actorUserId: auth.userId,
        actorRole: auth.roleCode,
        module: "CBT",
        action: "DELETE",
        entityType: "ExamRoom",
        entityId: roomId,
        oldValues: { examEventId: room.examEventId, name: room.name },
        ipAddress,
      },
    );

    return { deletedId: roomId };
  });
}

export async function autoAllocateEventParticipants(
  auth: AuthenticatedContext,
  eventId: string,
  input: AutoAllocateEventInput,
  ipAddress: string | null = null,
) {
  assertProctoringMutationAllowed(auth);
  assertValidUuid(eventId, "ID event ujian");

  await withPgTransaction(async (client) => {
    const evRes = await client.query<{
      id: string;
      academicYearId: string;
      status: ExamEventStatus;
      defaultRoomCapacity: number;
      startsAt: Date;
      endsAt: Date;
    }>(
      `SELECT id, "academicYearId", status, "defaultRoomCapacity", "startsAt", "endsAt"
       FROM "ExamEvent" WHERE id = $1 FOR UPDATE`,
      [eventId],
    );
    const ev = evRes.rows[0];
    if (!ev) {
      throw new AppError("NOT_FOUND", "Event ujian tidak ditemukan");
    }
    if (!EDITABLE_EVENT_STATUSES.has(ev.status)) {
      throw new AppError(
        "CONFLICT",
        `Distribusi peserta & pengawas terkunci karena event berstatus ${ev.status}`,
      );
    }

    const eligibleStudents = await fetchEligibleStudentsForEvent(
      client,
      eventId,
      ev.academicYearId,
    );

    if (eligibleStudents.length === 0) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Tidak ada siswa aktif yang terdaftar pada kelas peserta ujian CBT event ini",
      );
    }

    const sortedStudents = eligibleStudents.slice().sort((a, b) => {
      if (input.strategy === "ALPHABETICAL") {
        return a.fullName.localeCompare(b.fullName);
      }
      const clsCmp = a.className.localeCompare(b.className);
      return clsCmp !== 0 ? clsCmp : a.fullName.localeCompare(b.fullName);
    });

    if (input.replaceExisting) {
      await client.query(
        `DELETE FROM "ExamRoomStudent" WHERE "examEventId" = $1`,
        [eventId],
      );
      if (input.proctorTeacherIds && input.proctorTeacherIds.length > 0) {
        await client.query(
          `DELETE FROM "ExamRoomProctor" WHERE "examEventId" = $1`,
          [eventId],
        );
      }
    }

    const roomsRes = await client.query<{
      id: string;
      code: string;
      name: string;
      capacity: number;
      displayOrder: number;
    }>(
      `SELECT id, code, name, capacity, "displayOrder"
       FROM "ExamRoom"
       WHERE "examEventId" = $1
       ORDER BY "displayOrder" ASC, code ASC`,
      [eventId],
    );
    const rooms = roomsRes.rows;

    const alreadyAssignedRes = await client.query<{
      studentId: string;
      examRoomId: string;
      seatNumber: number;
    }>(
      `SELECT "studentId", "examRoomId", "seatNumber"
       FROM "ExamRoomStudent"
       WHERE "examEventId" = $1`,
      [eventId],
    );
    const alreadyAssignedIds = new Set(
      alreadyAssignedRes.rows.map((r) => r.studentId),
    );
    const usedCountByRoom = new Map<string, number>();
    const usedSeatsByRoom = new Map<string, Set<number>>();
    for (const r of alreadyAssignedRes.rows) {
      usedCountByRoom.set(r.examRoomId, (usedCountByRoom.get(r.examRoomId) ?? 0) + 1);
      const seatSet = usedSeatsByRoom.get(r.examRoomId) ?? new Set<number>();
      seatSet.add(r.seatNumber);
      usedSeatsByRoom.set(r.examRoomId, seatSet);
    }

    const pendingStudents = sortedStudents.filter(
      (s) => !alreadyAssignedIds.has(s.studentId),
    );

    const remainingCapacity = rooms.reduce(
      (sum, r) => sum + Math.max(0, r.capacity - (usedCountByRoom.get(r.id) ?? 0)),
      0,
    );

    const defaultCap = input.roomCapacity ?? ev.defaultRoomCapacity;
    if (remainingCapacity < pendingStudents.length) {
      if (!input.createMissingRooms) {
        throw new AppError(
          "CONFLICT",
          `Kapasitas seluruh ruang tersisa (${remainingCapacity} kursi) tidak mencukupi untuk ${pendingStudents.length} peserta`,
        );
      }

      const deficit = pendingStudents.length - remainingCapacity;
      const neededNewRooms = Math.ceil(deficit / defaultCap);
      let nextOrder =
        rooms.reduce((max, r) => Math.max(max, r.displayOrder), 0) + 1;

      const existingCodes = new Set(rooms.map((r) => r.code));
      for (let i = 0; i < neededNewRooms; i++) {
        let idx = nextOrder;
        while (existingCodes.has(padRoomCode(idx))) idx++;
        const code = padRoomCode(idx);
        existingCodes.add(code);

        const newRoomRes = await client.query<{
          id: string;
          code: string;
          name: string;
          capacity: number;
          displayOrder: number;
        }>(
          `INSERT INTO "ExamRoom" ("examEventId", code, name, capacity, "displayOrder")
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, code, name, capacity, "displayOrder"`,
          [eventId, code, `Ruang Ujian ${String(idx).padStart(2, "0")}`, defaultCap, nextOrder],
        );
        rooms.push(newRoomRes.rows[0]!);
        nextOrder++;
      }
    }

    // Distribute students across rooms within capacity
    let cursor = 0;
    for (const room of rooms) {
      let currentCount = usedCountByRoom.get(room.id) ?? 0;
      const usedSeats = usedSeatsByRoom.get(room.id) ?? new Set<number>();
      let nextSeat = 1;
      while (cursor < pendingStudents.length && currentCount < room.capacity) {
        const student = pendingStudents[cursor]!;
        while (usedSeats.has(nextSeat)) {
          nextSeat++;
        }
        const seatNumber = nextSeat;
        usedSeats.add(seatNumber);
        nextSeat++;
        await client.query(
          `INSERT INTO "ExamRoomStudent" (
             "examEventId", "examRoomId", "studentId", "seatNumber", "participantNumber"
           ) VALUES ($1, $2, $3, $4, $5)`,
          [
            eventId,
            room.id,
            student.studentId,
            seatNumber,
            formatParticipantNumber(seatNumber),
          ],
        );
        await client.query(
          `INSERT INTO "ProctorParticipantState" ("examEventId", "examRoomId", "studentId")
           VALUES ($1, $2, $3)
           ON CONFLICT ("examRoomId", "studentId") DO NOTHING`,
          [eventId, room.id, student.studentId],
        );
        currentCount++;
        cursor++;
      }
    }

    // Optionally distribute proctors 1 per room (checking anti-conflict!)
    if (input.proctorTeacherIds && input.proctorTeacherIds.length > 0) {
      const uniqueTeachers = [...new Set(input.proctorTeacherIds)];
      await assertNoProctorScheduleConflict(client, {
        teacherIds: uniqueTeachers,
        targetEventId: eventId,
        startsAt: ev.startsAt,
        endsAt: ev.endsAt,
      });

      for (let i = 0; i < rooms.length && i < uniqueTeachers.length; i++) {
        await client.query(
          `INSERT INTO "ExamRoomProctor" (
             "examEventId", "examRoomId", "teacherId", "isLeadProctor", "assignedByUserId"
           ) VALUES ($1, $2, $3, true, $4)
           ON CONFLICT ("examRoomId", "teacherId") DO NOTHING`,
          [eventId, rooms[i]!.id, uniqueTeachers[i]!, auth.userId],
        );
      }
    }

    await recordAuditLog(
      {
        actorUserId: auth.userId,
        actorRole: auth.roleCode,
        module: "CBT",
        action: "UPDATE",
        entityType: "ExamEvent",
        entityId: eventId,
        newValues: {
          autoAllocatedStudents: pendingStudents.length,
          totalRooms: rooms.length,
          strategy: input.strategy,
        },
        ipAddress,
      },
    );
  });

  return getProctoringEventDetail(auth, eventId);
}

export async function updateProctoringRoomRoster(
  auth: AuthenticatedContext,
  roomId: string,
  input: UpdateRoomRosterInput,
  ipAddress: string | null = null,
) {
  assertProctoringMutationAllowed(auth);
  assertValidUuid(roomId, "ID ruang ujian");

  await withPgTransaction(async (client) => {
    const room = await lockRoomAndParentEvent(client, roomId);
    if (!EDITABLE_EVENT_STATUSES.has(room.eventStatus)) {
      throw new AppError(
        "CONFLICT",
        `Penempatan ruang tidak dapat diubah karena event berstatus ${room.eventStatus}`,
      );
    }

    if (input.studentIds !== undefined) {
      const uniqueStudents = [...new Set(input.studentIds)];
      if (uniqueStudents.length > room.capacity) {
        throw new AppError(
          "VALIDATION_ERROR",
          `Kapasitas ruang (${room.capacity} siswa) terlampaui: diminta ${uniqueStudents.length} siswa`,
        );
      }

      const eligible = await fetchEligibleStudentsForEvent(
        client,
        room.examEventId,
        room.academicYearId,
      );
      const eligibleIds = new Set(eligible.map((e) => e.studentId));
      const invalidStudent = uniqueStudents.find((sid) => !eligibleIds.has(sid));
      if (invalidStudent) {
        throw new AppError(
          "VALIDATION_ERROR",
          "Peserta yang dipilih bukan siswa aktif pada kelas yang terdaftar untuk ujian CBT event ini",
        );
      }

      if (uniqueStudents.length > 0) {
        const otherRoomRes = await client.query<{
          studentName: string;
          otherRoomName: string;
        }>(
          `SELECT s."fullName" AS "studentName", r.name AS "otherRoomName"
           FROM "ExamRoomStudent" rs
           JOIN "Student" s ON s.id = rs."studentId"
           JOIN "ExamRoom" r ON r.id = rs."examRoomId"
           WHERE rs."examEventId" = $1
             AND rs."examRoomId" <> $2
             AND rs."studentId" = ANY($3::uuid[])
           LIMIT 1`,
          [room.examEventId, roomId, uniqueStudents],
        );
        if (otherRoomRes.rows[0]) {
          throw new AppError(
            "CONFLICT",
            `Siswa "${otherRoomRes.rows[0].studentName}" sudah terdaftar di "${otherRoomRes.rows[0].otherRoomName}" pada event yang sama`,
          );
        }
      }

      await client.query(`DELETE FROM "ExamRoomStudent" WHERE "examRoomId" = $1`, [
        roomId,
      ]);
      await client.query(
        `DELETE FROM "ProctorParticipantState" WHERE "examRoomId" = $1`,
        [roomId],
      );

      for (let i = 0; i < uniqueStudents.length; i++) {
        const seatNumber = i + 1;
        await client.query(
          `INSERT INTO "ExamRoomStudent" (
             "examEventId", "examRoomId", "studentId", "seatNumber", "participantNumber"
           ) VALUES ($1, $2, $3, $4, $5)`,
          [
            room.examEventId,
            roomId,
            uniqueStudents[i]!,
            seatNumber,
            formatParticipantNumber(seatNumber),
          ],
        );
        await client.query(
          `INSERT INTO "ProctorParticipantState" ("examEventId", "examRoomId", "studentId")
           VALUES ($1, $2, $3)`,
          [room.examEventId, roomId, uniqueStudents[i]!],
        );
      }
    }

    if (input.proctorTeacherIds !== undefined) {
      const uniqueTeachers = [...new Set(input.proctorTeacherIds)];
      if (uniqueTeachers.length > 0) {
        await assertNoProctorScheduleConflict(client, {
          teacherIds: uniqueTeachers,
          targetEventId: room.examEventId,
          targetRoomId: roomId,
          startsAt: room.startsAt,
          endsAt: room.endsAt,
        });
      }

      await client.query(`DELETE FROM "ExamRoomProctor" WHERE "examRoomId" = $1`, [
        roomId,
      ]);
      for (let i = 0; i < uniqueTeachers.length; i++) {
        await client.query(
          `INSERT INTO "ExamRoomProctor" (
             "examEventId", "examRoomId", "teacherId", "isLeadProctor", "assignedByUserId"
           ) VALUES ($1, $2, $3, $4, $5)`,
          [room.examEventId, roomId, uniqueTeachers[i]!, i === 0, auth.userId],
        );
      }
    }

    await recordAuditLog(
      {
        actorUserId: auth.userId,
        actorRole: auth.roleCode,
        module: "CBT",
        action: "UPDATE",
        entityType: "ExamRoom",
        entityId: roomId,
        newValues: {
          studentCount: input.studentIds?.length,
          proctorTeacherIds: input.proctorTeacherIds,
        },
        ipAddress,
      },
    );
  });

  return getProctorRoomDetail(auth, roomId);
}

export async function getProctorRoomDetail(
  auth: AuthenticatedContext,
  roomId: string,
) {
  assertStaffOrProctorViewer(auth);
  assertValidUuid(roomId, "ID ruang ujian");

  const { data: room, error } = await supabaseAdmin
    .from("ExamRoom")
    .select(
      `
      *,
      event:ExamEvent(
        id,
        title,
        status,
        startsAt,
        endsAt,
        semesterId,
        academicYearId,
        eventExams:ExamEventExam(
          examId,
          exam:Exam(id, title, durationMinutes, status, subject:Subject(id, code, name))
        )
      ),
      proctors:ExamRoomProctor(id, teacherId, isLeadProctor, teacher:TeacherStaff(id, nip, fullName)),
      students:ExamRoomStudent(
        id,
        seatNumber,
        participantNumber,
        studentId,
        student:Student(
          id,
          nis,
          fullName,
          enrollments:ClassEnrollment(id, isActive, classRoom:ClassRoom(id, name))
        )
      )
    `,
    )
    .eq("id", roomId)
    .maybeSingle();

  if (error) throw error;
  if (!room) {
    throw new AppError("NOT_FOUND", "Ruang ujian tidak ditemukan");
  }

  const eventObj = Array.isArray(room.event) ? room.event[0] : room.event;
  const proctors = (room.proctors ?? []) as Array<{ teacherId: string }>;

  if (auth.roleCode === "GURU") {
    if (!auth.teacherId) {
      throw new AppError("FORBIDDEN", "Profil guru pengawas tidak ditemukan");
    }
    const isAssigned = proctors.some((p) => p.teacherId === auth.teacherId);
    if (!isAssigned) {
      throw new AppError(
        "FORBIDDEN",
        "Anda hanya dapat mengakses ruang ujian yang ditugaskan kepada Anda",
      );
    }
    if (eventObj?.status === "DRAFT" || eventObj?.status === "CANCELLED") {
      throw new AppError(
        "FORBIDDEN",
        "Ruang ujian belum aktif atau event dibatalkan",
      );
    }
  }

  const sortedStudents = (
    (room.students ?? []) as Array<{ seatNumber: number }>
  )
    .slice()
    .sort((a, b) => a.seatNumber - b.seatNumber);

  return {
    ...room,
    students: sortedStudents,
  };
}

export async function listMyProctorRooms(auth: AuthenticatedContext) {
  assertStaffOrProctorViewer(auth);

  if (auth.roleCode === "GURU" && !auth.teacherId) {
    return [];
  }

  if (auth.roleCode === "GURU") {
    if (!auth.teacherId) {
      return [];
    }
    const { data, error } = await supabaseAdmin
      .from("ExamRoomProctor")
      .select(
        `
        id,
        isLeadProctor,
        room:ExamRoom(
          id,
          code,
          name,
          location,
          capacity,
          displayOrder,
          students:ExamRoomStudent(id),
          event:ExamEvent(id, title, status, startsAt, endsAt)
        )
      `,
      )
      .eq("teacherId", auth.teacherId!);

    if (error) throw error;
    return (data ?? []).filter((row) => {
      const r = Array.isArray(row.room) ? row.room[0] : row.room;
      const ev = r ? (Array.isArray(r.event) ? r.event[0] : r.event) : null;
      return ev && ev.status !== "DRAFT" && ev.status !== "CANCELLED";
    });
  }

  // ADMIN / WAKIL_KEPALA_SEKOLAH overview list of rooms
  const { data, error } = await supabaseAdmin
    .from("ExamRoom")
    .select(
      `
      id,
      code,
      name,
      location,
      capacity,
      displayOrder,
      students:ExamRoomStudent(id),
      proctors:ExamRoomProctor(id, teacherId, teacher:TeacherStaff(id, fullName)),
      event:ExamEvent(id, title, status, startsAt, endsAt)
    `,
    )
    .order("displayOrder", { ascending: true });

  if (error) throw error;
  return data ?? [];
}

export async function generateProctoringSchedulePdf(
  auth: AuthenticatedContext,
  eventId: string,
): Promise<{ buffer: Buffer; filename: string }> {
  const event = (await getProctoringEventDetail(auth, eventId)) as {
    id: string;
    title: string;
    status: ExamEventStatus;
    startsAt: string;
    endsAt: string;
    defaultRoomCapacity: number;
    semester?: { name?: string } | Array<{ name?: string }> | null;
    academicYear?: { name?: string } | Array<{ name?: string }> | null;
    eventExams?: Array<{
      exam?: {
        title?: string;
        subject?: { name?: string } | Array<{ name?: string }> | null;
      } | Array<{ title?: string; subject?: { name?: string } }> | null;
    }>;
    rooms?: Array<{
      code: string;
      name: string;
      location?: string | null;
      capacity: number;
      proctors?: Array<{
        teacher?: { fullName?: string; nip?: string | null } | Array<{ fullName?: string; nip?: string | null }> | null;
      }>;
      students?: Array<{
        seatNumber: number;
        participantNumber: string;
        student?: { nis?: string; fullName?: string } | Array<{ nis?: string; fullName?: string }> | null;
      }>;
    }>;
  };

  const rooms = event.rooms ?? [];
  const semester = Array.isArray(event.semester) ? event.semester[0] : event.semester;
  const academicYear = Array.isArray(event.academicYear)
    ? event.academicYear[0]
    : event.academicYear;

  const examTitles = (event.eventExams ?? [])
    .map((ee) => {
      const ex = Array.isArray(ee.exam) ? ee.exam[0] : ee.exam;
      return ex?.title;
    })
    .filter(Boolean)
    .join(", ");

  const totalStudents = rooms.reduce((sum, r) => sum + (r.students?.length ?? 0), 0);
  const totalProctors = rooms.reduce((sum, r) => sum + (r.proctors?.length ?? 0), 0);

  const roomSummaryRows = rooms.map((r, idx) => {
    const proctorNames = (r.proctors ?? [])
      .map((p) => {
        const t = Array.isArray(p.teacher) ? p.teacher[0] : p.teacher;
        return t?.fullName;
      })
      .filter(Boolean)
      .join(", ");
    return {
      no: idx + 1,
      code: r.code,
      name: r.name,
      location: r.location ?? "-",
      occupancy: `${r.students?.length ?? 0} / ${r.capacity}`,
      proctors: proctorNames || "Belum ditetapkan",
    };
  });

  const roomRosterSections = rooms.map((r) => ({
    title: `Daftar Peserta ${r.code} — ${r.name} (${r.students?.length ?? 0}/${r.capacity} siswa)`,
    emptyMessage: "Belum ada peserta ditempatkan di ruang ini.",
    columns: [
      { key: "seat", label: "Kursi", widthPercent: 10, align: "center" as const },
      { key: "participantNumber", label: "No. Peserta", widthPercent: 18, align: "center" as const },
      { key: "nis", label: "NIS", widthPercent: 22 },
      { key: "fullName", label: "Nama Siswa", widthPercent: 50 },
    ],
    rows: (r.students ?? []).map((s) => {
      const st = Array.isArray(s.student) ? s.student[0] : s.student;
      return {
        seat: s.seatNumber,
        participantNumber: s.participantNumber,
        nis: st?.nis ?? "-",
        fullName: st?.fullName ?? "-",
      };
    }),
  }));

  const buffer = await renderStructuredPdfBuffer({
    title: `JADWAL PENGAWAS & PEMBAGIAN RUANG UJIAN`,
    subtitle: event.title,
    printedBy: auth.username,
    includeSignature: true,
    metadata: [
      { label: "Event Ujian", value: event.title },
      { label: "Ujian CBT Terkait", value: examTitles || "-" },
      {
        label: "Tahun Ajaran / Semester",
        value: `${academicYear?.name ?? "-"} / ${semester?.name ?? "-"}`,
      },
      {
        label: "Jadwal Pelaksanaan",
        value: `${formatPdfDateId(event.startsAt)} s.d. ${formatPdfDateId(event.endsAt)}`,
      },
      { label: "Status Event", value: event.status },
      { label: "Kapasitas Default", value: `${event.defaultRoomCapacity} siswa / ruang` },
    ],
    stats: [
      { label: "Total Ruang", value: rooms.length },
      { label: "Total Peserta", value: totalStudents },
      { label: "Total Pengawas", value: totalProctors },
    ],
    sections: [
      {
        title: "Rekap Pembagian Ruang & Guru Pengawas",
        emptyMessage: "Belum ada ruang ujian pada event ini.",
        columns: [
          { key: "no", label: "No", widthPercent: 6, align: "center" },
          { key: "code", label: "Kode", widthPercent: 10 },
          { key: "name", label: "Nama Ruang", widthPercent: 26 },
          { key: "location", label: "Lokasi", widthPercent: 16 },
          { key: "occupancy", label: "Terisi", widthPercent: 12, align: "center" },
          { key: "proctors", label: "Guru Pengawas", widthPercent: 30 },
        ],
        rows: roomSummaryRows,
      },
      ...roomRosterSections,
    ],
  });

  await recordAuditLog({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "CBT",
    action: "EXPORT",
    entityType: "ExamEvent",
    entityId: eventId,
    newValues: { roomsCount: rooms.length, totalStudents },
  });

  return {
    buffer,
    filename: `jadwal-pengawas-${eventId.slice(0, 8)}.pdf`,
  };
}
