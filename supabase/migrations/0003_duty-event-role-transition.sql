-- Expand only: preserve legacy enum values and immutable audit history.
-- This migration is committed separately before 0004 uses the new enum value.
ALTER TYPE "RoleCode" ADD VALUE IF NOT EXISTS 'WAKIL_KEPALA_SEKOLAH';
