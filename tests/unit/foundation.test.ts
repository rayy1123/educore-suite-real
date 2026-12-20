import { describe, it, expect } from "vitest";
import { ZodError, z } from "zod";
import {
  apiSuccess,
  apiCreated,
  apiError,
  AppError,
  handleApiError,
} from "@/lib/api-response";
import { LocalStorageAdapter } from "@/lib/storage";
import path from "path";
import os from "os";
import fs from "fs/promises";

describe("Phase 1 Foundation Utilities", () => {
  it("formats standard success envelope with optional pagination meta", async () => {
    const res = apiSuccess(
      [{ id: "1" }],
      { page: 1, limit: 20, total: 1, totalPages: 1 },
      200,
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({
      success: true,
      data: [{ id: "1" }],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
  });

  it("formats created 201 envelope", async () => {
    const res = apiCreated({ id: "abc" });
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json).toEqual({ success: true, data: { id: "abc" } });
  });

  it("formats standard error envelope for AppError and ZodError", async () => {
    const appErr = new AppError("CONFLICT", "NIS must be unique", [
      { field: "nis", message: "Duplicate NIS" },
    ]);
    const res1 = handleApiError(appErr);
    expect(res1.status).toBe(409);
    expect(await res1.json()).toEqual({
      success: false,
      error: {
        code: "CONFLICT",
        message: "NIS must be unique",
        details: [{ field: "nis", message: "Duplicate NIS" }],
      },
    });

    let zodErr: ZodError | null = null;
    try {
      z.object({ nis: z.string().min(3) }).parse({ nis: "1" });
    } catch (e) {
      zodErr = e as ZodError;
    }
    const res2 = handleApiError(zodErr);
    expect(res2.status).toBe(400);
    const body2 = await res2.json();
    expect(body2.success).toBe(false);
    expect(body2.error.code).toBe("VALIDATION_ERROR");
    expect(body2.error.details?.[0]?.field).toBe("nis");

    const res3 = apiError("FORBIDDEN", "Access denied");
    expect(res3.status).toBe(403);
  });

  it("saves, reads, checks existence, and deletes files in LocalStorageAdapter", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "educore-storage-"));
    const adapter = new LocalStorageAdapter(tmpDir);

    const saved = await adapter.save(
      "evidence",
      "photo.png",
      Buffer.from("hello-educore"),
    );
    expect(saved.key).toMatch(/^evidence\/photo-[a-f0-9]+\.png$/);
    expect(saved.size).toBe(13);

    expect(await adapter.exists(saved.key)).toBe(true);
    const content = await adapter.read(saved.key);
    expect(content.toString()).toBe("hello-educore");

    await adapter.delete(saved.key);
    expect(await adapter.exists(saved.key)).toBe(false);

    await fs.rm(tmpDir, { recursive: true, force: true });
  });
});
