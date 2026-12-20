import { supabaseAdmin } from "@/lib/db";
import type { ModuleCode, PointType, RoleCode } from "@/lib/enums";

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

/**
 * Lightweight in-process TTL cache with single-flight coalescing so
 * concurrent requests during cold starts share one database query.
 * Automatically bypassed when running inside Vitest unit/integration suites.
 */
export function createTtlCache<T>(ttlMs: number, loader: () => Promise<T>) {
  let entry: CacheEntry<T> | null = null;
  let inflight: Promise<T> | null = null;

  return {
    async get(): Promise<T> {
      if (process.env.VITEST === "true") {
        return loader();
      }
      const now = Date.now();
      if (entry && entry.expiresAt > now) {
        return entry.value;
      }
      if (inflight) {
        return inflight;
      }
      inflight = loader()
        .then((value) => {
          entry = { value, expiresAt: Date.now() + ttlMs };
          return value;
        })
        .finally(() => {
          inflight = null;
        });
      return inflight;
    },
    invalidate(): void {
      entry = null;
    },
  };
}

export interface CachedAcademicContext {
  activeSemester: {
    id: string;
    number: number;
    name: string;
    academicYearId: string;
    academicYearName: string;
  } | null;
  activeYearId: string | null;
}

const activeAcademicCache = createTtlCache<CachedAcademicContext>(
  60_000,
  async () => {
    const { data: semData, error: semErr } = await supabaseAdmin
      .from("Semester")
      .select("id, number, name, academicYearId, academicYear:AcademicYear(id, name)")
      .eq("isActive", true)
      .limit(1)
      .maybeSingle();

    if (semErr) throw semErr;

    if (semData) {
      const ayRel = Array.isArray(semData.academicYear)
        ? (semData.academicYear[0] ?? null)
        : (semData.academicYear ?? null);
      const ayTyped = ayRel as { id?: string; name?: string } | null;
      return {
        activeSemester: {
          id: String(semData.id),
          number: Number(semData.number),
          name: String(semData.name),
          academicYearId: String(semData.academicYearId),
          academicYearName: String(ayTyped?.name ?? "-"),
        },
        activeYearId: String(ayTyped?.id ?? semData.academicYearId),
      };
    }

    const { data: yearData, error: yearErr } = await supabaseAdmin
      .from("AcademicYear")
      .select("id")
      .eq("isActive", true)
      .limit(1)
      .maybeSingle();

    if (yearErr) throw yearErr;

    return {
      activeSemester: null,
      activeYearId: yearData?.id ? String(yearData.id) : null,
    };
  },
);

export function getActiveAcademicContextCached(): Promise<CachedAcademicContext> {
  return activeAcademicCache.get();
}

export function invalidateActiveAcademicContextCache(): void {
  activeAcademicCache.invalidate();
}

export interface CachedAnnouncementRow {
  id: string;
  title: string;
  body: string;
  isPinned: boolean;
  publishedAt: string;
  targetRoles: RoleCode[] | null;
  expiresAt: string | null;
}

const activeAnnouncementsCache = createTtlCache<CachedAnnouncementRow[]>(
  20_000,
  async () => {
    const nowIso = new Date().toISOString();
    const { data, error } = await supabaseAdmin
      .from("Announcement")
      .select("id, title, body, isPinned, publishedAt, targetRoles, expiresAt")
      .or(`expiresAt.is.null,expiresAt.gt.${nowIso}`)
      .order("isPinned", { ascending: false })
      .order("publishedAt", { ascending: false })
      .limit(20);

    if (error) throw error;
    return (data ?? []) as unknown as CachedAnnouncementRow[];
  },
);

export async function getActiveAnnouncementsCached(): Promise<
  CachedAnnouncementRow[]
> {
  const rows = await activeAnnouncementsCache.get();
  const nowMs = Date.now();
  return rows.filter(
    (row) => !row.expiresAt || new Date(row.expiresAt).getTime() > nowMs,
  );
}

export function invalidateActiveAnnouncementsCache(): void {
  activeAnnouncementsCache.invalidate();
}

export interface CachedPointCategory {
  id: string;
  code: string;
  name: string;
  type: PointType;
  points: number;
  description: string | null;
}

const activePointCategoriesCache = createTtlCache<CachedPointCategory[]>(
  30_000,
  async () => {
    const { data, error } = await supabaseAdmin
      .from("PointCategory")
      .select("id, code, name, type, points, description")
      .eq("isActive", true)
      .is("deletedAt", null)
      .order("type", { ascending: true })
      .order("points", { ascending: false });

    if (error) throw error;
    return (data ?? []) as unknown as CachedPointCategory[];
  },
);

export function getActivePointCategoriesCached(): Promise<
  CachedPointCategory[]
> {
  return activePointCategoriesCache.get();
}

export function invalidatePointCategoriesCache(): void {
  activePointCategoriesCache.invalidate();
}

export interface CachedRolePermissionEntry {
  module: ModuleCode;
  action: string;
}

const ROLE_PERMS_TTL_MS = 60_000;
const rolePermissionsByRoleCache = new Map<
  RoleCode,
  { permissions: CachedRolePermissionEntry[]; expiresAt: number }
>();
const rolePermissionsByRoleInflight = new Map<
  RoleCode,
  Promise<CachedRolePermissionEntry[]>
>();

async function loadRolePermissionsByRole(
  roleCode: RoleCode,
): Promise<CachedRolePermissionEntry[]> {
  const { data, error } = await supabaseAdmin
    .from("RolePermission")
    .select("id, permission:Permission(module, action)")
    .eq("roleCode", roleCode);

  if (error) throw error;

  return (data ?? [])
    .map((rp) => {
      const perm = rp.permission as unknown as {
        module: ModuleCode;
        action: string;
      } | null;
      return perm ? { module: perm.module, action: perm.action } : null;
    })
    .filter((p): p is CachedRolePermissionEntry => p !== null);
}

export async function getRolePermissionsByRoleCached(
  roleCode: RoleCode,
): Promise<CachedRolePermissionEntry[]> {
  if (process.env.VITEST === "true") {
    return loadRolePermissionsByRole(roleCode);
  }

  const now = Date.now();
  const cached = rolePermissionsByRoleCache.get(roleCode);
  if (cached && cached.expiresAt > now) {
    return cached.permissions;
  }

  let inflight = rolePermissionsByRoleInflight.get(roleCode);
  if (!inflight) {
    inflight = loadRolePermissionsByRole(roleCode)
      .then((permissions) => {
        rolePermissionsByRoleCache.set(roleCode, {
          permissions,
          expiresAt: Date.now() + ROLE_PERMS_TTL_MS,
        });
        return permissions;
      })
      .finally(() => {
        rolePermissionsByRoleInflight.delete(roleCode);
      });
    rolePermissionsByRoleInflight.set(roleCode, inflight);
  }

  return inflight;
}

export function invalidateRolePermissionsByRoleCache(roleCode?: RoleCode): void {
  if (roleCode) {
    rolePermissionsByRoleCache.delete(roleCode);
  } else {
    rolePermissionsByRoleCache.clear();
  }
}
