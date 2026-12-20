# Duty Events

Guru Piket is an event assignment, not a permanent account role.

- A teacher keeps the `GURU` role when signing in.
- `WAKIL_KEPALA_SEKOLAH` or `ADMIN` creates a duty event and assigns one or
  more teachers.
- Piket actions are available only while the assignment is active and the
  current time is between `startsAt` and `endsAt`.
- Server-side guards enforce the assignment; hiding a menu is not a security
  control.
- Every schedule, assignment, cancellation, and access decision is auditable.

The active event dashboard should show the teacher: event name, area, time
remaining, assigned actions, and a short guidance panel before recording data.
