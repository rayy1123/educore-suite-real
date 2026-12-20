import { NextRequest } from "next/server";
import { AppError, apiCreated, handleApiError } from "@/lib/api-response";
import { getStorageAdapter } from "@/lib/storage";
import {
  encodeFileId,
  validateUploadedFile,
} from "@/lib/storage/magic-bytes";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import {
  enforceRateLimit,
  fileUploadRateLimiter,
} from "@/modules/auth/rate-limit";
import { requireAuth } from "@/modules/auth/rbac.guard";

export async function POST(req: NextRequest) {
  try {
    assertCsrf(req);
    const auth = await requireAuth(req);
    const limited = enforceRateLimit(
      fileUploadRateLimiter,
      `file-upload:${auth.userId}`,
    );
    if (limited) return limited;

    const formData = await req.formData();
    const fileEntry = formData.get("file");
    const folderEntry = formData.get("folder");

    if (!fileEntry || !(fileEntry instanceof File)) {
      throw new AppError("VALIDATION_ERROR", "Field 'file' wajib disertakan");
    }

    const folder =
      typeof folderEntry === "string" && folderEntry.trim().length > 0
        ? folderEntry.trim()
        : "uploads";

    const arrayBuffer = await fileEntry.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const validation = validateUploadedFile({
      buffer,
      filename: fileEntry.name || "upload.bin",
      claimedMime: fileEntry.type,
    });

    const rawOriginalName = fileEntry.name || `upload${validation.extension}`;
    const safeUploadName =
      folder === "task-submissions" && auth.studentId
        ? `sub-${auth.studentId}-${rawOriginalName}`
        : rawOriginalName;

    const saved = await getStorageAdapter().save(
      folder,
      safeUploadName,
      buffer,
    );

    const fileId = encodeFileId(saved.key);

    const res = apiCreated({
      id: fileId,
      key: saved.key,
      url: `/api/v1/files/${fileId}`,
      mimeType: validation.mimeType,
      size: saved.size,
      isImage: validation.isImage,
    });

    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
