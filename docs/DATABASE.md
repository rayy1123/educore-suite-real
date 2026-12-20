# Database Design — EduCore Suite

## 1. Database Engine & Migration Strategy
- **Engine**: Supabase PostgreSQL 16, accessed exclusively from server-side Next.js Route Handlers and Services via `@supabase/supabase-js` (`supabaseAdmin` in `src/lib/db.ts` using `SUPABASE_SERVICE_ROLE_KEY`).
- **Primary Keys**: `uuid` (`DEFAULT gen_random_uuid()`, or `text` for singleton `"default"`).
- **Timestamps**: All core tables include `createdAt` (`TIMESTAMPTZ DEFAULT now()`) and `updatedAt` (`TIMESTAMPTZ DEFAULT now()`, maintained via PostgreSQL `BEFORE UPDATE` trigger).
- **Soft Deletes**: Sensitive master tables (`User`, `Student`, `TeacherStaff`, `PointCategory`) use `deletedAt` (`TIMESTAMPTZ NULL`) or `status` enums instead of hard deletes to preserve referential integrity in `Buku Induk` and `AuditLog`.
- **Access Control & Immutability**: Row-Level Security (RLS) is enabled across tables with direct client/anon access denied; all authorization is enforced server-side in `src/modules/auth/rbac.guard.ts`. `AuditLog` is append-only/immutable (enforced via PostgreSQL trigger/rule blocking `UPDATE` and `DELETE`).
- **Migrations & Seed**: Versioned PostgreSQL SQL migrations in `supabase/migrations/` (`0001_init.sql`, `0002_enhancements.sql`, `0003_duty-event-role-transition.sql`, `0004_duty-events.sql`), applied via `supabase db push` / `supabase migration up`. Seed script (`supabase/seed.ts`) is idempotent (`upsert`).

---

## 2. Canonical Enums

```sql
CREATE TYPE "RoleCode" AS ENUM ('SISWA', 'GURU', 'STAF_TU', 'WAKIL_KEPALA_SEKOLAH', 'PEMBINA_ESKUL', 'ADMIN');
CREATE TYPE "ModuleCode" AS ENUM (
  'DASHBOARD', 'STUDENTS', 'TEACHERS', 'EPOIN', 'ATTENDANCE', 'CBT', 'EJOURNAL',
  'ERAPOR', 'ESURAT', 'BUKU_INDUK', 'NOTIFICATIONS', 'USERS_ROLES', 'SETTINGS', 'REPORTS'
);
CREATE TYPE "StudentStatus" AS ENUM ('ACTIVE', 'GRADUATED', 'TRANSFERRED', 'SUSPENDED');
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE');
CREATE TYPE "PointType" AS ENUM ('ACHIEVEMENT', 'VIOLATION');
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE "AppealStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE "GuidanceTier" AS ENUM ('TELADAN', 'NORMAL', 'SP_1', 'SP_2', 'SP_3');
CREATE TYPE "SanctionStatus" AS ENUM ('OPEN', 'IN_GUIDANCE', 'RESOLVED');
CREATE TYPE "AttendanceScope" AS ENUM ('DAILY', 'SUBJECT');
CREATE TYPE "AttendanceStatus" AS ENUM ('HADIR', 'IZIN', 'SAKIT', 'ALPHA');
CREATE TYPE "QuestionType" AS ENUM ('MULTIPLE_CHOICE', 'TRUE_FALSE', 'ESSAY');
CREATE TYPE "ExamStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ONGOING', 'CLOSED', 'ARCHIVED');
CREATE TYPE "AttemptStatus" AS ENUM ('IN_PROGRESS', 'SUBMITTED', 'GRADED', 'EXPIRED');
CREATE TYPE "JournalStatus" AS ENUM ('SUBMITTED', 'VERIFIED', 'REVISION_NEEDED');
CREATE TYPE "ReportCardStatus" AS ENUM ('DRAFT', 'FINALIZED', 'PUBLISHED');
CREATE TYPE "LetterDirection" AS ENUM ('INCOMING', 'OUTGOING');
CREATE TYPE "DutyEventStatus" AS ENUM ('SCHEDULED', 'ACTIVE', 'COMPLETED', 'CANCELLED');
CREATE TYPE "ExportStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');
```

---

## 3. Schema by Domain (All 14 Modules)

### 3.1 Auth, RBAC & Audit (`USERS_ROLES`, `SETTINGS`)
- **`User`**: `id`, `username` (unique), `email` (unique, nullable), `passwordHash`, `roleCode` (`RoleCode`), `isActive` (bool), `themePreference` (json `{ mode, accent }`), `lastLoginAt`, `deletedAt`.
  - Indexes: `(roleCode, isActive)`.
- **`Permission`**: `id`, `module` (`ModuleCode`), `action` (`READ | CREATE | UPDATE | DELETE | APPROVE | EXPORT`). Unique `(module, action)`.
- **`RolePermission`**: `id`, `roleCode` (`RoleCode`), `permissionId` (FK → `Permission`). Unique `(roleCode, permissionId)`.
- **`Session`**: `id`, `userId` (FK → `User`), `tokenHash` (unique), `ipAddress`, `userAgent`, `expiresAt`, `revokedAt`.
  - Indexes: `(userId, expiresAt)`.
- **`AuditLog`** (append-only, immutable via PostgreSQL trigger): `id`, `actorUserId` (FK → `User`, nullable), `actorRole` (`RoleCode`), `module` (`ModuleCode`), `action` (string), `entityType` (string), `entityId` (string), `oldValues` (Json?), `newValues` (Json?), `ipAddress`, `createdAt`.
  - Indexes: `(module, createdAt)`, `(actorUserId)`.

### 3.2 Academic Structure & Settings (`SETTINGS`)
- **`SchoolSetting`**: `id` (singleton `"default"`), `schoolName`, `npsn`, `address`, `phone`, `email`, `principalName`, `principalNip`, `logoUrl`, `epoinResetPolicy` (`RESET_ANNUAL | CARRY_OVER`), `defaultAccent` (`indigo`).
- **`AcademicYear`**: `id`, `name` (e.g. `"2025/2026"`, unique), `startDate`, `endDate`, `isActive`.
- **`Semester`**: `id`, `academicYearId` (FK → `AcademicYear`), `number` (`1 | 2`), `name` (`"Ganjil" | "Genap"`), `isActive`. Unique `(academicYearId, number)`.
- **`Major`**: `id`, `code` (unique, e.g. `"RPL"`), `name`.
- **`ClassRoom`**: `id`, `name` (e.g. `"XI RPL 1"`), `gradeLevel` (`10 | 11 | 12`), `majorId` (FK → `Major`), `academicYearId` (FK → `AcademicYear`), `homeroomTeacherId` (FK → `TeacherStaff`, nullable). Unique `(name, academicYearId)`.
- **`Subject`**: `id`, `code` (unique), `name`, `kkm` (int, default `75`).
- **`DutyEvent`**: `id`, `title`, `area`, `startsAt`, `endsAt` (`CHECK ("endsAt" > "startsAt")`), `status` (`DutyEventStatus`, default `'SCHEDULED'`), `notes` (nullable), `createdByUserId` (FK → `User`), `createdAt`, `updatedAt`.
  - Indexes: `(status, startsAt, endsAt)`.
- **`DutyEventAssignment`**: `id`, `dutyEventId` (FK → `DutyEvent` ON DELETE CASCADE), `teacherId` (FK → `TeacherStaff` ON DELETE RESTRICT), `createdAt`. Unique `(dutyEventId, teacherId)`.
  - Indexes: `(teacherId)`.
  - Notes: Provides dynamic, time-bounded piket delegation for `GURU`; replaces the retired `GURU_PIKET` static role (migrated in `0003` & `0004`).

### 3.3 People (`STUDENTS`, `TEACHERS`)
- **`Student`**: `id`, `userId` (FK → `User`, unique), `nis` (unique), `nisn` (unique, nullable), `fullName`, `gender` (`Gender`), `birthPlace`, `birthDate`, `address`, `phone`, `photoUrl`, `entryYear` (int), `status` (`StudentStatus`), `deletedAt`.
  - Indexes: `(status)`, `(fullName)`.
- **`Guardian`**: `id`, `studentId` (FK → `Student`), `relation` (`FATHER | MOTHER | GUARDIAN`), `fullName`, `phone`, `email`, `occupation`.
- **`ClassEnrollment`**: `id`, `studentId` (FK → `Student`), `classRoomId` (FK → `ClassRoom`), `academicYearId` (FK → `AcademicYear`), `isActive`. Unique `(studentId, academicYearId)`.
- **`TeacherStaff`**: `id`, `userId` (FK → `User`, unique), `nip` (unique, nullable), `nuptk` (unique, nullable), `fullName`, `staffType` (`TEACHER | TU_STAFF | PIKET | PEMBINA`; legacy `PIKET` kept for historical metadata while active piket delegation uses `DutyEventAssignment`), `phone`, `email`, `photoUrl`, `isActive`, `deletedAt`.
- **`TeachingAssignment`**: `id`, `teacherId` (FK → `TeacherStaff`), `subjectId` (FK → `Subject`), `classRoomId` (FK → `ClassRoom`), `semesterId` (FK → `Semester`). Unique `(teacherId, subjectId, classRoomId, semesterId)`.

### 3.4 E-Poin (`EPOIN`)
- **`PointCategory`**: `id`, `code` (unique), `name`, `type` (`PointType`), `points` (int, `1..100`), `description`, `isActive`.
- **`PointRecord`**: `id`, `studentId` (FK → `Student`), `categoryId` (FK → `PointCategory`), `academicYearId` (FK → `AcademicYear`), `semesterId` (FK → `Semester`), `type` (`PointType`), `pointsSnapshot` (int), `occurredAt`, `notes`, `evidenceUrl`, `recordedByUserId` (FK → `User`), `status` (`ApprovalStatus`), `approvedByUserId` (FK → `User`, nullable), `approvedAt`.
  - Indexes: `(studentId, academicYearId, status)`, `(status, createdAt)`.
- **`SanctionCase`**: `id`, `studentId` (FK → `Student`), `academicYearId` (FK → `AcademicYear`), `tier` (`GuidanceTier`), `netScoreAtTrigger` (int), `status` (`SanctionStatus`), `handlerUserId` (FK → `User`, nullable), `guidanceNotes`, `letterId` (FK → `Letter`, nullable), `resolvedAt`.
  - Indexes: `(studentId, status)`.
- **`PointAppeal`**: `id` (uuid), `pointRecordId` (FK → `PointRecord`), `studentId` (FK → `Student`), `reason` (text), `evidenceUrl` (text, nullable), `status` (`AppealStatus`), `reviewedByUserId` (FK → `User`, nullable), `reviewNotes` (text, nullable), `reviewedAt` (`TIMESTAMPTZ`, nullable), `createdAt`, `updatedAt`.
  - Indexes: `(studentId, status)`, `(pointRecordId)`.

### 3.5 Digital Attendance (`ATTENDANCE`)
- **`AttendanceSession`**: `id`, `scope` (`AttendanceScope`), `classRoomId` (FK → `ClassRoom`), `semesterId` (FK → `Semester`), `teachingAssignmentId` (FK → `TeachingAssignment`, nullable), `date` (`Date`), `recordedByUserId` (FK → `User`).
  - Indexes: `(classRoomId, date)`.
- **`AttendanceRecord`**: `id`, `sessionId` (FK → `AttendanceSession`), `studentId` (FK → `Student`), `status` (`AttendanceStatus`), `notes`, `attachmentUrl`. Unique `(sessionId, studentId)`.
  - Indexes: `(studentId, status)`.
- **`QrAttendanceToken`**: `id` (uuid), `token` (unique string), `classRoomId` (FK → `ClassRoom`), `semesterId` (FK → `Semester`), `scope` (`AttendanceScope`), `teachingAssignmentId` (FK → `TeachingAssignment`, nullable), `createdByUserId` (FK → `User`), `expiresAt` (`TIMESTAMPTZ`), `isActive` (bool), `createdAt`.
  - Indexes: `(classRoomId, isActive, expiresAt)`.

### 3.6 Computer Based Test (`CBT`)
- **`QuestionBank`**: `id`, `subjectId` (FK → `Subject`), `teacherId` (FK → `TeacherStaff`), `title`, `gradeLevel` (int).
- **`Question`**: `id`, `bankId` (FK → `QuestionBank`), `type` (`QuestionType`), `prompt` (text), `options` (Json? `[{ id, text, isCorrect }]`), `correctAnswer` (string?), `points` (int), `imageUrl`.
- **`Exam`**: `id`, `title`, `subjectId` (FK → `Subject`), `semesterId` (FK → `Semester`), `classRoomIds` (String[]), `createdByTeacherId` (FK → `TeacherStaff`), `durationMinutes` (int), `startAt`, `endAt`, `shuffleQuestions` (bool), `showResultImmediately` (bool), `status` (`ExamStatus`).
- **`ExamQuestion`**: `id`, `examId` (FK → `Exam`), `questionId` (FK → `Question`), `orderIndex` (int), `pointsOverride` (int?). Unique `(examId, questionId)`.
- **`ExamAttempt`**: `id`, `examId` (FK → `Exam`), `studentId` (FK → `Student`), `examRoomId` (FK → `ExamRoom`, nullable — ditambahkan di `0007_exam_proctoring.sql`), `startedAt`, `expiresAt`, `submittedAt`, `status` (`AttemptStatus`), `totalScore` (Decimal?), `tabSwitchCount` (int, default `0`), `fullscreenExitCount` (int, default `0`). Unique `(examId, studentId)`.
- **`ExamAnswer`**: `id`, `attemptId` (FK → `ExamAttempt`), `questionId` (FK → `Question`), `selectedOptionId` (string?), `essayText` (text?), `isCorrect` (bool?), `scoreAwarded` (Decimal?). Unique `(attemptId, questionId)`.
- **`ExamEvent` / `ExamEventExam` (`0007_exam_proctoring.sql`)**: Event ujian proctoring (`DRAFT | PUBLISHED | ONGOING | CLOSED | CANCELLED`) dan relasi ke ujian CBT (`Exam`).
- **`ExamRoom` / `ExamRoomStudent` / `ExamRoomProctor` (`0007`–`0008`)**: Ruang ujian berkapasitas terkontrol (`0008_exam_proctoring_capacity_guard.sql` trigger lock kapasitas saat `INSERT`/`UPDATE`), penempatan unik 1 siswa per event via composite FK `(examEventId, studentId)`, dan penugasan guru pengawas `ExamRoomProctor`.
- **`ProctorParticipantState` / `ExamProctorLog` (`0007`, `0009`, `0010`)**: Status monitoring per peserta (`connectionStatus` `OFFLINE | ONLINE | DISCONNECTED`, `lastHeartbeatAt`, `lastActivityAt`, `flaggedForReview`, `flaggedByTeacherId`, `flaggedAt`, serta kolom Phase 3 `screenShareStatus` `ProctorScreenShareStatus`, `screenShareConsentAt`, `screenShareUpdatedAt`) dan jejak kejadian pengawasan (`ExamProctorLog`).

### 3.7 E-Journal (`EJOURNAL`)
- **`TeachingJournal`**: `id`, `teachingAssignmentId` (FK → `TeachingAssignment`), `date` (`Date`), `topic`, `learningMethod`, `notes`, `absentCount` (int), `attachmentUrl`, `status` (`JournalStatus`), `verifiedByUserId` (FK → `User`, nullable), `verifiedAt`, `verifierNotes`.
  - Indexes: `(teachingAssignmentId, date)`.

### 3.8 E-Rapor (`ERAPOR`)
- **`GradeComponent`**: `id`, `subjectId` (FK → `Subject`), `semesterId` (FK → `Semester`), `name` (e.g. `"TUGAS"`, `"PTS"`, `"PAS"`), `weightPercent` (int, sum = 100).
- **`StudentGrade`**: `id`, `studentId` (FK → `Student`), `subjectId` (FK → `Subject`), `semesterId` (FK → `Semester`), `componentId` (FK → `GradeComponent`), `score` (Decimal `0..100`), `sourceExamId` (FK → `Exam`, nullable). Unique `(studentId, componentId)`.
- **`ReportCard`**: `id`, `studentId` (FK → `Student`), `semesterId` (FK → `Semester`), `classRoomId` (FK → `ClassRoom`), `averageScore` (Decimal), `attendanceSummary` (Json), `epoinSummary` (Json), `homeroomNotes` (text?), `status` (`ReportCardStatus`), `publishedAt`, `pdfUrl`. Unique `(studentId, semesterId)`.

### 3.9 E-Surat (`ESURAT`)
- **`LetterTemplate`**: `id`, `code` (unique), `name`, `categoryCode` (string), `bodyHtml` (text with `{{placeholders}}`), `isActive`.
- **`Letter`**: `id`, `referenceNumber` (unique), `direction` (`LetterDirection`), `categoryCode`, `subject`, `recipientOrSender`, `letterDate`, `contentHtml` (text?), `fileUrl`, `templateId` (FK → `LetterTemplate`, nullable), `relatedStudentId` (FK → `Student`, nullable), `createdByUserId` (FK → `User`).

### 3.10 Buku Induk (`BUKU_INDUK`)
- **`StudentArchiveRecord`**: `id`, `studentId` (FK → `Student`, unique), `nis`, `nisn`, `fullName`, `bioSnapshot` (Json), `academicHistory` (Json), `epoinFinalSummary` (Json), `graduationYear` (int?), `certificateNumber` (string?), `archivedAt`.

### 3.11 Notifications & Reports (`NOTIFICATIONS`, `REPORTS`)
- **`Announcement`**: `id`, `title`, `body`, `targetRoles` (`RoleCode[]`), `isPinned` (bool), `publishedAt`, `expiresAt`, `createdByUserId` (FK → `User`).
- **`Notification`**: `id`, `userId` (FK → `User`), `module` (`ModuleCode`), `title`, `message`, `actionUrl`, `isRead` (bool, default `false`), `createdAt`.
  - Indexes: `(userId, isRead, createdAt)`.
- **`ExportJob`**: `id`, `requestedByUserId` (FK → `User`), `module` (`ModuleCode`), `format` (`CSV | XLSX | PDF`), `filters` (Json), `status` (`ExportStatus`), `fileUrl`, `errorMessage`, `completedAt`.
