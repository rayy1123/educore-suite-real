import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { supabaseAdmin } from "@/lib/db";
import { detectMagicMimeType } from "@/lib/storage/magic-bytes";

export interface StorageSaveResult {
  key: string;
  url: string;
  size: number;
}

export interface StorageAdapter {
  save(
    folder: string,
    originalFilename: string,
    buffer: Buffer,
  ): Promise<StorageSaveResult>;
  read(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
}

function sanitizeSegment(segment: string): string {
  return segment.replace(/[^a-zA-Z0-9._-]/g, "_");
}

function buildStorageKey(folder: string, originalFilename: string): string {
  const sanitizedFolder = sanitizeSegment(folder);
  const safeFolder =
    !sanitizedFolder || sanitizedFolder === "." || sanitizedFolder === ".."
      ? "uploads"
      : sanitizedFolder;
  const ext = path.extname(originalFilename).toLowerCase();
  const base = sanitizeSegment(path.basename(originalFilename, ext)).slice(
    0,
    40,
  );
  const unique = crypto.randomBytes(6).toString("hex");
  const filename = `${base || "file"}-${unique}${ext}`;
  return path.posix.join(safeFolder, filename);
}

function resolveSafeStorageKey(key: string): string {
  if (!key || typeof key !== "string" || key.includes("\0")) {
    throw new Error("Invalid storage path traversal attempt");
  }
  const normalized = key.replace(/\\/g, "/");
  if (normalized.startsWith("/")) {
    throw new Error("Invalid storage path traversal attempt");
  }
  const segments = normalized.split("/").filter((s) => s.length > 0);
  if (
    segments.length === 0 ||
    segments.some((s) => s === "." || s === ".." || s.includes(".."))
  ) {
    throw new Error("Invalid storage path traversal attempt");
  }
  return segments.join("/");
}

export class LocalStorageAdapter implements StorageAdapter {
  private readonly rootDir: string;

  constructor(rootDir?: string) {
    const defaultRoot = process.env.VERCEL ? "/tmp/educore-storage" : "./storage";
    this.rootDir = path.resolve(
      rootDir ?? process.env.STORAGE_ROOT ?? defaultRoot,
    );
  }

  private resolveSafePath(key: string): string {
    const safeKey = resolveSafeStorageKey(key);
    const target = path.resolve(this.rootDir, safeKey);
    if (!target.startsWith(this.rootDir + path.sep) && target !== this.rootDir) {
      throw new Error("Invalid storage path traversal attempt");
    }
    return target;
  }

  async save(
    folder: string,
    originalFilename: string,
    buffer: Buffer,
  ): Promise<StorageSaveResult> {
    const key = buildStorageKey(folder, originalFilename);
    const fullPath = this.resolveSafePath(key);

    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, buffer);

    return {
      key,
      url: `/api/v1/storage/${key}`,
      size: buffer.length,
    };
  }

  async read(key: string): Promise<Buffer> {
    const fullPath = this.resolveSafePath(key);
    return fs.readFile(fullPath);
  }

  async delete(key: string): Promise<void> {
    const fullPath = this.resolveSafePath(key);
    try {
      await fs.unlink(fullPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        throw err;
      }
    }
  }

  async exists(key: string): Promise<boolean> {
    const fullPath = this.resolveSafePath(key);
    try {
      await fs.access(fullPath);
      return true;
    } catch {
      return false;
    }
  }
}

export class SupabaseStorageAdapter implements StorageAdapter {
  readonly bucket: string;
  private ensurePromise: Promise<void> | null = null;

  constructor(bucket?: string) {
    this.bucket =
      bucket || process.env.SUPABASE_STORAGE_BUCKET || "educore-files";
  }

  async ensureBucket(): Promise<void> {
    if (!this.ensurePromise) {
      this.ensurePromise = (async () => {
        const { data, error } = await supabaseAdmin.storage.getBucket(
          this.bucket,
        );
        if (error || !data) {
          const { error: createError } =
            await supabaseAdmin.storage.createBucket(this.bucket, {
              public: false,
            });
          if (
            createError &&
            !createError.message?.toLowerCase().includes("already exists")
          ) {
            throw new Error(
              `Failed to provision Supabase storage bucket "${this.bucket}": ${createError.message}`,
            );
          }
        }
      })().catch((err) => {
        this.ensurePromise = null;
        throw err;
      });
    }
    return this.ensurePromise;
  }

  async save(
    folder: string,
    originalFilename: string,
    buffer: Buffer,
  ): Promise<StorageSaveResult> {
    const key = resolveSafeStorageKey(buildStorageKey(folder, originalFilename));
    await this.ensureBucket();

    const contentType =
      detectMagicMimeType(buffer, originalFilename) ??
      "application/octet-stream";

    const { error } = await supabaseAdmin.storage
      .from(this.bucket)
      .upload(key, buffer, {
        contentType,
        upsert: false,
      });

    if (error) {
      throw new Error(`Supabase storage upload failed: ${error.message}`);
    }

    return {
      key,
      url: `/api/v1/storage/${key}`,
      size: buffer.length,
    };
  }

  async read(key: string): Promise<Buffer> {
    const safeKey = resolveSafeStorageKey(key);
    await this.ensureBucket();

    const { data, error } = await supabaseAdmin.storage
      .from(this.bucket)
      .download(safeKey);

    if (error || !data) {
      throw new Error(
        `Supabase storage read failed: ${error?.message ?? "File not found"}`,
      );
    }

    if (Buffer.isBuffer(data)) {
      return data;
    }

    const arrayBuffer = await data.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  async delete(key: string): Promise<void> {
    const safeKey = resolveSafeStorageKey(key);
    await this.ensureBucket();

    const { error } = await supabaseAdmin.storage
      .from(this.bucket)
      .remove([safeKey]);

    if (error) {
      throw new Error(`Supabase storage delete failed: ${error.message}`);
    }
  }

  async exists(key: string): Promise<boolean> {
    const safeKey = resolveSafeStorageKey(key);
    await this.ensureBucket();

    const dir = path.posix.dirname(safeKey);
    const filename = path.posix.basename(safeKey);
    const folder = dir === "." ? "" : dir;

    const { data, error } = await supabaseAdmin.storage
      .from(this.bucket)
      .list(folder, { search: filename, limit: 100 });

    if (error || !data) {
      return false;
    }

    return data.some((item) => item.name === filename);
  }
}

const cachedSupabaseAdapters = new Map<string, SupabaseStorageAdapter>();

export function getStorageAdapter(): StorageAdapter {
  const driver = process.env.STORAGE_DRIVER?.trim().toLowerCase();
  if (driver === "local") {
    return new LocalStorageAdapter();
  }

  const hasSupabaseCreds = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
  const useSupabase =
    driver === "supabase" ||
    process.env.VERCEL === "1" ||
    (process.env.NODE_ENV !== "test" && hasSupabaseCreds);

  if (useSupabase) {
    const bucket = process.env.SUPABASE_STORAGE_BUCKET || "educore-files";
    if (process.env.NODE_ENV === "test") {
      return new SupabaseStorageAdapter(bucket);
    }
    let cached = cachedSupabaseAdapters.get(bucket);
    if (!cached) {
      cached = new SupabaseStorageAdapter(bucket);
      cachedSupabaseAdapters.set(bucket, cached);
    }
    return cached;
  }

  return new LocalStorageAdapter();
}

export const storage: StorageAdapter = {
  save: (folder, originalFilename, buffer) =>
    getStorageAdapter().save(folder, originalFilename, buffer),
  read: (key) => getStorageAdapter().read(key),
  delete: (key) => getStorageAdapter().delete(key),
  exists: (key) => getStorageAdapter().exists(key),
};
