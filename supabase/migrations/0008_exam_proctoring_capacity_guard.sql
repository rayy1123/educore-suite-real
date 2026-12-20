-- ============================================================================
-- MIGRATION 0008: EXAM ROOM CAPACITY DATABASE ENFORCEMENT
-- Guarantees at the PostgreSQL layer that COUNT("ExamRoomStudent") never
-- exceeds "ExamRoom"."capacity" across INSERT, UPDATE (including moves), and
-- capacity reductions on "ExamRoom", while remaining deadlock-free.
-- ============================================================================

-- 1. Statement-level trigger function for ExamRoomStudent INSERT / UPDATE
--    Locks affected target ExamRoom rows in deterministic ascending UUID order
--    (matching the global ExamEvent -> ExamRoom(id ASC) -> ExamRoomStudent lock
--    hierarchy) before verifying aggregate counts against room capacity.
CREATE OR REPLACE FUNCTION enforce_exam_room_student_capacity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_over record;
BEGIN
  -- Serialize writes per affected target ExamRoom in ascending UUID order
  PERFORM 1
  FROM "ExamRoom" r
  WHERE r.id IN (SELECT DISTINCT "examRoomId" FROM new_rows)
  ORDER BY r.id ASC
  FOR UPDATE;

  SELECT r.id, r.code, r.name, r.capacity, COUNT(rs.id)::int AS current_count
  INTO v_over
  FROM "ExamRoom" r
  JOIN "ExamRoomStudent" rs ON rs."examRoomId" = r.id
  WHERE r.id IN (SELECT DISTINCT "examRoomId" FROM new_rows)
  GROUP BY r.id, r.code, r.name, r.capacity
  HAVING COUNT(rs.id) > r.capacity
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION
      'Kapasitas ruang ujian "%" (%) terlampaui: % peserta melebihi batas % kursi',
      v_over.code, v_over.name, v_over.current_count, v_over.capacity
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'ExamRoomStudent_capacity_guard';
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS "ExamRoomStudent_capacity_insert_trg" ON "ExamRoomStudent";
CREATE TRIGGER "ExamRoomStudent_capacity_insert_trg"
  AFTER INSERT ON "ExamRoomStudent"
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION enforce_exam_room_student_capacity();

DROP TRIGGER IF EXISTS "ExamRoomStudent_capacity_update_trg" ON "ExamRoomStudent";
CREATE TRIGGER "ExamRoomStudent_capacity_update_trg"
  AFTER UPDATE ON "ExamRoomStudent"
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION enforce_exam_room_student_capacity();

-- 2. Row-level trigger function for ExamRoom capacity reduction
--    PostgreSQL already holds an exclusive row lock on the updated ExamRoom row.
CREATE OR REPLACE FUNCTION enforce_exam_room_capacity_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_current_count integer;
BEGIN
  SELECT COUNT(*)::int
  INTO v_current_count
  FROM "ExamRoomStudent"
  WHERE "examRoomId" = NEW.id;

  IF v_current_count > NEW.capacity THEN
    RAISE EXCEPTION
      'Kapasitas ruang ujian "%" (%) tidak dapat dikurangi menjadi % karena sudah terisi % peserta',
      NEW.code, NEW.name, NEW.capacity, v_current_count
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'ExamRoom_capacity_floor_guard';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "ExamRoom_capacity_update_trg" ON "ExamRoom";
CREATE TRIGGER "ExamRoom_capacity_update_trg"
  AFTER UPDATE OF "capacity" ON "ExamRoom"
  FOR EACH ROW
  WHEN (NEW."capacity" < OLD."capacity")
  EXECUTE FUNCTION enforce_exam_room_capacity_update();
