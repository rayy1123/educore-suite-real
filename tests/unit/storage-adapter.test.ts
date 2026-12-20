import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const storageMocks = vi.hoisted(() => {
  const getBucket = vi.fn();
  const createBucket = vi.fn();
  const upload = vi.fn();
  const download = vi.fn();
  const remove = vi.fn();
  const list = vi.fn();
  const from = vi.fn(() => ({
    upload,
    download,
    remove,
    list,
  }));

  return {
    getBucket,
    createBucket,
    upload,
    download,
    remove,
    list,
    from,
  };
});

vi.mock("@/lib/db", () => ({
  supabaseAdmin: {
    storage: {
      getBucket: storageMocks.getBucket,
      createBucket: storageMocks.createBucket,
      from: storageMocks.from,
    },
  },
}));

import {
  LocalStorageAdapter,
  SupabaseStorageAdapter,
  getStorageAdapter,
} from "@/lib/storage";

describe("Storage Adapter & Selection Unit Tests", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv };
    storageMocks.getBucket.mockResolvedValue({
      data: { id: "educore-files", name: "educore-files" },
      error: null,
    });
    storageMocks.createBucket.mockResolvedValue({
      data: { name: "educore-files" },
      error: null,
    });
    storageMocks.upload.mockResolvedValue({ data: { path: "ok" }, error: null });
    storageMocks.remove.mockResolvedValue({ data: [], error: null });
    storageMocks.list.mockResolvedValue({ data: [], error: null });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("auto-provisions private bucket once if missing via ensureBucket()", async () => {
    storageMocks.getBucket.mockResolvedValueOnce({
      data: null,
      error: { message: "Bucket not found" },
    });

    const adapter = new SupabaseStorageAdapter("educore-files");
    await adapter.ensureBucket();
    await adapter.ensureBucket();

    expect(storageMocks.getBucket).toHaveBeenCalledTimes(1);
    expect(storageMocks.getBucket).toHaveBeenCalledWith("educore-files");
    expect(storageMocks.createBucket).toHaveBeenCalledTimes(1);
    expect(storageMocks.createBucket).toHaveBeenCalledWith("educore-files", {
      public: false,
    });
  });

  it("skips createBucket when bucket already exists", async () => {
    const adapter = new SupabaseStorageAdapter("educore-files");
    await adapter.ensureBucket();

    expect(storageMocks.getBucket).toHaveBeenCalledTimes(1);
    expect(storageMocks.createBucket).not.toHaveBeenCalled();
  });

  it("saves, reads, checks existence, and deletes files in SupabaseStorageAdapter", async () => {
    const adapter = new SupabaseStorageAdapter("educore-files");
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01,
    ]);

    const saved = await adapter.save("evidence", "bukti.png", pngBytes);
    expect(saved.key).toMatch(/^evidence\/bukti-[a-f0-9]+\.png$/);
    expect(saved.url).toBe(`/api/v1/storage/${saved.key}`);
    expect(saved.size).toBe(pngBytes.length);

    expect(storageMocks.from).toHaveBeenCalledWith("educore-files");
    expect(storageMocks.upload).toHaveBeenCalledWith(
      saved.key,
      pngBytes,
      expect.objectContaining({
        contentType: "image/png",
        upsert: false,
      }),
    );

    const filename = saved.key.split("/")[1]!;
    storageMocks.list.mockResolvedValueOnce({
      data: [{ name: `${filename}.bak` }, { name: filename }],
      error: null,
    });
    expect(await adapter.exists(saved.key)).toBe(true);
    expect(storageMocks.list).toHaveBeenCalledWith("evidence", {
      search: filename,
      limit: 100,
    });

    storageMocks.download.mockResolvedValueOnce({
      data: new Blob([pngBytes]),
      error: null,
    });
    const downloaded = await adapter.read(saved.key);
    expect(downloaded.equals(pngBytes)).toBe(true);

    await adapter.delete(saved.key);
    expect(storageMocks.remove).toHaveBeenCalledWith([saved.key]);
  });

  it("rejects path traversal attempts in SupabaseStorageAdapter", async () => {
    const adapter = new SupabaseStorageAdapter("educore-files");

    await expect(adapter.read("../secret.txt")).rejects.toThrow(
      "Invalid storage path traversal attempt",
    );
    await expect(adapter.exists("/etc/passwd")).rejects.toThrow(
      "Invalid storage path traversal attempt",
    );
    await expect(adapter.delete("uploads/../../secret.txt")).rejects.toThrow(
      "Invalid storage path traversal attempt",
    );
  });

  it("selects LocalStorageAdapter or SupabaseStorageAdapter according to environment rules", () => {
    // 1. Default in test environment -> LocalStorageAdapter
    delete process.env.STORAGE_DRIVER;
    delete process.env.VERCEL;
    (process.env as Record<string, string | undefined>).NODE_ENV = "test";
    expect(getStorageAdapter()).toBeInstanceOf(LocalStorageAdapter);

    // 2. Explicit STORAGE_DRIVER=supabase -> SupabaseStorageAdapter
    process.env.STORAGE_DRIVER = "supabase";
    expect(getStorageAdapter()).toBeInstanceOf(SupabaseStorageAdapter);

    // 3. Explicit STORAGE_DRIVER=local overrides VERCEL=1 and production creds
    process.env.STORAGE_DRIVER = "local";
    process.env.VERCEL = "1";
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    expect(getStorageAdapter()).toBeInstanceOf(LocalStorageAdapter);

    // 4. VERCEL=1 without STORAGE_DRIVER=local -> SupabaseStorageAdapter
    delete process.env.STORAGE_DRIVER;
    (process.env as Record<string, string | undefined>).NODE_ENV = "test";
    process.env.VERCEL = "1";
    expect(getStorageAdapter()).toBeInstanceOf(SupabaseStorageAdapter);

    // 5. Non-test runtime with Supabase credentials -> SupabaseStorageAdapter
    delete process.env.VERCEL;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
    expect(getStorageAdapter()).toBeInstanceOf(SupabaseStorageAdapter);
  });
});
