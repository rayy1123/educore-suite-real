-- ============================================================================
-- 0011_school_governance_and_schedules.sql
-- Tightens TEACHERS RBAC, adds TeachingSchedule, ClassOfficer, SchoolMeetingAgenda,
-- and ensures baseline LetterTemplate + Piket lateness category.
-- ============================================================================

-- 1. Restrict TEACHERS module access strictly to ADMIN, WAKIL_KEPALA_SEKOLAH, STAF_TU.
-- GURU and PEMBINA_ESKUL must not view or manage Data Guru & Staf.
DELETE FROM "RolePermission"
WHERE "roleCode" IN ('GURU', 'PEMBINA_ESKUL')
  AND "permissionId" IN (
    SELECT "id" FROM "Permission" WHERE "module" = 'TEACHERS'
  );

-- 2. TeachingSchedule (class + time slot per TeachingAssignment)
CREATE TABLE "TeachingSchedule" (
  "id"                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "teachingAssignmentId" uuid NOT NULL REFERENCES "TeachingAssignment" ("id") ON DELETE CASCADE,
  "dayOfWeek"            smallint NOT NULL CHECK ("dayOfWeek" BETWEEN 1 AND 7),
  "startTime"            text NOT NULL CHECK ("startTime" ~ '^\d{2}:\d{2}$'),
  "endTime"              text NOT NULL CHECK ("endTime" ~ '^\d{2}:\d{2}$' AND "endTime" > "startTime"),
  "roomLabel"            text,
  "createdAt"            timestamptz NOT NULL DEFAULT now(),
  "updatedAt"            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "TeachingSchedule_assignment_day_start_key"
    UNIQUE ("teachingAssignmentId", "dayOfWeek", "startTime")
);

CREATE INDEX "TeachingSchedule_assignment_day_idx"
  ON "TeachingSchedule" ("teachingAssignmentId", "dayOfWeek");

CREATE TRIGGER "TeachingSchedule_set_updated_at"
  BEFORE UPDATE ON "TeachingSchedule"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE "TeachingSchedule" ENABLE ROW LEVEL SECURITY;

-- Backfill a deterministic weekly schedule slot for existing TeachingAssignment rows
WITH numbered AS (
  SELECT
    ta."id",
    ta."classRoomId",
    ROW_NUMBER() OVER (PARTITION BY ta."classRoomId" ORDER BY ta."createdAt", ta."id") AS rn
  FROM "TeachingAssignment" ta
),
slots AS (
  SELECT
    "id",
    (((rn - 1) % 5) + 1)::smallint AS "dayOfWeek",
    CASE ((rn - 1) / 5) % 4
      WHEN 0 THEN '07:00'
      WHEN 1 THEN '08:45'
      WHEN 2 THEN '10:30'
      ELSE '12:30'
    END AS "startTime",
    CASE ((rn - 1) / 5) % 4
      WHEN 0 THEN '08:30'
      WHEN 1 THEN '10:15'
      WHEN 2 THEN '12:00'
      ELSE '14:00'
    END AS "endTime"
  FROM numbered
)
INSERT INTO "TeachingSchedule" ("teachingAssignmentId", "dayOfWeek", "startTime", "endTime", "roomLabel")
SELECT "id", "dayOfWeek", "startTime", "endTime", 'Ruang Kelas Reguler'
FROM slots
ON CONFLICT ("teachingAssignmentId", "dayOfWeek", "startTime") DO NOTHING;

-- 3. ClassOfficer (Ketua Kelas & Pengurus Kelas managed by Homeroom Teacher / Wakil / Admin)
CREATE TABLE "ClassOfficer" (
  "id"                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "classRoomId"       uuid NOT NULL REFERENCES "ClassRoom" ("id") ON DELETE CASCADE,
  "academicYearId"    uuid NOT NULL REFERENCES "AcademicYear" ("id") ON DELETE CASCADE,
  "studentId"         uuid NOT NULL REFERENCES "Student" ("id") ON DELETE CASCADE,
  "positionCode"      text NOT NULL CHECK ("positionCode" IN (
    'KETUA_KELAS', 'WAKIL_KETUA', 'SEKRETARIS', 'BENDAHARA', 'KEAMANAN', 'KEBERSIHAN', 'LAINNYA'
  )),
  "positionTitle"     text NOT NULL,
  "appointedByUserId" uuid NOT NULL REFERENCES "User" ("id") ON DELETE RESTRICT,
  "notes"             text,
  "isActive"          boolean NOT NULL DEFAULT true,
  "createdAt"         timestamptz NOT NULL DEFAULT now(),
  "updatedAt"         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ClassOfficer_class_year_student_key"
    UNIQUE ("classRoomId", "academicYearId", "studentId")
);

CREATE UNIQUE INDEX "ClassOfficer_active_ketua_unique_idx"
  ON "ClassOfficer" ("classRoomId", "academicYearId")
  WHERE "positionCode" = 'KETUA_KELAS' AND "isActive" = true;

CREATE INDEX "ClassOfficer_class_year_idx"
  ON "ClassOfficer" ("classRoomId", "academicYearId", "isActive");

CREATE TRIGGER "ClassOfficer_set_updated_at"
  BEFORE UPDATE ON "ClassOfficer"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE "ClassOfficer" ENABLE ROW LEVEL SECURITY;

-- 4. SchoolMeetingAgenda (Jadwal Teknis Rapat / Agenda Sekolah & Guru)
CREATE TABLE "SchoolMeetingAgenda" (
  "id"              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "title"           text NOT NULL,
  "agendaType"      text NOT NULL DEFAULT 'RAPAT_TEKNIS' CHECK (
    "agendaType" IN ('RAPAT_TEKNIS', 'RAPAT_DINAS', 'BRIEFING', 'EVALUASI', 'LAINNYA')
  ),
  "description"     text,
  "meetingDate"     date NOT NULL,
  "startTime"       text NOT NULL CHECK ("startTime" ~ '^\d{2}:\d{2}$'),
  "endTime"         text NOT NULL CHECK ("endTime" ~ '^\d{2}:\d{2}$' AND "endTime" > "startTime"),
  "location"        text NOT NULL,
  "targetRoles"     "RoleCode"[] NOT NULL DEFAULT ARRAY['GURU', 'WAKIL_KEPALA_SEKOLAH', 'STAF_TU', 'ADMIN']::"RoleCode"[],
  "status"          text NOT NULL DEFAULT 'SCHEDULED' CHECK (
    "status" IN ('SCHEDULED', 'ONGOING', 'COMPLETED', 'CANCELLED')
  ),
  "createdByUserId" uuid NOT NULL REFERENCES "User" ("id") ON DELETE RESTRICT,
  "createdAt"       timestamptz NOT NULL DEFAULT now(),
  "updatedAt"       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "SchoolMeetingAgenda_date_status_idx"
  ON "SchoolMeetingAgenda" ("meetingDate", "status");

CREATE TRIGGER "SchoolMeetingAgenda_set_updated_at"
  BEFORE UPDATE ON "SchoolMeetingAgenda"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE "SchoolMeetingAgenda" ENABLE ROW LEVEL SECURITY;

-- 5. Baseline LetterTemplate & Piket lateness category (idempotent)
INSERT INTO "LetterTemplate" ("code", "name", "categoryCode", "bodyHtml", "isActive")
VALUES
  (
    'TEMPLATE_SP1',
    'Surat Peringatan 1 (SP 1)',
    'SP1',
    '<p>Dengan hormat, kami memberitahukan bahwa siswa atas nama <strong>{{studentName}}</strong> (NIS: {{nis}}, Kelas: {{className}}) telah mencapai poin pelanggaran yang memerlukan Surat Peringatan 1 (SP 1). Diharapkan perhatian dan pembinaan bersama orang tua/wali.</p>',
    true
  ),
  (
    'TEMPLATE_SP2',
    'Surat Peringatan 2 (SP 2)',
    'SP2',
    '<p>Dengan hormat, kami mengundang orang tua/wali dari siswa <strong>{{studentName}}</strong> (NIS: {{nis}}, Kelas: {{className}}) untuk menghadiri sesi pembinaan khusus terkait Surat Peringatan 2 (SP 2).</p>',
    true
  ),
  (
    'SURAT_AKTIF',
    'Surat Keterangan Siswa Aktif',
    'SK_AKTIF',
    '<p>Yang bertanda tangan di bawah ini Kepala SMK Negeri 64 Jakarta menerangkan bahwa <strong>{{studentName}}</strong> (NIS: {{nis}}, Kelas: {{className}}) adalah benar siswa aktif pada tahun ajaran berjalan.</p>',
    true
  ),
  (
    'UND_RPT_WALI',
    'Undangan Pertemuan Orang Tua / Wali Murid',
    'UND',
    '<p>Dengan hormat, kami mengundang Bapak/Ibu Orang Tua/Wali dari <strong>{{studentName}}</strong> (NIS: {{nis}}, Kelas: {{className}}) untuk menghadiri pertemuan koordinasi pembinaan akademik di SMK Negeri 64 Jakarta.</p>',
    true
  )
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "PointCategory" ("code", "name", "type", "points", "description", "isActive")
VALUES (
  'PKT-LATE',
  'Terlambat Hadir (Catatan Guru Piket)',
  'VIOLATION',
  5,
  'Pencatatan keterlambatan gerbang/jam pertama oleh Guru Piket melalui event piket aktif.',
  true
)
ON CONFLICT ("code") DO NOTHING;
