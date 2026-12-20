# API Contract — EduCore Suite (`/api/v1`)

## 1. Conventions & Standard Envelopes

- **Base Path**: `/api/v1`
- **Authentication**: `HttpOnly` session cookie (`educore_session`) validated on every protected route.
- **Success Envelope**:
```json
{
  "success": true,
  "data": { ... },
  "meta": { "page": 1, "limit": 20, "total": 142, "totalPages": 8 }
}
```
- **Error Envelope**:
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid input payload",
    "details": [{ "field": "nis", "message": "NIS must be unique" }]
  }
}
```
- **Standard Error Codes**: `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `VALIDATION_ERROR` (400), `CONFLICT` (409), `RATE_LIMITED` (429), `INTERNAL_ERROR` (500).
- **Pagination & Filtering Query Params**: `?page=1&limit=20&search=...&sortBy=createdAt&sortOrder=desc`.

---

## 2. Endpoints by Module

### 2.1 Auth & Session (`AUTH`)
| Method | Path | Auth / Role | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/login` | Public (Rate-limited) | Body: `{ roleCode, identifier, password }`. Sets `educore_session` cookie. |
| `POST` | `/auth/logout` | Authenticated | Revokes current `Session` and clears cookie. |
| `GET` | `/auth/me` | Authenticated | Returns current user, role, permissions, active `Semester`, and theme preference. |
| `PATCH` | `/auth/me/preferences` | Authenticated | Update `{ themePreference: { mode, accent } }` or change password. |

### 2.2 Dashboard (`DASHBOARD`)
| Method | Path | Permission (`Module:Action`) | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/dashboard/summary` | `DASHBOARD:READ` | Role-scoped KPIs, E-Poin gauge (`SISWA`), semester attendance, recent feed. |

### 2.3 Student Management (`STUDENTS`)
| Method | Path | Permission | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/students` | `STUDENTS:READ` | Paginated list; filter by `classRoomId`, `majorId`, `status`, `search`. |
| `POST` | `/students` | `STUDENTS:CREATE` | Create student + optional `Guardian` + optional `User` (`SISWA`) account. |
| `GET` | `/students/:id` | `STUDENTS:READ` | Full student profile, guardians, current enrollment. (`SISWA` only self). |
| `PATCH` | `/students/:id` | `STUDENTS:UPDATE` | Update student bio, status, or guardians. |
| `DELETE` | `/students/:id` | `STUDENTS:DELETE` | Soft-delete student (`deletedAt`). |
| `POST` | `/students/import` | `STUDENTS:CREATE` | Multipart CSV/XLSX bulk import (`?dryRun=true|false`). |

### 2.4 Teacher & Staff Management (`TEACHERS`)
| Method | Path | Permission | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/teachers` | `TEACHERS:READ` | Paginated staff list; filter by `staffType`, `isActive`. |
| `POST` | `/teachers` | `TEACHERS:CREATE` | Create `TeacherStaff` + `User` account. |
| `PATCH` | `/teachers/:id` | `TEACHERS:UPDATE` | Update teacher profile or active status. |
| `POST` | `/teachers/:id/assignments` | `TEACHERS:UPDATE` | Assign `TeachingAssignment` (`subjectId`, `classRoomId`, `semesterId`). |

### 2.5 E-Poin (`EPOIN`)
| Method | Path | Permission | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/epoin/categories` | `EPOIN:READ` | List `PointCategory` (`?type=ACHIEVEMENT|VIOLATION`). |
| `POST` | `/epoin/categories` | `EPOIN:CREATE` (`ADMIN` / `WAKIL_KEPALA_SEKOLAH`) | Create/update point category. |
| `GET` | `/epoin/records` | `EPOIN:READ` | List `PointRecord` (scoped to self for `SISWA`; filter by `status`, `type`, `semesterId`). |
| `POST` | `/epoin/records` | `EPOIN:CREATE` | Record achievement/violation. Auto-sets `PENDING` (`GURU`/`PEMBINA_ESKUL`) or `APPROVED` (`WAKIL_KEPALA_SEKOLAH`/`ADMIN`); triggers SP check. |
| `PATCH` | `/epoin/records/:id/approve` | `EPOIN:APPROVE` (`WAKIL_KEPALA_SEKOLAH` / `ADMIN` / active duty `GURU`) | Body: `{ status: "APPROVED" \| "REJECTED" }`. Recomputes net score & `SanctionCase`. |
| `GET` | `/epoin/students/:studentId/summary` | `EPOIN:READ` | Returns `netScore`, `achievementTotal`, `violationTotal`, `guidanceTier`, active `SanctionCase`. |
| `GET` | `/epoin/students/:studentId/pdf` | `EPOIN:READ` | Stream *Rapor Poin Ringkas* PDF summary for a student (scoped to self for `SISWA`). |
| `GET` | `/epoin/sanctions` | `EPOIN:READ` | List `SanctionCase` records (`SP_1`, `SP_2`, `SP_3`). |
| `PATCH` | `/epoin/sanctions/:id` | `EPOIN:APPROVE` | Update guidance notes, `status`, or link `letterId`. |
| `GET` | `/epoin/leaderboard` | `EPOIN:READ` | Top students by approved achievement points. |
| `GET` | `/epoin/appeals` | `EPOIN:READ` | List `PointAppeal` records (scoped to self for `SISWA`; filter by `status`). |
| `POST` | `/epoin/appeals` | `EPOIN:READ` (`SISWA`) | Body: `{ pointRecordId, reason, evidenceUrl? }`. `SISWA` appeals own `VIOLATION` record. |
| `PATCH` | `/epoin/appeals/:id/review` | `EPOIN:APPROVE` (`WAKIL_KEPALA_SEKOLAH` / `ADMIN` / active duty `GURU`) | Body: `{ status: "APPROVED" \| "REJECTED", reviewNotes? }`. Approving sets `PointRecord.status = REJECTED` & recomputes `netScore`/`SanctionCase`, or rejects appeal. |

### 2.6 Digital Attendance (`ATTENDANCE`)
| Method | Path | Permission | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/attendance/sessions` | `ATTENDANCE:READ` | List attendance sessions by `date`, `classRoomId`, `scope`. |
| `POST` | `/attendance/sessions` | `ATTENDANCE:CREATE` | Atomic bulk submit `{ scope, classRoomId, date, records: [{ studentId, status, notes }] }`. |
| `GET` | `/attendance/students/:studentId/summary` | `ATTENDANCE:READ` | Semester 1/2 breakdown (`HADIR`, `IZIN`, `SAKIT`, `ALPHA` + percentage). |
| `POST` | `/attendance/qr` | `ATTENDANCE:CREATE` | Generate QR token for a class `{ classRoomId, scope, teachingAssignmentId?, expiresInMinutes? }`; returns `{ token, expiresAt, qrPayload }`. |
| `POST` | `/attendance/qr/scan` | `ATTENDANCE:READ` (`SISWA`) | Body: `{ token }`. Validates expiry & active `ClassEnrollment`; marks `HADIR` in `AttendanceSession`/`AttendanceRecord`. |

### 2.7 Computer Based Test (`CBT`)
| Method | Path | Permission | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/cbt/banks` | `CBT:READ` | List `QuestionBank` & `Question` items. |
| `POST` | `/cbt/banks` | `CBT:CREATE` | Create question bank; `POST /cbt/banks/:id/questions` adds questions. |
| `GET` | `/cbt/exams` | `CBT:READ` | List `Exam` (students see `PUBLISHED`/`ONGOING` for their class). |
| `POST` | `/cbt/exams` | `CBT:CREATE` | Create/schedule `Exam` and attach questions. |
| `POST` | `/cbt/exams/:id/start` | `CBT:READ` (`SISWA`) | Start or resume `ExamAttempt`; returns questions without `isCorrect` flags. |
| `PUT` | `/cbt/attempts/:attemptId/answer` | `CBT:READ` (`SISWA`) | Auto-save single answer `{ questionId, selectedOptionId, essayText }`. |
| `POST` | `/cbt/attempts/:attemptId/telemetry` | `CBT:READ` (`SISWA`) | Log `{ event: "TAB_SWITCH" | "FULLSCREEN_EXIT" }`. |
| `POST` | `/cbt/attempts/:attemptId/heartbeat` | `CBT:READ` (`SISWA`) | Idempotent exam-session heartbeat updating `ProctorParticipantState` (`ONLINE`). |
| `POST` | `/cbt/attempts/:attemptId/submit` | `CBT:READ` (`SISWA`) | Finalize attempt & run objective auto-grader (clears active sharing/online state). |
| `PATCH` | `/cbt/attempts/:attemptId/grade` | `CBT:UPDATE` (`GURU`) | Manual grading for `ESSAY` answers. |
| `GET`/`POST` | `/cbt/proctoring/events` | `CBT:READ` / `CBT:CREATE` | List or create proctoring `ExamEvent` (`WAKIL_KEPALA_SEKOLAH`, `ADMIN`). |
| `GET`/`PATCH`/`DELETE` | `/cbt/proctoring/events/:eventId` | `CBT:READ` / `CBT:UPDATE` | Manage `ExamEvent`, linked `Exam` items, and lifecycle transitions. |
| `POST` | `/cbt/proctoring/events/:eventId/rooms` | `CBT:CREATE` / `CBT:UPDATE` | Create `ExamRoom` in an event (`WAKIL_KEPALA_SEKOLAH`, `ADMIN`). |
| `POST` | `/cbt/proctoring/events/:eventId/auto-allocate` | `CBT:UPDATE` | Transactionally distribute eligible students & assign conflict-free proctors. |
| `GET` | `/cbt/proctoring/events/:eventId/schedule/pdf` | `CBT:READ` | Stream PDF schedule of rooms, participants, and assigned proctors. |
| `GET` | `/cbt/proctoring/my-rooms` | `CBT:READ` (`GURU`) | List rooms assigned to the signed-in teacher. |
| `GET` | `/cbt/proctoring/monitoring/summary` | `CBT:READ` | Cross-room summary scoped to assigned rooms (`GURU`) or managed events (`WAKIL`/`ADMIN`). |
| `GET` | `/cbt/proctoring/rooms/:roomId/monitoring` | `CBT:READ` | 6×6 paginated room snapshot (`?page=1&limit=36&status=...&search=...`). |
| `GET` | `/cbt/proctoring/rooms/:roomId/participants/:studentId` | `CBT:READ` | Detailed telemetry, notes, and activity logs for a placed student. |
| `POST` | `/cbt/proctoring/rooms/:roomId/participants/:studentId/notes` | `CBT:READ` | Append teacher proctor note (`ExamRoomProctor` / manager + `AuditLog`). |
| `POST` | `/cbt/proctoring/rooms/:roomId/participants/:studentId/flag` | `CBT:READ` | Manually flag/unflag a participant for school verification (`ExamProctorLog` + `AuditLog`). |
| `POST` | `/cbt/proctoring/rooms/:roomId/media-token` | `CBT:READ` | Issue short-lived LiveKit token (`STUDENT` publish `screen_share` only; assigned `PROCTOR` subscribe only). |
| `POST` | `/cbt/proctoring/rooms/:roomId/media-events` | `CBT:READ` | Record transparent consent/stream lifecycle events (`SCREEN_SHARE_*`, `STREAM_*`, `PROCTOR_OPENED_STREAM`). |

### 2.8 E-Journal (`EJOURNAL`)
| Method | Path | Permission | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/ejournal` | `EJOURNAL:READ` | List `TeachingJournal` entries (`teacherId`, `status`, `dateRange`). |
| `POST` | `/ejournal` | `EJOURNAL:CREATE` | Submit daily teaching journal. |
| `PATCH` | `/ejournal/:id/verify` | `EJOURNAL:APPROVE` (`WAKIL_KEPALA_SEKOLAH` / `ADMIN` / active duty `GURU`) | Verify or request revision (`VERIFIED` \| `REVISION_NEEDED`). |

### 2.9 E-Rapor (`ERAPOR`)
| Method | Path | Permission | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/erapor/components` | `ERAPOR:READ` | Get `GradeComponent` weights per `subjectId` & `semesterId`. |
| `PUT` | `/erapor/components` | `ERAPOR:UPDATE` | Save weights (validated to sum to `100%`). |
| `POST` | `/erapor/grades/bulk` | `ERAPOR:UPDATE` | Upsert `StudentGrade` scores or sync from CBT `Exam`. |
| `POST` | `/erapor/generate` | `ERAPOR:CREATE` | Compute `ReportCard` snapshots for a `classRoomId` & `semesterId`. |
| `PATCH` | `/erapor/cards/:id/publish` | `ERAPOR:APPROVE` | Transition `ReportCard` to `PUBLISHED`. |
| `GET` | `/erapor/cards/:id/pdf` | `ERAPOR:READ` | Stream generated PDF report card. |

### 2.10 E-Surat (`ESURAT`)
| Method | Path | Permission | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/esurat/templates` | `ESURAT:READ` | List `LetterTemplate`. |
| `GET` | `/esurat/letters` | `ESURAT:READ` | List `Letter` (`direction`, `categoryCode`). |
| `POST` | `/esurat/letters` | `ESURAT:CREATE` | Create incoming/outgoing letter with auto-numbering; optional `sanctionCaseId`. |
| `GET` | `/esurat/letters/:id/pdf` | `ESURAT:READ` | Render & download letter PDF. |

### 2.11 Buku Induk (`BUKU_INDUK`)
| Method | Path | Permission | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/buku-induk` | `BUKU_INDUK:READ` | Search longitudinal `StudentArchiveRecord` by `nis`, `entryYear`, `graduationYear`. |
| `POST` | `/buku-induk/:studentId/snapshot` | `BUKU_INDUK:CREATE` | Generate/refresh longitudinal archive snapshot. |

### 2.12 Notifications (`NOTIFICATIONS`)
| Method | Path | Permission | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/notifications` | `NOTIFICATIONS:READ` | List user's notifications + unread count. |
| `PATCH` | `/notifications/:id/read` | `NOTIFICATIONS:READ` | Mark single or all (`?all=true`) as read. |
| `GET` | `/announcements` | `NOTIFICATIONS:READ` | Role-filtered announcements. |
| `POST` | `/announcements` | `NOTIFICATIONS:CREATE` | Publish announcement to target roles. |

### 2.13 Users, Roles & Settings (`USERS_ROLES`, `SETTINGS`)
| Method | Path | Permission | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` / `POST` / `PATCH` | `/users` | `USERS_ROLES:*` | Manage user accounts, role assignment, password reset. |
| `GET` / `PUT` | `/roles/permissions` | `USERS_ROLES:UPDATE` | Read/update `RolePermission` matrix. |
| `GET` / `PATCH` | `/settings/school` | `SETTINGS:*` | Read/update `SchoolSetting`. |
| `GET` / `POST` | `/settings/academic-years` | `SETTINGS:*` | Manage `AcademicYear` & active `Semester`. |
| `GET` / `POST` | `/settings/duty-events` | `GURU` (own) / `WAKIL_KEPALA_SEKOLAH` / `ADMIN` | List `DutyEvent` schedules (`?status=&from=&to=&teacherId=`) or create `DutyEvent` + `DutyEventAssignment` (`WAKIL_KEPALA_SEKOLAH`/`ADMIN` only on `POST`). |
| `PATCH` | `/settings/duty-events/:id` | `WAKIL_KEPALA_SEKOLAH` / `ADMIN` | Update `DutyEvent` metadata, status (`SCHEDULED` \| `ACTIVE` \| `COMPLETED` \| `CANCELLED`), time window, or `teacherIds` assignments. |
| `GET` / `POST` | `/classes` | `SETTINGS:READ` / `SETTINGS:CREATE` | List or create `ClassRoom` (`name`, `gradeLevel`, `majorId`, `academicYearId`, `homeroomTeacherId`). |
| `PATCH` / `DELETE` | `/classes/:id` | `SETTINGS:UPDATE` / `SETTINGS:DELETE` | Update or delete `ClassRoom`. |
| `PUT` | `/classes/:id/enrollments` | `SETTINGS:UPDATE` / `STUDENTS:UPDATE` | Manage `homeroomTeacherId` (Wali Kelas) & active `ClassEnrollment` student list. |
| `GET` | `/settings/audit-logs` | `SETTINGS:READ` | Paginated `AuditLog` viewer. |

### 2.14 Reports & Export (`REPORTS`)
| Method | Path | Permission | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/reports/export` | `REPORTS:EXPORT` | Create `ExportJob` `{ module, format, filters }`. |
| `GET` | `/reports/jobs/:id` | `REPORTS:READ` | Poll job status & retrieve download URL. |
