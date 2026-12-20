-- Expand ModuleCode enum separately so PostgreSQL commits the new value
-- before 0006 references 'EDUCORE_AI' in Permission/RolePermission inserts.
ALTER TYPE "ModuleCode" ADD VALUE IF NOT EXISTS 'EDUCORE_AI';
