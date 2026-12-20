-- ============================================================================
-- Migration 0018: Student Task Submission Review & Unsubmit Statuses
-- Supports:
-- - DRAFT: Student cancelled/withdrew submission to check & edit before re-sending
-- - REJECTED: Teacher rejected submission with feedback so student can revise
-- - SUBMITTED / LATE / GRADED: Existing submission lifecycle states
-- ============================================================================

ALTER TABLE "StudentTaskSubmission"
  DROP CONSTRAINT IF EXISTS "StudentTaskSubmission_status_check";

ALTER TABLE "StudentTaskSubmission"
  ADD CONSTRAINT "StudentTaskSubmission_status_check"
  CHECK ("status" IN ('DRAFT', 'SUBMITTED', 'LATE', 'REJECTED', 'GRADED'));
