import type { ExamStatus, QuestionType } from "@/lib/enums";
import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import {
  cbtAnswerRateLimiter,
  cbtHeartbeatRateLimiter,
} from "@/modules/auth/rate-limit";
import { getLiveKitConfig } from "@/lib/media/livekit-adapter";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import type {
  CreateExamInput,
  CreateQuestionBankInput,
  CreateQuestionInput,
  ExamListQuery,
  GradeEssayInput,
  QuestionBankListQuery,
  ReopenOrResetAttemptInput,
  SaveAnswerInput,
  TelemetryInput,
  UpdateExamStatusInput,
} from "@/lib/validators/cbt";

// ============================================================================
// TYPES & PURE HELPERS
// ============================================================================

export interface StoredQuestionOption {
  id: string;
  text: string;
  isCorrect?: boolean;
}

export interface SanitizedQuestionOption {
  id: string;
  text: string;
}

export interface ObjectiveQuestionInput {
  id: string;
  type: QuestionType;
  options?: unknown;
  correctAnswer?: string | null;
  points: number;
}

export interface ObjectiveAnswerInput {
  questionId: string;
  selectedOptionId?: string | null;
  essayText?: string | null;
}

export interface GradedObjectiveAnswer {
  questionId: string;
  isCorrect: boolean;
  scoreAwarded: number;
}

export interface ObjectiveGradingResult {
  gradedAnswers: GradedObjectiveAnswer[];
  objectiveScore: number;
  hasEssay: boolean;
  maxObjectiveScore: number;
  maxTotalScore: number;
}

/**
 * Compute server-enforced attempt expiration timestamp:
 * min(startedAt + durationMinutes, examEndAt).
 */
export function computeAttemptExpiresAt(
  startedAt: Date,
  durationMinutes: number,
  examEndAt: Date,
): Date {
  const durationEndMs = startedAt.getTime() + durationMinutes * 60_000;
  const examEndMs = examEndAt.getTime();
  return new Date(Math.min(durationEndMs, examEndMs));
}

/**
 * Check whether current time is within expiresAt + graceSeconds.
 */
export function isWithinGracePeriod(
  now: Date,
  expiresAt: Date,
  graceSeconds = 15,
): boolean {
  return now.getTime() <= expiresAt.getTime() + graceSeconds * 1000;
}

function parseQuestionOptions(raw: unknown): StoredQuestionOption[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === "object" && item !== null,
    )
    .map((item) => ({
      id: String(item.id ?? ""),
      text: String(item.text ?? ""),
      isCorrect: Boolean(item.isCorrect),
    }))
    .filter((item) => item.id.length > 0);
}

/**
 * Strip answer keys (`isCorrect`, `correctAnswer`) before sending questions to students.
 */
export function stripQuestionAnswerKeys(rawOptions: unknown): SanitizedQuestionOption[] {
  return parseQuestionOptions(rawOptions).map(({ id, text }) => ({ id, text }));
}

/**
 * Auto-grade objective questions (MULTIPLE_CHOICE, TRUE_FALSE) and detect ESSAY presence.
 */
export function gradeObjectiveQuestions(
  questions: ObjectiveQuestionInput[],
  answers: ObjectiveAnswerInput[],
): ObjectiveGradingResult {
  const answerMap = new Map<string, ObjectiveAnswerInput>();
  for (const ans of answers) {
    answerMap.set(ans.questionId, ans);
  }

  const gradedAnswers: GradedObjectiveAnswer[] = [];
  let objectiveScore = 0;
  let hasEssay = false;
  let maxObjectiveScore = 0;
  let maxTotalScore = 0;

  for (const q of questions) {
    maxTotalScore += q.points;

    if (q.type === "ESSAY") {
      hasEssay = true;
      continue;
    }

    maxObjectiveScore += q.points;
    const answer = answerMap.get(q.id);
    const selectedId = answer?.selectedOptionId?.trim() ?? null;

    let isCorrect = false;
    const options = parseQuestionOptions(q.options);

    if (q.type === "MULTIPLE_CHOICE") {
      if (selectedId && options.length > 0) {
        const matched = options.find((opt) => opt.id === selectedId);
        isCorrect = Boolean(matched?.isCorrect);
      }
    } else if (q.type === "TRUE_FALSE") {
      if (selectedId) {
        if (options.length > 0) {
          const matched = options.find(
            (opt) => opt.id.toUpperCase() === selectedId.toUpperCase(),
          );
          isCorrect = Boolean(matched?.isCorrect);
        } else if (q.correctAnswer) {
          isCorrect =
            selectedId.toUpperCase() === q.correctAnswer.trim().toUpperCase();
        }
      }
    }

    const scoreAwarded = isCorrect ? q.points : 0;
    objectiveScore += scoreAwarded;
    gradedAnswers.push({
      questionId: q.id,
      isCorrect,
      scoreAwarded,
    });
  }

  return {
    gradedAnswers,
    objectiveScore,
    hasEssay,
    maxObjectiveScore,
    maxTotalScore,
  };
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const current = copy[i] as T;
    copy[i] = copy[j] as T;
    copy[j] = current;
  }
  return copy;
}

const VALID_EXAM_TRANSITIONS: Record<ExamStatus, ExamStatus[]> = {
  DRAFT: ["PUBLISHED", "ARCHIVED"],
  PUBLISHED: ["ONGOING", "CLOSED", "ARCHIVED"],
  ONGOING: ["CLOSED", "ARCHIVED"],
  CLOSED: ["PUBLISHED", "ONGOING", "ARCHIVED"],
  ARCHIVED: [],
};

function assertNotStudent(auth: AuthenticatedContext, message: string): void {
  if (auth.roleCode === "SISWA") {
    throw new AppError("FORBIDDEN", message);
  }
}

async function resolveTeacherId(auth: AuthenticatedContext): Promise<string> {
  if (auth.teacherId) return auth.teacherId;

  const { data: staff, error: staffErr } = await supabaseAdmin
    .from("TeacherStaff")
    .select("id")
    .eq("userId", auth.userId)
    .limit(1)
    .maybeSingle();

  if (staffErr) throw staffErr;
  if (staff) return staff.id;

  if (auth.roleCode === "ADMIN") {
    const { data: fallbackStaff, error: fbErr } = await supabaseAdmin
      .from("TeacherStaff")
      .select("id")
      .order("createdAt", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (fbErr) throw fbErr;
    if (fallbackStaff) return fallbackStaff.id;
  }

  throw new AppError(
    "VALIDATION_ERROR",
    "Akun guru/staf diperlukan untuk membuat data CBT",
  );
}

// ============================================================================
// QUESTION BANKS & QUESTIONS
// ============================================================================

const CBT_QUESTION_SET_TTL_MS = 60_000;
const examQuestionSetCache = new Map<
  string,
  { questionIds: Set<string>; expiresAt: number }
>();
const examQuestionSetInflight = new Map<string, Promise<Set<string>>>();

async function isQuestionInExam(
  examId: string,
  questionId: string,
): Promise<boolean> {
  if (process.env.VITEST === "true") {
    const { data, error } = await supabaseAdmin
      .from("ExamQuestion")
      .select("id")
      .eq("examId", examId)
      .eq("questionId", questionId)
      .maybeSingle();
    if (error) throw error;
    return Boolean(data);
  }

  const now = Date.now();
  const cached = examQuestionSetCache.get(examId);
  if (cached && cached.expiresAt > now) {
    return cached.questionIds.has(questionId);
  }

  let inflight = examQuestionSetInflight.get(examId);
  if (!inflight) {
    inflight = Promise.resolve(
      supabaseAdmin
        .from("ExamQuestion")
        .select("questionId")
        .eq("examId", examId),
    )
      .then(({ data, error }) => {
        if (error) throw error;
        const rows = Array.isArray(data) ? data : data ? [data] : [];
        const set = new Set(rows.map((r) => String(r.questionId)));
        examQuestionSetCache.set(examId, {
          questionIds: set,
          expiresAt: Date.now() + CBT_QUESTION_SET_TTL_MS,
        });
        return set;
      })
      .finally(() => {
        examQuestionSetInflight.delete(examId);
      });
    examQuestionSetInflight.set(examId, inflight);
  }

  const validQuestionIds = await inflight;
  return validQuestionIds.has(questionId);
}

export function invalidateExamQuestionCache(examId?: string): void {
  if (examId) {
    examQuestionSetCache.delete(examId);
  } else {
    examQuestionSetCache.clear();
  }
}

export async function listQuestionBanks(
  auth: AuthenticatedContext,
  query: QuestionBankListQuery,
) {
  assertNotStudent(auth, "Siswa tidak memiliki akses ke bank soal");

  const skip = (query.page - 1) * query.limit;

  let bankQuery = supabaseAdmin
    .from("QuestionBank")
    .select(
      `
      *,
      subject:Subject(id, code, name),
      teacher:TeacherStaff(id, nip, fullName),
      questions:Question(*)
    `,
      { count: "exact" },
    );

  if (query.subjectId) {
    bankQuery = bankQuery.eq("subjectId", query.subjectId);
  }
  if (query.gradeLevel) {
    bankQuery = bankQuery.eq("gradeLevel", query.gradeLevel);
  }

  const { data, count, error } = await bankQuery
    .order("createdAt", { ascending: false })
    .range(skip, skip + query.limit - 1);

  if (error) throw error;

  const items = (data ?? []).map((bank) => ({
    ...bank,
    questions: ((bank.questions ?? []) as Array<{ createdAt: string }>)
      .slice()
      .sort((a, b) =>
        new Date(a.createdAt).toISOString().localeCompare(new Date(b.createdAt).toISOString()),
      ),
  }));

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

export async function createQuestionBank(
  auth: AuthenticatedContext,
  input: CreateQuestionBankInput,
) {
  assertNotStudent(auth, "Siswa tidak dapat membuat bank soal");
  const teacherId = await resolveTeacherId(auth);

  const { data: subject, error: subjErr } = await supabaseAdmin
    .from("Subject")
    .select("id")
    .eq("id", input.subjectId)
    .maybeSingle();

  if (subjErr) throw subjErr;
  if (!subject) {
    throw new AppError("NOT_FOUND", "Mata pelajaran tidak ditemukan");
  }

  const { data: created, error } = await supabaseAdmin
    .from("QuestionBank")
    .insert({
      subjectId: input.subjectId,
      teacherId,
      title: input.title,
      gradeLevel: input.gradeLevel,
    })
    .select(
      "*, subject:Subject(id, code, name), teacher:TeacherStaff(id, nip, fullName), questions:Question(*)",
    )
    .single();

  if (error || !created) {
    throw error ?? new Error("Failed to create question bank");
  }

  return created;
}

export async function addQuestion(
  auth: AuthenticatedContext,
  bankId: string,
  input: CreateQuestionInput,
) {
  assertNotStudent(auth, "Siswa tidak dapat menambahkan soal");

  const { data: bank, error: bankErr } = await supabaseAdmin
    .from("QuestionBank")
    .select("id, teacherId")
    .eq("id", bankId)
    .maybeSingle();

  if (bankErr) throw bankErr;
  if (!bank) {
    throw new AppError("NOT_FOUND", "Bank soal tidak ditemukan");
  }

  if (
    auth.roleCode === "GURU" &&
    auth.teacherId &&
    bank.teacherId !== auth.teacherId
  ) {
    throw new AppError(
      "FORBIDDEN",
      "Anda hanya dapat menambahkan soal ke bank soal milik Anda",
    );
  }

  let normalizedOptions: unknown = null;
  let normalizedCorrectAnswer = input.correctAnswer ?? null;

  if (input.type === "MULTIPLE_CHOICE" && input.options) {
    normalizedOptions = input.options;
  } else if (input.type === "TRUE_FALSE") {
    if (input.options && input.options.length === 2) {
      normalizedOptions = input.options;
      const correctOpt = input.options.find((o) => o.isCorrect);
      normalizedCorrectAnswer = correctOpt?.id ?? normalizedCorrectAnswer;
    } else if (normalizedCorrectAnswer) {
      const upper = normalizedCorrectAnswer.trim().toUpperCase();
      normalizedCorrectAnswer = upper;
      normalizedOptions = [
        { id: "TRUE", text: "Benar", isCorrect: upper === "TRUE" },
        { id: "FALSE", text: "Salah", isCorrect: upper === "FALSE" },
      ];
    }
  }

  const { data: created, error } = await supabaseAdmin
    .from("Question")
    .insert({
      bankId,
      type: input.type,
      prompt: input.prompt,
      options: normalizedOptions,
      correctAnswer: normalizedCorrectAnswer,
      points: input.points,
      imageUrl: input.imageUrl ? input.imageUrl : null,
    })
    .select()
    .single();

  if (error || !created) {
    throw error ?? new Error("Failed to create question");
  }

  return created;
}

// ============================================================================
// EXAMS
// ============================================================================

export async function listExams(
  auth: AuthenticatedContext,
  query: ExamListQuery,
) {
  const skip = (query.page - 1) * query.limit;

  if (auth.roleCode === "SISWA") {
    if (!auth.studentId) {
      throw new AppError("FORBIDDEN", "Profil siswa tidak ditemukan");
    }

    const [enrRes, proctorInit] = await Promise.all([
      supabaseAdmin
        .from("ClassEnrollment")
        .select("classRoomId")
        .eq("studentId", auth.studentId),
      resolveStudentProctoringContexts(auth.studentId, []),
    ]);

    if (enrRes.error) throw enrRes.error;

    const classRoomIds = (enrRes.data ?? []).map((e) => e.classRoomId as string);
    const { contextByExamId: prePlacedContexts, placedExamIds } = proctorInit;

    if (classRoomIds.length === 0 && placedExamIds.length === 0) {
      return {
        items: [],
        meta: { page: query.page, limit: query.limit, total: 0, totalPages: 1 },
      };
    }

    let classExams: Array<Record<string, unknown>> = [];
    let count: number | null = 0;

    if (classRoomIds.length > 0) {
      let examQuery = supabaseAdmin
        .from("Exam")
        .select(
          `
          *,
          subject:Subject(id, code, name),
          semester:Semester(id, number, name),
          examQuestions:ExamQuestion(id),
          attempts:ExamAttempt(id, studentId, status, startedAt, expiresAt, submittedAt, totalScore)
        `,
          { count: "exact" },
        )
        .in("status", ["PUBLISHED", "ONGOING"])
        .overlaps("classRoomIds", classRoomIds);

      if (query.subjectId) {
        examQuery = examQuery.eq("subjectId", query.subjectId);
      }
      if (query.semesterId) {
        examQuery = examQuery.eq("semesterId", query.semesterId);
      }

      const { data: fetchedExams, count: fetchedCount, error } = await examQuery
        .order("startAt", { ascending: true })
        .range(skip, skip + query.limit - 1);

      if (error) throw error;
      classExams = (fetchedExams ?? []) as Array<Record<string, unknown>>;
      count = fetchedCount;
    }

    const existingIds = new Set(classExams.map((ex) => String(ex.id)));
    const extraExamIds = placedExamIds.filter((id) => !existingIds.has(id));
    let extraExams: Array<Record<string, unknown>> = [];

    if (extraExamIds.length > 0 && query.page === 1) {
      let extraQuery = supabaseAdmin
        .from("Exam")
        .select(
          `
          *,
          subject:Subject(id, code, name),
          semester:Semester(id, number, name),
          examQuestions:ExamQuestion(id),
          attempts:ExamAttempt(id, studentId, status, startedAt, expiresAt, submittedAt, totalScore)
        `,
        )
        .in("status", ["PUBLISHED", "ONGOING"])
        .in("id", extraExamIds);

      if (query.subjectId) {
        extraQuery = extraQuery.eq("subjectId", query.subjectId);
      }
      if (query.semesterId) {
        extraQuery = extraQuery.eq("semesterId", query.semesterId);
      }

      const { data: fetchedExtra, error: extraErr } = await extraQuery.order(
        "startAt",
        { ascending: true },
      );
      if (extraErr) throw extraErr;
      extraExams = (fetchedExtra ?? []) as Array<Record<string, unknown>>;
    }

    const exams = [...classExams, ...extraExams];
    const allExamIds = exams.map((e) => String(e.id));
    const unplacedExamIds = allExamIds.filter((id) => !prePlacedContexts.has(id));
    const contextByExamId =
      unplacedExamIds.length > 0
        ? await attachUnplacedExamEventContexts(unplacedExamIds, prePlacedContexts)
        : prePlacedContexts;

    const sanitized = exams.map((exam) => {
      const attempts = ((exam.attempts ?? []) as Array<{
        id: string;
        studentId: string;
        status: string;
        startedAt: string;
        expiresAt: string;
        submittedAt: string | null;
        totalScore: number | string | null;
      }>).filter((a) => a.studentId === auth.studentId);
      const attempt = attempts[0] ?? null;
      const canSeeScore =
        attempt !== null &&
        (attempt.status === "GRADED" ||
          (exam.showResultImmediately && attempt.status !== "IN_PROGRESS"));
      const proctoringEvent = contextByExamId.get(String(exam.id)) ?? null;

      return {
        id: exam.id,
        title: exam.title,
        subject: exam.subject,
        semester: exam.semester,
        durationMinutes: exam.durationMinutes,
        startAt: exam.startAt,
        endAt: exam.endAt,
        shuffleQuestions: exam.shuffleQuestions,
        showResultImmediately: exam.showResultImmediately,
        status: exam.status,
        questionCount: Array.isArray(exam.examQuestions)
          ? exam.examQuestions.length
          : 0,
        proctoringEvent,
        myAttempt: attempt
          ? {
              id: attempt.id,
              status: attempt.status,
              startedAt: attempt.startedAt,
              expiresAt: attempt.expiresAt,
              submittedAt: attempt.submittedAt,
              totalScore:
                canSeeScore && attempt.totalScore !== null
                  ? Number(attempt.totalScore)
                  : null,
            }
          : null,
      };
    });

    const total = (count ?? classExams.length) + extraExams.length;

    return {
      items: sanitized,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  let staffExamQuery = supabaseAdmin
    .from("Exam")
    .select(
      `
      *,
      subject:Subject(id, code, name),
      semester:Semester(id, number, name),
      createdByTeacher:TeacherStaff(id, nip, fullName),
      examQuestions:ExamQuestion(id),
      attempts:ExamAttempt(id)
    `,
      { count: "exact" },
    );

  if (auth.roleCode === "GURU" && auth.teacherId) {
    const { data: teacherAssigns } = await supabaseAdmin
      .from("TeachingAssignment")
      .select("subjectId")
      .eq("teacherId", auth.teacherId);
    const subjectIds = Array.from(
      new Set((teacherAssigns ?? []).map((a) => a.subjectId as string)),
    );
    if (subjectIds.length > 0) {
      staffExamQuery = staffExamQuery.in("subjectId", subjectIds);
    } else {
      staffExamQuery = staffExamQuery.eq("createdByTeacherId", auth.teacherId);
    }
  }

  if (query.status) {
    staffExamQuery = staffExamQuery.eq("status", query.status);
  }
  if (query.examType) {
    staffExamQuery = staffExamQuery.eq("examType", query.examType);
  }
  if (query.subjectId) {
    staffExamQuery = staffExamQuery.eq("subjectId", query.subjectId);
  }
  if (query.semesterId) {
    staffExamQuery = staffExamQuery.eq("semesterId", query.semesterId);
  }

  const { data, count, error } = await staffExamQuery
    .order("createdAt", { ascending: false })
    .range(skip, skip + query.limit - 1);

  if (error) throw error;

  const items = (data ?? []).map((exam) => {
    const { examQuestions, attempts, ...rest } = exam as Record<string, unknown>;
    return {
      ...rest,
      _count: {
        examQuestions: Array.isArray(examQuestions) ? examQuestions.length : 0,
        attempts: Array.isArray(attempts) ? attempts.length : 0,
      },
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

export async function createExam(
  auth: AuthenticatedContext,
  input: CreateExamInput,
  ipAddress?: string | null,
) {
  assertNotStudent(auth, "Siswa tidak dapat membuat ujian");
  const createdByTeacherId = await resolveTeacherId(auth);

  const resolvedExamType =
    input.examType ??
    (auth.roleCode === "GURU" ? "ULANGAN_HARIAN" : "UJIAN_BESAR");

  if (auth.roleCode === "GURU") {
    if (resolvedExamType !== "ULANGAN_HARIAN") {
      throw new AppError(
        "FORBIDDEN",
        "Guru mata pelajaran hanya berwenang membuat Ulangan Harian; Ujian Besar / PTS / PAS dikelola oleh Admin atau Wakil Bidang Kurikulum.",
      );
    }
    if (auth.teacherId) {
      const { data: teachesSubject, error: taErr } = await supabaseAdmin
        .from("TeachingAssignment")
        .select("id, classRoomId")
        .eq("teacherId", auth.teacherId)
        .eq("subjectId", input.subjectId)
        .eq("semesterId", input.semesterId);
      if (taErr) throw taErr;
      const allowedClasses = new Set((teachesSubject ?? []).map((a) => a.classRoomId));
      const allAllowed = input.classRoomIds.every((cid) => allowedClasses.has(cid));
      if (!teachesSubject?.length || !allAllowed) {
        throw new AppError(
          "FORBIDDEN",
          "Guru mata pelajaran hanya dapat membuat Ulangan Harian untuk kelas & mata pelajaran yang diampu.",
        );
      }
    }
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

  const uniqueQuestionIds = Array.from(
    new Set(input.questions.map((q) => q.questionId)),
  );
  const { data: foundQuestions, error: qErr } = await supabaseAdmin
    .from("Question")
    .select("id")
    .in("id", uniqueQuestionIds);

  if (qErr) throw qErr;
  if ((foundQuestions ?? []).length !== uniqueQuestionIds.length) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Satu atau lebih soal tidak ditemukan di bank soal",
    );
  }

  const examId = await withPgTransaction(async (client) => {
    const examRes = await client.query<{
      id: string;
      title: string;
      status: string;
      examType: string;
    }>(
      `INSERT INTO "Exam" (
         "title", "examType", "subjectId", "semesterId", "classRoomIds",
         "createdByTeacherId", "durationMinutes", "startAt", "endAt",
         "shuffleQuestions", "showResultImmediately", "status", "reportedToWakasekAt"
       )
       VALUES ($1, $2, $3, $4, $5::uuid[], $6, $7, $8, $9, $10, $11, 'DRAFT', $12)
       RETURNING id, title, status, "examType"`,
      [
        input.title,
        resolvedExamType,
        input.subjectId,
        input.semesterId,
        input.classRoomIds,
        createdByTeacherId,
        input.durationMinutes,
        new Date(input.startAt),
        new Date(input.endAt),
        input.shuffleQuestions,
        input.showResultImmediately,
        resolvedExamType === "ULANGAN_HARIAN" ? new Date() : null,
      ],
    );
    const created = examRes.rows[0]!;

    for (let idx = 0; idx < input.questions.length; idx += 1) {
      const q = input.questions[idx]!;
      await client.query(
        `INSERT INTO "ExamQuestion" ("examId", "questionId", "orderIndex", "pointsOverride")
         VALUES ($1, $2, $3, $4)`,
        [
          created.id,
          q.questionId,
          q.orderIndex ?? idx,
          q.pointsOverride ?? null,
        ],
      );
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'CBT', 'CREATE_EXAM', 'Exam', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        created.id,
        JSON.stringify({
          title: created.title,
          status: created.status,
          questionCount: input.questions.length,
        }),
        ipAddress ?? null,
      ],
    );

    return created.id;
  });

  const { data: exam, error: fetchErr } = await supabaseAdmin
    .from("Exam")
    .select(
      "*, subject:Subject(id, code, name), semester:Semester(id, number, name), examQuestions:ExamQuestion(id)",
    )
    .eq("id", examId)
    .single();

  if (fetchErr || !exam) {
    throw fetchErr ?? new Error("Failed to fetch created exam");
  }

  if (resolvedExamType === "ULANGAN_HARIAN") {
    try {
      const { data: wakaseks } = await supabaseAdmin
        .from("User")
        .select("id")
        .eq("roleCode", "WAKIL_KEPALA_SEKOLAH")
        .eq("isActive", true)
        .is("deletedAt", null);
      if (wakaseks && wakaseks.length > 0) {
        const subjectInfo = (exam as { subject?: { code?: string; name?: string } | null }).subject;
        const notifRows = wakaseks.map((w) => ({
          userId: w.id,
          module: "CBT",
          title: `Laporan Ulangan Harian Baru: ${input.title}`,
          message: `Guru mapel membuat Ulangan Harian untuk ${subjectInfo?.name ?? "Mata Pelajaran"} (${input.classRoomIds.length} kelas). Pantau pada Laporan Ulangan Harian.`,
          actionUrl: "/cbt?tab=DAILY_REPORTS",
        }));
        await supabaseAdmin.from("Notification").insert(notifRows);
      }
    } catch {
      // Best-effort Wakasek notification
    }
  }

  const { examQuestions, ...rest } = exam as Record<string, unknown>;
  return {
    ...rest,
    _count: {
      examQuestions: Array.isArray(examQuestions) ? examQuestions.length : 0,
    },
  };
}

export async function updateExamStatus(
  auth: AuthenticatedContext,
  examId: string,
  input: UpdateExamStatusInput,
  ipAddress?: string | null,
) {
  assertNotStudent(auth, "Siswa tidak dapat mengubah status ujian");

  const { data: exam, error: existErr } = await supabaseAdmin
    .from("Exam")
    .select("id, status, title, startAt, endAt, createdByTeacherId")
    .eq("id", examId)
    .maybeSingle();

  if (existErr) throw existErr;
  if (!exam) {
    throw new AppError("NOT_FOUND", "Ujian tidak ditemukan");
  }

  if (
    auth.roleCode === "GURU" &&
    auth.teacherId &&
    exam.createdByTeacherId &&
    exam.createdByTeacherId !== auth.teacherId
  ) {
    throw new AppError(
      "FORBIDDEN",
      "Anda hanya dapat mengubah status ujian yang Anda buat",
    );
  }

  const currentStatus = exam.status as ExamStatus;
  const allowedNext = VALID_EXAM_TRANSITIONS[currentStatus] ?? [];
  if (!allowedNext.includes(input.status)) {
    throw new AppError(
      "CONFLICT",
      `Transisi status ujian dari ${exam.status} ke ${input.status} tidak valid`,
    );
  }

  const now = new Date();
  let nextEndAt: Date | null = null;
  if (input.endAt) {
    nextEndAt = new Date(input.endAt);
    if (nextEndAt <= new Date(exam.startAt)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Waktu selesai ujian harus setelah waktu mulai",
      );
    }
    if (
      (input.status === "PUBLISHED" || input.status === "ONGOING") &&
      nextEndAt <= now
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Waktu selesai ujian baru harus di masa mendatang untuk membuka kembali ujian",
      );
    }
  } else if (
    currentStatus === "CLOSED" &&
    (input.status === "PUBLISHED" || input.status === "ONGOING") &&
    new Date(exam.endAt) <= now
  ) {
    nextEndAt = new Date(now.getTime() + 2 * 60 * 60_000);
  }

  await withPgTransaction(async (client) => {
    if (nextEndAt) {
      await client.query(
        `UPDATE "Exam" SET "status" = $1, "endAt" = $2, "updatedAt" = now() WHERE id = $3`,
        [input.status, nextEndAt, examId],
      );
    } else {
      await client.query(
        `UPDATE "Exam" SET "status" = $1, "updatedAt" = now() WHERE id = $2`,
        [input.status, examId],
      );
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "oldValues", "newValues", "ipAddress")
       VALUES ($1, $2, 'CBT', 'UPDATE_EXAM_STATUS', 'Exam', $3, $4::jsonb, $5::jsonb, $6)`,
      [
        auth.userId,
        auth.roleCode,
        examId,
        JSON.stringify({ status: exam.status, endAt: exam.endAt }),
        JSON.stringify({
          status: input.status,
          ...(nextEndAt ? { endAt: nextEndAt.toISOString() } : {}),
        }),
        ipAddress ?? null,
      ],
    );
  });

  const { data: updated, error: fetchErr } = await supabaseAdmin
    .from("Exam")
    .select(
      "*, subject:Subject(id, code, name), semester:Semester(id, number, name)",
    )
    .eq("id", examId)
    .single();

  if (fetchErr || !updated) {
    throw fetchErr ?? new Error("Failed to fetch updated exam");
  }

  return updated;
}

// ============================================================================
// EXAM ATTEMPTS (SISWA)
// ============================================================================

export interface StudentProctoringEventContext {
  eventId: string;
  eventTitle: string;
  eventStatus: "PUBLISHED" | "ONGOING";
  startsAt: string;
  endsAt: string;
  room: {
    id: string;
    code: string;
    name: string;
    seatNumber: number | null;
    proctorNames: string[];
  } | null;
}

function unwrapSingle<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

type PlacementCandidate = {
  examId: string;
  hasRoom: boolean;
  ctx: StudentProctoringEventContext;
};

function selectPreferredProctoringContext(
  candidatesByExam: Map<string, PlacementCandidate[]>,
): Map<string, StudentProctoringEventContext> {
  const nowMs = Date.now();
  const contextByExamId = new Map<string, StudentProctoringEventContext>();
  for (const [examId, list] of candidatesByExam.entries()) {
    list.sort((a, b) => {
      if (a.hasRoom !== b.hasRoom) return a.hasRoom ? -1 : 1;
      if (a.ctx.eventStatus !== b.ctx.eventStatus) {
        return a.ctx.eventStatus === "ONGOING" ? -1 : 1;
      }
      const aOpen =
        Date.parse(a.ctx.startsAt) <= nowMs && nowMs <= Date.parse(a.ctx.endsAt);
      const bOpen =
        Date.parse(b.ctx.startsAt) <= nowMs && nowMs <= Date.parse(b.ctx.endsAt);
      if (aOpen !== bOpen) return aOpen ? -1 : 1;
      return Date.parse(a.ctx.startsAt) - Date.parse(b.ctx.startsAt);
    });
    if (list[0]) {
      contextByExamId.set(examId, list[0].ctx);
    }
  }
  return contextByExamId;
}

async function attachUnplacedExamEventContexts(
  examIds: string[],
  baseContexts: Map<string, StudentProctoringEventContext>,
): Promise<Map<string, StudentProctoringEventContext>> {
  const merged = new Map(baseContexts);
  if (examIds.length === 0) return merged;

  const { data: eventLinks, error: linkErr } = await supabaseAdmin
    .from("ExamEventExam")
    .select("examId, examEventId, event:ExamEvent(id, title, status, startsAt, endsAt)")
    .in("examId", examIds);

  if (linkErr) throw linkErr;

  const fallbackCandidates = new Map<string, PlacementCandidate[]>();
  for (const row of (eventLinks ?? []) as Array<Record<string, unknown>>) {
    const ev = unwrapSingle(
      row.event as Record<string, unknown> | Array<Record<string, unknown>> | null,
    );
    const linkedExamId = typeof row.examId === "string" ? row.examId : null;
    if (!ev || !linkedExamId || merged.has(linkedExamId)) continue;

    const status = String(ev.status ?? "");
    if (status !== "PUBLISHED" && status !== "ONGOING") continue;

    const existing = fallbackCandidates.get(linkedExamId) ?? [];
    if (existing.some((c) => c.ctx.eventId === String(ev.id))) continue;

    existing.push({
      examId: linkedExamId,
      hasRoom: false,
      ctx: {
        eventId: String(ev.id),
        eventTitle: String(ev.title ?? "Event Ujian"),
        eventStatus: status as "PUBLISHED" | "ONGOING",
        startsAt: String(ev.startsAt),
        endsAt: String(ev.endsAt),
        room: null,
      },
    });
    fallbackCandidates.set(linkedExamId, existing);
  }

  for (const [examId, ctx] of selectPreferredProctoringContext(
    fallbackCandidates,
  ).entries()) {
    merged.set(examId, ctx);
  }
  return merged;
}

async function resolveStudentProctoringContexts(
  studentId: string,
  examIds: string[],
): Promise<{
  contextByExamId: Map<string, StudentProctoringEventContext>;
  placedExamIds: string[];
}> {
  const { data: placements, error: placeErr } = await supabaseAdmin
    .from("ExamRoomStudent")
    .select(
      `
      examEventId,
      examRoomId,
      seatNumber,
      room:ExamRoom(
        id,
        code,
        name,
        examEventId,
        event:ExamEvent(
          id,
          title,
          status,
          startsAt,
          endsAt,
          eventExams:ExamEventExam(examId)
        ),
        proctors:ExamRoomProctor(
          isLeadProctor,
          teacher:TeacherStaff(fullName)
        )
      )
    `,
    )
    .eq("studentId", studentId);

  if (placeErr) throw placeErr;

  const candidatesByExam = new Map<string, PlacementCandidate[]>();
  const placedExamIdSet = new Set<string>();

  for (const row of (placements ?? []) as Array<Record<string, unknown>>) {
    const room = unwrapSingle(
      row.room as Record<string, unknown> | Array<Record<string, unknown>> | null,
    );
    const ev = unwrapSingle(
      room?.event as Record<string, unknown> | Array<Record<string, unknown>> | null,
    );
    if (!room || !ev) continue;

    const status = String(ev.status ?? "");
    if (status !== "PUBLISHED" && status !== "ONGOING") continue;

    const proctors = (Array.isArray(room.proctors) ? room.proctors : []) as Array<{
      isLeadProctor?: boolean;
      teacher?: { fullName?: string } | Array<{ fullName?: string }> | null;
    }>;
    const proctorNames = proctors
      .slice()
      .sort((a, b) => Number(Boolean(b.isLeadProctor)) - Number(Boolean(a.isLeadProctor)))
      .map((p) => unwrapSingle(p.teacher)?.fullName)
      .filter((name): name is string => Boolean(name));

    const eventExams = (Array.isArray(ev.eventExams) ? ev.eventExams : []) as Array<{
      examId?: string;
    }>;

    const ctx: StudentProctoringEventContext = {
      eventId: String(ev.id),
      eventTitle: String(ev.title ?? "Event Ujian"),
      eventStatus: status as "PUBLISHED" | "ONGOING",
      startsAt: String(ev.startsAt),
      endsAt: String(ev.endsAt),
      room: {
        id: String(room.id ?? row.examRoomId),
        code: String(room.code ?? "-"),
        name: String(room.name ?? "-"),
        seatNumber: typeof row.seatNumber === "number" ? row.seatNumber : null,
        proctorNames,
      },
    };

    for (const ee of eventExams) {
      if (!ee.examId) continue;
      placedExamIdSet.add(ee.examId);
      const list = candidatesByExam.get(ee.examId) ?? [];
      list.push({ examId: ee.examId, hasRoom: true, ctx });
      candidatesByExam.set(ee.examId, list);
    }
  }

  const placedContexts = selectPreferredProctoringContext(candidatesByExam);
  const contextByExamId =
    examIds.length > 0
      ? await attachUnplacedExamEventContexts(examIds, placedContexts)
      : placedContexts;

  return {
    contextByExamId,
    placedExamIds: Array.from(placedExamIdSet),
  };
}

async function resolveStudentProctoringRoomId(
  examId: string,
  studentId: string,
): Promise<string | null> {
  const { contextByExamId } = await resolveStudentProctoringContexts(studentId, [
    examId,
  ]);
  return contextByExamId.get(examId)?.room?.id ?? null;
}

export async function startExamAttempt(
  auth: AuthenticatedContext,
  examId: string,
) {
  if (auth.roleCode !== "SISWA" || !auth.studentId) {
    throw new AppError("FORBIDDEN", "Hanya siswa yang dapat memulai ujian");
  }

  const { data: exam, error: examErr } = await supabaseAdmin
    .from("Exam")
    .select(
      `
      *,
      subject:Subject(id, code, name),
      examQuestions:ExamQuestion(
        id,
        orderIndex,
        pointsOverride,
        question:Question(id, type, prompt, options, points, imageUrl)
      )
    `,
    )
    .eq("id", examId)
    .maybeSingle();

  if (examErr) throw examErr;

  if (!exam) {
    throw new AppError("NOT_FOUND", "Ujian tidak ditemukan");
  }

  if (exam.status !== "PUBLISHED" && exam.status !== "ONGOING") {
    throw new AppError("CONFLICT", "Ujian belum dipublikasikan atau sudah ditutup");
  }

  const { contextByExamId } = await resolveStudentProctoringContexts(
    auth.studentId,
    [examId],
  );
  const proctoringContext = contextByExamId.get(examId) ?? null;

  const now = new Date();
  const examStartAt = new Date(exam.startAt);
  const examEndAt = new Date(exam.endAt);
  const eventStartAt = proctoringContext
    ? new Date(proctoringContext.startsAt)
    : null;
  const eventEndAt = proctoringContext
    ? new Date(proctoringContext.endsAt)
    : null;

  const inExamWindow = now >= examStartAt && now <= examEndAt;
  const inEventWindow = Boolean(
    eventStartAt && eventEndAt && now >= eventStartAt && now <= eventEndAt,
  );

  if (!inExamWindow && !inEventWindow) {
    const earliestStartMs = eventStartAt
      ? Math.min(examStartAt.getTime(), eventStartAt.getTime())
      : examStartAt.getTime();
    if (now.getTime() < earliestStartMs) {
      throw new AppError("CONFLICT", "Ujian belum dimulai");
    }
    throw new AppError("CONFLICT", "Waktu ujian telah berakhir");
  }

  const effectiveEndAt =
    inEventWindow && eventEndAt
      ? new Date(Math.max(examEndAt.getTime(), eventEndAt.getTime()))
      : examEndAt;

  const classRoomIds = (exam.classRoomIds as string[] | null) ?? [];
  const hasRoomPlacement = Boolean(proctoringContext?.room?.id);

  if (classRoomIds.length === 0 && !hasRoomPlacement) {
    throw new AppError(
      "FORBIDDEN",
      "Anda tidak terdaftar di kelas peserta ujian ini",
    );
  }

  if (classRoomIds.length > 0) {
    const { data: enrollment, error: enrErr } = await supabaseAdmin
      .from("ClassEnrollment")
      .select("id")
      .eq("studentId", auth.studentId)
      .in("classRoomId", classRoomIds)
      .limit(1)
      .maybeSingle();

    if (enrErr) throw enrErr;
    if (!enrollment && !hasRoomPlacement) {
      throw new AppError(
        "FORBIDDEN",
        "Anda tidak terdaftar di kelas peserta ujian ini",
      );
    }
  }

  const { data: existingAttempt, error: attErr } = await supabaseAdmin
    .from("ExamAttempt")
    .select(
      "*, answers:ExamAnswer(questionId, selectedOptionId, essayText)",
    )
    .eq("examId", examId)
    .eq("studentId", auth.studentId)
    .maybeSingle();

  if (attErr) throw attErr;

  const resolvedExamRoomId =
    proctoringContext?.room?.id ??
    (await resolveStudentProctoringRoomId(examId, auth.studentId));

  let attempt = existingAttempt;

  if (attempt) {
    if (attempt.status !== "IN_PROGRESS") {
      throw new AppError("CONFLICT", "Anda sudah menyelesaikan ujian ini");
    }
    if (!isWithinGracePeriod(now, new Date(attempt.expiresAt), 15)) {
      throw new AppError("CONFLICT", "Waktu pengerjaan ujian Anda telah habis");
    }
    let shouldLinkResolvedRoom = Boolean(!attempt.examRoomId && resolvedExamRoomId);
    if (
      !shouldLinkResolvedRoom &&
      attempt.examRoomId &&
      resolvedExamRoomId &&
      attempt.examRoomId !== resolvedExamRoomId
    ) {
      const { data: oldRoomRow, error: oldRoomErr } = await supabaseAdmin
        .from("ExamRoom")
        .select("id, event:ExamEvent(status)")
        .eq("id", attempt.examRoomId)
        .maybeSingle();
      if (oldRoomErr) throw oldRoomErr;
      const oldEv = Array.isArray(oldRoomRow?.event)
        ? oldRoomRow.event[0]
        : oldRoomRow?.event;
      if (
        !oldRoomRow ||
        !oldEv ||
        oldEv.status === "CLOSED" ||
        oldEv.status === "CANCELLED"
      ) {
        shouldLinkResolvedRoom = true;
      }
    }

    if (shouldLinkResolvedRoom && resolvedExamRoomId) {
      const { error: linkRoomErr } = await supabaseAdmin
        .from("ExamAttempt")
        .update({ examRoomId: resolvedExamRoomId })
        .eq("id", attempt.id);
      if (linkRoomErr) throw linkRoomErr;
      attempt = { ...attempt, examRoomId: resolvedExamRoomId };
    }
  } else {
    const expiresAt = computeAttemptExpiresAt(
      now,
      exam.durationMinutes,
      effectiveEndAt,
    );
    const { data: created, error: createErr } = await supabaseAdmin
      .from("ExamAttempt")
      .insert({
        examId,
        studentId: auth.studentId,
        startedAt: now.toISOString(),
        expiresAt: expiresAt.toISOString(),
        status: "IN_PROGRESS",
        ...(resolvedExamRoomId ? { examRoomId: resolvedExamRoomId } : {}),
      })
      .select(
        "*, answers:ExamAnswer(questionId, selectedOptionId, essayText)",
      )
      .single();

    if (createErr || !created) {
      throw createErr ?? new Error("Failed to create exam attempt");
    }
    attempt = created;
  }

  const activeRoomId =
    (attempt.examRoomId as string | null | undefined) ?? resolvedExamRoomId;
  let proctoringInfo: {
    roomId: string;
    roomCode: string;
    roomName: string;
    eventId: string;
    eventTitle: string;
    eventStatus: string;
    liveKitConfigured: boolean;
  } | null = null;

  if (activeRoomId) {
    const { data: roomMeta, error: roomMetaErr } = await supabaseAdmin
      .from("ExamRoom")
      .select(
        "id, code, name, examEventId, event:ExamEvent(id, title, status, startsAt, endsAt)",
      )
      .eq("id", activeRoomId)
      .maybeSingle();
    if (roomMetaErr) throw roomMetaErr;

    if (roomMeta?.examEventId) {
      const evObj = Array.isArray(roomMeta.event)
        ? roomMeta.event[0]
        : roomMeta.event;
      if (
        evObj &&
        (evObj.status === "PUBLISHED" || evObj.status === "ONGOING")
      ) {
        proctoringInfo = {
          roomId: roomMeta.id ?? activeRoomId,
          roomCode: roomMeta.code ?? "-",
          roomName: roomMeta.name ?? "-",
          eventId: evObj.id ?? roomMeta.examEventId,
          eventTitle: evObj.title ?? "-",
          eventStatus: evObj.status,
          liveKitConfigured: getLiveKitConfig().configured,
        };
      }

      const nowIso = now.toISOString();
      const { error: stateErr } = await supabaseAdmin
        .from("ProctorParticipantState")
        .upsert(
          {
            examEventId: roomMeta.examEventId,
            examRoomId: activeRoomId,
            studentId: auth.studentId,
            attemptId: attempt.id,
            connectionStatus: "ONLINE",
            lastHeartbeatAt: nowIso,
            lastActivityAt: nowIso,
          },
          { onConflict: "examRoomId,studentId" },
        );
      if (stateErr) throw stateErr;

      if (!existingAttempt) {
        const { error: logErr } = await supabaseAdmin
          .from("ExamProctorLog")
          .insert({
            examEventId: roomMeta.examEventId,
            examRoomId: activeRoomId,
            studentId: auth.studentId,
            attemptId: attempt.id,
            actorUserId: auth.userId,
            eventType: "EXAM_STARTED",
            severity: "INFO",
            detail: "Siswa memulai sesi ujian",
            metadata: { examId },
          });
        if (logErr) throw logErr;
      }
    }
  }

  const sortedExamQuestions = (
    (exam.examQuestions ?? []) as Array<{
      orderIndex: number;
      pointsOverride: number | null;
      question: {
        id: string;
        type: QuestionType;
        prompt: string;
        options: unknown;
        points: number;
        imageUrl: string | null;
      };
    }>
  )
    .slice()
    .sort((a, b) => a.orderIndex - b.orderIndex);

  const orderedQuestions = exam.shuffleQuestions
    ? shuffleArray(sortedExamQuestions)
    : sortedExamQuestions;

  // Strip answer keys (`isCorrect` and `correctAnswer` are never exposed)
  const sanitizedQuestions = orderedQuestions.map((eq, index) => ({
    questionId: eq.question.id,
    orderIndex: index,
    type: eq.question.type,
    prompt: eq.question.prompt,
    imageUrl: eq.question.imageUrl,
    points: eq.pointsOverride ?? eq.question.points,
    options:
      eq.question.type === "ESSAY"
        ? []
        : stripQuestionAnswerKeys(eq.question.options),
  }));

  return {
    attempt: {
      id: attempt.id,
      examId: attempt.examId,
      examRoomId: attempt.examRoomId ?? null,
      status: attempt.status,
      startedAt: attempt.startedAt,
      expiresAt: attempt.expiresAt,
      tabSwitchCount: attempt.tabSwitchCount,
      fullscreenExitCount: attempt.fullscreenExitCount,
      serverNow: now.toISOString(),
    },
    exam: {
      id: exam.id,
      title: exam.title,
      subject: exam.subject,
      durationMinutes: exam.durationMinutes,
      startAt: exam.startAt,
      endAt: exam.endAt,
      shuffleQuestions: exam.shuffleQuestions,
      showResultImmediately: exam.showResultImmediately,
    },
    questions: sanitizedQuestions,
    savedAnswers: attempt.answers ?? [],
    proctoring: proctoringInfo,
  };
}

export async function saveAttemptAnswer(
  auth: AuthenticatedContext,
  attemptId: string,
  input: SaveAnswerInput,
) {
  if (auth.roleCode !== "SISWA" || !auth.studentId) {
    throw new AppError("FORBIDDEN", "Hanya siswa yang dapat menyimpan jawaban");
  }

  const rate = cbtAnswerRateLimiter.check(auth.userId);
  if (!rate.allowed) {
    throw new AppError(
      "RATE_LIMITED",
      `Terlalu banyak permintaan simpan jawaban. Coba lagi dalam ${rate.retryAfterSeconds} detik`,
      undefined,
      429,
    );
  }

  const { data: attempt, error: attErr } = await supabaseAdmin
    .from("ExamAttempt")
    .select("id, examId, studentId, examRoomId, status, expiresAt")
    .eq("id", attemptId)
    .maybeSingle();

  if (attErr) throw attErr;

  if (!attempt) {
    throw new AppError("NOT_FOUND", "Sesi ujian tidak ditemukan");
  }
  if (attempt.studentId !== auth.studentId) {
    throw new AppError("FORBIDDEN", "Anda tidak memiliki akses ke sesi ujian ini");
  }
  if (attempt.status !== "IN_PROGRESS") {
    throw new AppError("CONFLICT", "Ujian sudah dikumpulkan atau ditutup");
  }
  if (!isWithinGracePeriod(new Date(), new Date(attempt.expiresAt), 15)) {
    throw new AppError("CONFLICT", "Waktu pengerjaan ujian telah berakhir");
  }

  const hasQuestion = await isQuestionInExam(attempt.examId, input.questionId);
  if (!hasQuestion) {
    throw new AppError("VALIDATION_ERROR", "Soal tidak terdaftar pada ujian ini");
  }

  const upsertPayload: Record<string, unknown> = {
    attemptId,
    questionId: input.questionId,
  };
  if (input.selectedOptionId !== undefined) {
    upsertPayload.selectedOptionId = input.selectedOptionId;
  }
  if (input.essayText !== undefined) {
    upsertPayload.essayText = input.essayText;
  }

  const nowIso = new Date().toISOString();
  const [saveRes, proctorUpdateRes] = await Promise.all([
    supabaseAdmin
      .from("ExamAnswer")
      .upsert(upsertPayload, { onConflict: "attemptId,questionId" })
      .select("id, questionId, selectedOptionId, essayText, updatedAt")
      .single(),
    attempt.examRoomId
      ? supabaseAdmin
          .from("ProctorParticipantState")
          .update({
            connectionStatus: "ONLINE",
            lastActivityAt: nowIso,
            lastHeartbeatAt: nowIso,
          })
          .eq("examRoomId", attempt.examRoomId)
          .eq("studentId", auth.studentId)
      : Promise.resolve({ error: null }),
  ]);

  const { data: saved, error: saveErr } = saveRes;
  if (saveErr || !saved) {
    throw saveErr ?? new Error("Failed to save answer");
  }
  if (proctorUpdateRes.error) {
    throw proctorUpdateRes.error;
  }

  return saved;
}

export async function recordAttemptHeartbeat(
  auth: AuthenticatedContext,
  attemptId: string,
) {
  if (auth.roleCode !== "SISWA" || !auth.studentId) {
    throw new AppError("FORBIDDEN", "Hanya siswa yang dapat mengirim heartbeat ujian");
  }

  const rate = cbtHeartbeatRateLimiter.check(auth.userId);
  if (!rate.allowed) {
    throw new AppError(
      "RATE_LIMITED",
      `Terlalu banyak permintaan heartbeat. Coba lagi dalam ${rate.retryAfterSeconds} detik`,
      undefined,
      429,
    );
  }

  const { data: attempt, error: attErr } = await supabaseAdmin
    .from("ExamAttempt")
    .select("id, examId, studentId, examRoomId, status, expiresAt")
    .eq("id", attemptId)
    .maybeSingle();

  if (attErr) throw attErr;
  if (!attempt) {
    throw new AppError("NOT_FOUND", "Sesi ujian tidak ditemukan");
  }
  if (attempt.studentId !== auth.studentId) {
    throw new AppError("FORBIDDEN", "Anda tidak memiliki akses ke sesi ujian ini");
  }

  const now = new Date();
  if (
    attempt.status !== "IN_PROGRESS" ||
    !isWithinGracePeriod(now, new Date(attempt.expiresAt), 15)
  ) {
    return {
      active: false,
      status: attempt.status,
      serverNow: now.toISOString(),
      recorded: false,
    };
  }

  if (!attempt.examRoomId) {
    return {
      active: true,
      status: attempt.status,
      serverNow: now.toISOString(),
      recorded: false,
    };
  }

  const nowIso = now.toISOString();
  await withPgTransaction(async (client) => {
    await client.query(
      `INSERT INTO "ProctorParticipantState" (
         "examEventId", "examRoomId", "studentId", "attemptId",
         "connectionStatus", "lastHeartbeatAt"
       )
       SELECT r."examEventId", r.id, $2, $3, 'ONLINE', $4::timestamptz
       FROM "ExamRoom" r
       WHERE r.id = $1
       ON CONFLICT ("examRoomId", "studentId")
       DO UPDATE SET
         "attemptId" = EXCLUDED."attemptId",
         "connectionStatus" = 'ONLINE',
         "lastHeartbeatAt" = EXCLUDED."lastHeartbeatAt"
       WHERE "ProctorParticipantState"."lastHeartbeatAt" IS NULL
          OR "ProctorParticipantState"."lastHeartbeatAt" <= ($4::timestamptz - interval '5 seconds')
          OR "ProctorParticipantState"."connectionStatus" <> 'ONLINE'`,
      [attempt.examRoomId, auth.studentId, attempt.id, nowIso],
    );
  });

  return {
    active: true,
    status: attempt.status,
    serverNow: nowIso,
    recorded: true,
  };
}

export async function recordTelemetry(
  auth: AuthenticatedContext,
  attemptId: string,
  input: TelemetryInput,
) {
  if (auth.roleCode !== "SISWA" || !auth.studentId) {
    throw new AppError("FORBIDDEN", "Hanya siswa yang dapat mengirim telemetri");
  }

  const { data: attempt, error: attErr } = await supabaseAdmin
    .from("ExamAttempt")
    .select("id, studentId, examRoomId, status")
    .eq("id", attemptId)
    .maybeSingle();

  if (attErr) throw attErr;
  if (!attempt) {
    throw new AppError("NOT_FOUND", "Sesi ujian tidak ditemukan");
  }
  if (attempt.studentId !== auth.studentId) {
    throw new AppError("FORBIDDEN", "Anda tidak memiliki akses ke sesi ujian ini");
  }
  if (attempt.status !== "IN_PROGRESS") {
    throw new AppError("CONFLICT", "Sesi ujian sudah berakhir");
  }

  const col =
    input.event === "TAB_SWITCH" ? "tabSwitchCount" : "fullscreenExitCount";

  const updated = await withPgTransaction(async (client) => {
    const res = await client.query<{
      id: string;
      examRoomId: string | null;
      tabSwitchCount: number;
      fullscreenExitCount: number;
    }>(
      `UPDATE "ExamAttempt"
       SET "${col}" = "${col}" + 1
       WHERE id = $1
       RETURNING id, "examRoomId", "tabSwitchCount", "fullscreenExitCount"`,
      [attemptId],
    );
    const row = res.rows[0]!;

    if (row.examRoomId) {
      const nowIso = new Date().toISOString();
      const countVal =
        input.event === "TAB_SWITCH"
          ? row.tabSwitchCount
          : row.fullscreenExitCount;
      const detailMsg =
        input.event === "TAB_SWITCH"
          ? `Perpindahan tab terdeteksi (total ke-${countVal})`
          : `Keluar dari mode layar penuh terdeteksi (total ke-${countVal})`;

      await client.query(
        `INSERT INTO "ProctorParticipantState" (
           "examEventId", "examRoomId", "studentId", "attemptId",
           "connectionStatus", "lastActivityAt"
         )
         SELECT r."examEventId", r.id, $2, $3, 'ONLINE', $4::timestamptz
         FROM "ExamRoom" r
         WHERE r.id = $1
         ON CONFLICT ("examRoomId", "studentId")
         DO UPDATE SET
           "attemptId" = EXCLUDED."attemptId",
           "lastActivityAt" = EXCLUDED."lastActivityAt"`,
        [row.examRoomId, auth.studentId, attemptId, nowIso],
      );

      await client.query(
        `INSERT INTO "ExamProctorLog" (
           "examEventId", "examRoomId", "studentId", "attemptId",
           "actorUserId", "eventType", severity, detail, metadata
         )
         SELECT r."examEventId", r.id, $2, $3, $4, $5, 'WARNING', $6, $7::jsonb
         FROM "ExamRoom" r
         WHERE r.id = $1`,
        [
          row.examRoomId,
          auth.studentId,
          attemptId,
          auth.userId,
          input.event,
          detailMsg,
          JSON.stringify({ count: countVal }),
        ],
      );
    }

    return {
      id: row.id,
      tabSwitchCount: row.tabSwitchCount,
      fullscreenExitCount: row.fullscreenExitCount,
    };
  });

  return updated;
}

export async function submitAttempt(
  auth: AuthenticatedContext,
  attemptId: string,
  ipAddress?: string | null,
) {
  if (auth.roleCode !== "SISWA" || !auth.studentId) {
    throw new AppError("FORBIDDEN", "Hanya siswa yang dapat mengumpulkan ujian");
  }

  const { data: attempt, error: attErr } = await supabaseAdmin
    .from("ExamAttempt")
    .select(
      `
      *,
      exam:Exam(
        id,
        title,
        showResultImmediately,
        examQuestions:ExamQuestion(
          pointsOverride,
          question:Question(id, type, options, correctAnswer, points)
        )
      ),
      answers:ExamAnswer(questionId, selectedOptionId, essayText)
    `,
    )
    .eq("id", attemptId)
    .maybeSingle();

  if (attErr) throw attErr;

  if (!attempt) {
    throw new AppError("NOT_FOUND", "Sesi ujian tidak ditemukan");
  }
  if (attempt.studentId !== auth.studentId) {
    throw new AppError("FORBIDDEN", "Anda tidak memiliki akses ke sesi ujian ini");
  }
  if (attempt.status !== "IN_PROGRESS") {
    throw new AppError("CONFLICT", "Ujian sudah dikumpulkan sebelumnya");
  }

  const exam = attempt.exam as unknown as {
    id: string;
    title: string;
    showResultImmediately: boolean;
    examQuestions: Array<{
      pointsOverride: number | null;
      question: {
        id: string;
        type: QuestionType;
        options: unknown;
        correctAnswer: string | null;
        points: number;
      };
    }>;
  };

  const questions: ObjectiveQuestionInput[] = exam.examQuestions.map((eq) => ({
    id: eq.question.id,
    type: eq.question.type,
    options: eq.question.options,
    correctAnswer: eq.question.correctAnswer,
    points: eq.pointsOverride ?? eq.question.points,
  }));

  const answers = (attempt.answers ?? []) as ObjectiveAnswerInput[];
  const grading = gradeObjectiveQuestions(questions, answers);
  const nextStatus = grading.hasEssay ? "SUBMITTED" : "GRADED";
  const now = new Date();

  const updated = await withPgTransaction(async (client) => {
    for (const graded of grading.gradedAnswers) {
      await client.query(
        `INSERT INTO "ExamAnswer" ("attemptId", "questionId", "isCorrect", "scoreAwarded")
         VALUES ($1, $2, $3, $4)
         ON CONFLICT ("attemptId", "questionId")
         DO UPDATE SET "isCorrect" = EXCLUDED."isCorrect", "scoreAwarded" = EXCLUDED."scoreAwarded"`,
        [attemptId, graded.questionId, graded.isCorrect, graded.scoreAwarded],
      );
    }

    const res = await client.query<{
      id: string;
      examId: string;
      status: string;
      startedAt: Date;
      expiresAt: Date;
      submittedAt: Date;
      totalScore: number | string | null;
      tabSwitchCount: number;
      fullscreenExitCount: number;
    }>(
      `UPDATE "ExamAttempt"
       SET "submittedAt" = $1, "status" = $2, "totalScore" = $3
       WHERE id = $4
       RETURNING id, "examId", status, "startedAt", "expiresAt", "submittedAt", "totalScore", "tabSwitchCount", "fullscreenExitCount"`,
      [now, nextStatus, grading.objectiveScore, attemptId],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'CBT', 'SUBMIT_ATTEMPT', 'ExamAttempt', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        attemptId,
        JSON.stringify({
          status: nextStatus,
          objectiveScore: grading.objectiveScore,
          hasEssay: grading.hasEssay,
        }),
        ipAddress ?? null,
      ],
    );

    if (attempt.examRoomId) {
      await client.query(
        `INSERT INTO "ProctorParticipantState" (
           "examEventId", "examRoomId", "studentId", "attemptId",
           "connectionStatus", "lastActivityAt", "screenShareStatus", "screenShareUpdatedAt"
         )
         SELECT r."examEventId", r.id, $2, $3, 'OFFLINE', $4::timestamptz, 'STOPPED', $4::timestamptz
         FROM "ExamRoom" r
         WHERE r.id = $1
         ON CONFLICT ("examRoomId", "studentId")
         DO UPDATE SET
           "attemptId" = EXCLUDED."attemptId",
           "connectionStatus" = 'OFFLINE',
           "lastActivityAt" = EXCLUDED."lastActivityAt",
           "screenShareStatus" = 'STOPPED',
           "screenShareUpdatedAt" = EXCLUDED."screenShareUpdatedAt"`,
        [attempt.examRoomId, auth.studentId, attemptId, now],
      );

      await client.query(
        `INSERT INTO "ExamProctorLog" (
           "examEventId", "examRoomId", "studentId", "attemptId",
           "actorUserId", "eventType", severity, detail, metadata
         )
         SELECT r."examEventId", r.id, $2, $3, $4, 'EXAM_SUBMITTED', 'INFO',
                'Siswa mengumpulkan jawaban ujian', $5::jsonb
         FROM "ExamRoom" r
         WHERE r.id = $1`,
        [
          attempt.examRoomId,
          auth.studentId,
          attemptId,
          auth.userId,
          JSON.stringify({ status: nextStatus }),
        ],
      );
    }

    return res.rows[0]!;
  });

  const canShowScore =
    updated.status === "GRADED" || exam.showResultImmediately;

  return {
    ...updated,
    totalScore:
      canShowScore && updated.totalScore !== null
        ? Number(updated.totalScore)
        : null,
    hasEssay: grading.hasEssay,
    maxObjectiveScore: grading.maxObjectiveScore,
    maxTotalScore: grading.maxTotalScore,
  };
}

// ============================================================================
// TEACHER GRADING & RESULTS
// ============================================================================

export async function gradeEssayAttempt(
  auth: AuthenticatedContext,
  attemptId: string,
  input: GradeEssayInput,
  ipAddress?: string | null,
) {
  assertNotStudent(auth, "Siswa tidak dapat menilai ujian");

  const { data: attempt, error: attErr } = await supabaseAdmin
    .from("ExamAttempt")
    .select(
      `
      *,
      exam:Exam(
        id,
        examQuestions:ExamQuestion(
          pointsOverride,
          question:Question(id, type, points)
        )
      ),
      answers:ExamAnswer(id, questionId, scoreAwarded)
    `,
    )
    .eq("id", attemptId)
    .maybeSingle();

  if (attErr) throw attErr;

  if (!attempt) {
    throw new AppError("NOT_FOUND", "Sesi ujian tidak ditemukan");
  }
  if (attempt.status === "IN_PROGRESS") {
    throw new AppError(
      "CONFLICT",
      "Ujian masih berlangsung dan belum dikumpulkan oleh siswa",
    );
  }

  const exam = attempt.exam as unknown as {
    id: string;
    examQuestions: Array<{
      pointsOverride: number | null;
      question: { id: string; type: QuestionType; points: number };
    }>;
  };

  const essayQuestionMap = new Map<string, number>();
  for (const eq of exam.examQuestions) {
    if (eq.question.type === "ESSAY") {
      essayQuestionMap.set(
        eq.question.id,
        eq.pointsOverride ?? eq.question.points,
      );
    }
  }

  for (const item of input.grades) {
    const maxPoints = essayQuestionMap.get(item.questionId);
    if (maxPoints === undefined) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Soal ${item.questionId} bukan soal esai pada ujian ini`,
      );
    }
    if (item.scoreAwarded > maxPoints) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Nilai esai (${item.scoreAwarded}) melebihi bobot maksimal (${maxPoints})`,
      );
    }
  }

  const updated = await withPgTransaction(async (client) => {
    for (const item of input.grades) {
      await client.query(
        `INSERT INTO "ExamAnswer" ("attemptId", "questionId", "scoreAwarded")
         VALUES ($1, $2, $3)
         ON CONFLICT ("attemptId", "questionId")
         DO UPDATE SET "scoreAwarded" = EXCLUDED."scoreAwarded"`,
        [attemptId, item.questionId, item.scoreAwarded],
      );
    }

    const ansRes = await client.query<{ scoreAwarded: number | string | null }>(
      `SELECT "scoreAwarded" FROM "ExamAnswer" WHERE "attemptId" = $1`,
      [attemptId],
    );

    const totalScore = ansRes.rows.reduce(
      (sum, ans) => sum + (ans.scoreAwarded ? Number(ans.scoreAwarded) : 0),
      0,
    );

    const res = await client.query<{
      id: string;
      examId: string;
      studentId: string;
      status: string;
      totalScore: number | string | null;
      submittedAt: Date | null;
    }>(
      `UPDATE "ExamAttempt"
       SET "totalScore" = $1, "status" = 'GRADED'
       WHERE id = $2
       RETURNING id, "examId", "studentId", status, "totalScore", "submittedAt"`,
      [totalScore, attemptId],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "oldValues", "newValues", "ipAddress")
       VALUES ($1, $2, 'CBT', 'GRADE_ESSAY', 'ExamAttempt', $3, $4::jsonb, $5::jsonb, $6)`,
      [
        auth.userId,
        auth.roleCode,
        attemptId,
        JSON.stringify({
          status: attempt.status,
          totalScore: attempt.totalScore ? Number(attempt.totalScore) : null,
        }),
        JSON.stringify({
          status: "GRADED",
          totalScore,
          gradedCount: input.grades.length,
        }),
        ipAddress ?? null,
      ],
    );

    return res.rows[0]!;
  });

  return {
    ...updated,
    totalScore: updated.totalScore !== null ? Number(updated.totalScore) : 0,
  };
}

export async function getExamResults(
  auth: AuthenticatedContext,
  examId: string,
) {
  assertNotStudent(auth, "Siswa tidak dapat melihat rekap hasil seluruh peserta");

  const { data: exam, error: examErr } = await supabaseAdmin
    .from("Exam")
    .select(
      `
      *,
      subject:Subject(id, code, name),
      semester:Semester(id, number, name),
      examQuestions:ExamQuestion(
        orderIndex,
        pointsOverride,
        question:Question(id, type, prompt, points)
      ),
      attempts:ExamAttempt(
        id,
        status,
        startedAt,
        expiresAt,
        submittedAt,
        totalScore,
        tabSwitchCount,
        fullscreenExitCount,
        student:Student(id, nis, fullName),
        answers:ExamAnswer(id, questionId, selectedOptionId, essayText, isCorrect, scoreAwarded)
      )
    `,
    )
    .eq("id", examId)
    .maybeSingle();

  if (examErr) throw examErr;

  if (!exam) {
    throw new AppError("NOT_FOUND", "Ujian tidak ditemukan");
  }

  const examQuestions = (
    (exam.examQuestions ?? []) as Array<{
      orderIndex: number;
      pointsOverride: number | null;
      question: {
        id: string;
        type: QuestionType;
        prompt: string;
        points: number;
      };
    }>
  )
    .slice()
    .sort((a, b) => a.orderIndex - b.orderIndex);

  const attempts = (
    (exam.attempts ?? []) as Array<{
      id: string;
      student: { id: string; nis: string; fullName: string };
      status: string;
      startedAt: string;
      expiresAt: string;
      submittedAt: string | null;
      totalScore: number | string | null;
      tabSwitchCount: number;
      fullscreenExitCount: number;
      answers: Array<{
        id: string;
        questionId: string;
        selectedOptionId: string | null;
        essayText: string | null;
        isCorrect: boolean | null;
        scoreAwarded: number | string | null;
      }>;
    }>
  )
    .slice()
    .sort((a, b) =>
      String(b.submittedAt ?? "").localeCompare(String(a.submittedAt ?? "")),
    );

  const maxTotalScore = examQuestions.reduce(
    (sum, eq) => sum + (eq.pointsOverride ?? eq.question.points),
    0,
  );

  const scoredAttempts = attempts.filter(
    (a) => a.totalScore !== null && a.status !== "IN_PROGRESS",
  );
  const scores = scoredAttempts.map((a) => Number(a.totalScore));
  const averageScore =
    scores.length > 0
      ? Number((scores.reduce((s, v) => s + v, 0) / scores.length).toFixed(2))
      : 0;

  return {
    exam: {
      id: exam.id,
      title: exam.title,
      examType: (exam as { examType?: string }).examType ?? "UJIAN_BESAR",
      status: exam.status,
      subject: exam.subject,
      semester: exam.semester,
      durationMinutes: exam.durationMinutes,
      startAt: exam.startAt,
      endAt: exam.endAt,
      maxTotalScore,
    },
    questions: examQuestions.map((eq) => ({
      questionId: eq.question.id,
      orderIndex: eq.orderIndex,
      type: eq.question.type,
      prompt: eq.question.prompt,
      points: eq.pointsOverride ?? eq.question.points,
    })),
    summary: {
      totalAttempts: attempts.length,
      gradedCount: attempts.filter((a) => a.status === "GRADED").length,
      pendingEssayCount: attempts.filter((a) => a.status === "SUBMITTED")
        .length,
      averageScore,
      highestScore: scores.length > 0 ? Math.max(...scores) : 0,
      lowestScore: scores.length > 0 ? Math.min(...scores) : 0,
      flaggedAntiCheatCount: attempts.filter(
        (a) => a.tabSwitchCount > 0 || a.fullscreenExitCount > 0,
      ).length,
    },
    attempts: attempts.map((a) => ({
      id: a.id,
      student: a.student,
      status: a.status,
      startedAt: a.startedAt,
      expiresAt: a.expiresAt,
      submittedAt: a.submittedAt,
      reopenCount: (a as { reopenCount?: number }).reopenCount ?? 0,
      reopenedAt: (a as { reopenedAt?: string | null }).reopenedAt ?? null,
      totalScore: a.totalScore !== null ? Number(a.totalScore) : null,
      tabSwitchCount: a.tabSwitchCount,
      fullscreenExitCount: a.fullscreenExitCount,
      answers: a.answers.map((ans) => ({
        ...ans,
        scoreAwarded: ans.scoreAwarded !== null ? Number(ans.scoreAwarded) : null,
      })),
    })),
  };
}

export async function reopenOrResetAttempt(
  auth: AuthenticatedContext,
  attemptId: string,
  input: ReopenOrResetAttemptInput,
  ipAddress?: string | null,
) {
  if (auth.roleCode !== "ADMIN" && auth.roleCode !== "WAKIL_KEPALA_SEKOLAH") {
    throw new AppError(
      "FORBIDDEN",
      "Hanya Admin atau Wakil Kepala Sekolah yang berwenang membuka kembali atau mereset akun ujian siswa.",
    );
  }

  const { data: attemptRow, error: attErr } = await supabaseAdmin
    .from("ExamAttempt")
    .select(
      "id, examId, studentId, status, submittedAt, expiresAt, totalScore, reopenCount, exam:Exam(id, title, status, examType, endAt), student:Student(id, nis, fullName, userId)",
    )
    .eq("id", attemptId)
    .maybeSingle();

  if (attErr) throw attErr;
  if (!attemptRow) {
    throw new AppError("NOT_FOUND", "Sesi ujian siswa tidak ditemukan");
  }

  const examRel = Array.isArray(attemptRow.exam) ? attemptRow.exam[0] : attemptRow.exam;
  const stuRel = Array.isArray(attemptRow.student)
    ? attemptRow.student[0]
    : attemptRow.student;

  const newExpiresAt = new Date(Date.now() + input.extraMinutes * 60_000);

  await withPgTransaction(async (client) => {
    if (input.action === "REOPEN") {
      await client.query(
        `UPDATE "ExamAttempt"
         SET "status" = 'IN_PROGRESS',
             "submittedAt" = NULL,
             "expiresAt" = $1,
             "reopenedByUserId" = $2,
             "reopenedAt" = now(),
             "reopenCount" = COALESCE("reopenCount", 0) + 1,
             "reopenReason" = $3,
             "updatedAt" = now()
         WHERE id = $4`,
        [newExpiresAt, auth.userId, input.reason, attemptId],
      );

      if (examRel && (new Date(examRel.endAt) < newExpiresAt || examRel.status === "CLOSED")) {
        await client.query(
          `UPDATE "Exam"
           SET "status" = 'ONGOING', "endAt" = GREATEST("endAt", $1), "updatedAt" = now()
           WHERE id = $2`,
          [newExpiresAt, attemptRow.examId],
        );
      }
    } else {
      await client.query(`DELETE FROM "ExamAttempt" WHERE id = $1`, [attemptId]);
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "oldValues", "newValues", "ipAddress")
       VALUES ($1, $2, 'CBT', $3, 'ExamAttempt', $4, $5::jsonb, $6::jsonb, $7)`,
      [
        auth.userId,
        auth.roleCode,
        input.action === "REOPEN" ? "REOPEN_EXAM_ATTEMPT" : "RESET_EXAM_ATTEMPT",
        attemptId,
        JSON.stringify({
          examId: attemptRow.examId,
          studentId: attemptRow.studentId,
          previousStatus: attemptRow.status,
          totalScore: attemptRow.totalScore,
        }),
        JSON.stringify({
          action: input.action,
          extraMinutes: input.extraMinutes,
          reason: input.reason,
          newExpiresAt: input.action === "REOPEN" ? newExpiresAt.toISOString() : null,
        }),
        ipAddress ?? null,
      ],
    );
  });

  if (stuRel?.userId) {
    try {
      await supabaseAdmin.from("Notification").insert({
        userId: stuRel.userId,
        module: "CBT",
        title:
          input.action === "REOPEN"
            ? `Akses Ujian "${examRel?.title ?? "CBT"}" Dibuka Kembali`
            : `Sesi Ujian "${examRel?.title ?? "CBT"}" Direset Admin`,
        message:
          input.action === "REOPEN"
            ? `Admin membuka kembali akses ujian Anda dengan tambahan waktu ${input.extraMinutes} menit. Alasan: ${input.reason}`
            : `Admin mereset sesi ujian Anda agar dapat memulai ulang dari awal. Alasan: ${input.reason}`,
        actionUrl: `/cbt/exams/${attemptRow.examId}/take`,
      });
    } catch {
      // Non-fatal notification failure
    }
  }

  return {
    attemptId,
    examId: attemptRow.examId,
    action: input.action,
    studentName: stuRel?.fullName ?? "-",
    newExpiresAt: input.action === "REOPEN" ? newExpiresAt.toISOString() : null,
  };
}

export async function listDailyQuizReports(auth: AuthenticatedContext) {
  assertNotStudent(auth, "Siswa tidak dapat melihat laporan ulangan harian guru");

  let query = supabaseAdmin
    .from("Exam")
    .select(
      `
      id,
      title,
      examType,
      status,
      classRoomIds,
      durationMinutes,
      startAt,
      endAt,
      reportedToWakasekAt,
      createdAt,
      subject:Subject(id, code, name),
      semester:Semester(id, name),
      createdByTeacher:TeacherStaff(id, nip, fullName),
      examQuestions:ExamQuestion(id),
      attempts:ExamAttempt(id, status, totalScore)
    `,
    )
    .eq("examType", "ULANGAN_HARIAN")
    .order("createdAt", { ascending: false })
    .limit(100);

  if (auth.roleCode === "GURU" && auth.teacherId) {
    query = query.eq("createdByTeacherId", auth.teacherId);
  }

  const { data, error } = await query;
  if (error) throw error;

  const { data: allClasses } = await supabaseAdmin
    .from("ClassRoom")
    .select("id, name");
  const classNameMap = new Map<string, string>(
    (allClasses ?? []).map((c) => [c.id, c.name]),
  );

  return (data ?? []).map((ex) => {
    const attempts = (ex.attempts ?? []) as Array<{
      id: string;
      status: string;
      totalScore: number | string | null;
    }>;
    const completed = attempts.filter(
      (a) => a.totalScore !== null && a.status !== "IN_PROGRESS",
    );
    const avg =
      completed.length > 0
        ? Math.round(
            (completed.reduce((s, a) => s + Number(a.totalScore), 0) /
              completed.length) *
              100,
          ) / 100
        : null;
    const classNames = ((ex.classRoomIds as string[] | null) ?? []).map(
      (cid) => classNameMap.get(cid) ?? cid,
    );

    return {
      id: ex.id,
      title: ex.title,
      status: ex.status,
      examType: ex.examType,
      subject: ex.subject,
      semester: ex.semester,
      teacher: ex.createdByTeacher,
      classNames,
      questionCount: Array.isArray(ex.examQuestions) ? ex.examQuestions.length : 0,
      totalAttempts: attempts.length,
      completedAttempts: completed.length,
      averageScore: avg,
      startAt: ex.startAt,
      endAt: ex.endAt,
      reportedToWakasekAt: ex.reportedToWakasekAt ?? ex.createdAt,
    };
  });
}

// ============================================================================
// INTERNAL CRON: AUTO-CLOSE EXPIRED ATTEMPTS
// ============================================================================

export async function autoCloseExpiredAttempts(): Promise<{ closedCount: number }> {
  const cutoff = new Date(Date.now() - 15_000).toISOString();

  const { data: expiredAttempts, error } = await supabaseAdmin
    .from("ExamAttempt")
    .select(
      `
      *,
      exam:Exam(
        examQuestions:ExamQuestion(
          pointsOverride,
          question:Question(id, type, options, correctAnswer, points)
        )
      ),
      answers:ExamAnswer(questionId, selectedOptionId, essayText)
    `,
    )
    .eq("status", "IN_PROGRESS")
    .lt("expiresAt", cutoff);

  if (error) throw error;

  let closedCount = 0;

  for (const attempt of expiredAttempts ?? []) {
    const exam = attempt.exam as unknown as {
      examQuestions: Array<{
        pointsOverride: number | null;
        question: {
          id: string;
          type: QuestionType;
          options: unknown;
          correctAnswer: string | null;
          points: number;
        };
      }>;
    };

    const questions: ObjectiveQuestionInput[] = exam.examQuestions.map((eq) => ({
      id: eq.question.id,
      type: eq.question.type,
      options: eq.question.options,
      correctAnswer: eq.question.correctAnswer,
      points: eq.pointsOverride ?? eq.question.points,
    }));

    const answers = (attempt.answers ?? []) as ObjectiveAnswerInput[];
    const grading = gradeObjectiveQuestions(questions, answers);

    await withPgTransaction(async (client) => {
      for (const graded of grading.gradedAnswers) {
        await client.query(
          `INSERT INTO "ExamAnswer" ("attemptId", "questionId", "isCorrect", "scoreAwarded")
           VALUES ($1, $2, $3, $4)
           ON CONFLICT ("attemptId", "questionId")
           DO UPDATE SET "isCorrect" = EXCLUDED."isCorrect", "scoreAwarded" = EXCLUDED."scoreAwarded"`,
          [attempt.id, graded.questionId, graded.isCorrect, graded.scoreAwarded],
        );
      }

      await client.query(
        `UPDATE "ExamAttempt"
         SET "submittedAt" = $1, "status" = 'EXPIRED', "totalScore" = $2
         WHERE id = $3`,
        [new Date(attempt.expiresAt), grading.objectiveScore, attempt.id],
      );
    });

    closedCount += 1;
  }

  return { closedCount };
}
