import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { AppError, handleApiError } from "@/lib/api-response";
import { supabaseAdmin } from "@/lib/db";
import { getStorageAdapter } from "@/lib/storage";
import {
  decodeFileId,
  detectMagicMimeType,
} from "@/lib/storage/magic-bytes";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requireAuth } from "@/modules/auth/rbac.guard";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth(req);
    const { id } = await context.params;
    const key = decodeFileId(id);

    if (
      key.startsWith("attendance-vermuk/") &&
      auth.roleCode === "SISWA"
    ) {
      const base = path.posix.basename(key);
      const ownPrefixStudent = auth.studentId ? `vermuk-${auth.studentId}` : null;
      const ownPrefixUser = `vermuk-${auth.userId}`;
      let isOwn =
        (ownPrefixStudent && base.startsWith(ownPrefixStudent)) ||
        base.startsWith(ownPrefixUser);

      if (!isOwn && auth.studentId) {
        const currentFilePath = `/api/v1/files/${id}`;
        const { data: faceProfile } = await supabaseAdmin
          .from("StudentFaceProfile")
          .select("frontPhotoUrl, leftPhotoUrl, rightPhotoUrl")
          .eq("studentId", auth.studentId)
          .maybeSingle();
        if (
          faceProfile &&
          [
            faceProfile.frontPhotoUrl,
            faceProfile.leftPhotoUrl,
            faceProfile.rightPhotoUrl,
          ].includes(currentFilePath)
        ) {
          isOwn = true;
        }
      }
      if (!isOwn) {
        throw new AppError(
          "FORBIDDEN",
          "Anda tidak berhak melihat bukti verifikasi muka siswa lain",
        );
      }
    }

    if (
      key.startsWith("task-submissions/") &&
      auth.roleCode === "SISWA"
    ) {
      const base = path.posix.basename(key);
      const ownPrefixStudent = auth.studentId ? `sub-${auth.studentId}-` : null;
      if (!ownPrefixStudent || !base.startsWith(ownPrefixStudent)) {
        throw new AppError(
          "FORBIDDEN",
          "Anda tidak berhak melihat file pengumpulan tugas siswa lain",
        );
      }
    }

    const storageAdapter = getStorageAdapter();
    const exists = await storageAdapter.exists(key);
    if (!exists) {
      throw new AppError("NOT_FOUND", "File tidak ditemukan");
    }

    const buffer = await storageAdapter.read(key);
    const filename = path.basename(key);
    const detectedMime =
      detectMagicMimeType(buffer, filename) ?? "application/octet-stream";
    const isImage = detectedMime.startsWith("image/");

    const disposition = isImage
      ? `inline; filename="${filename}"`
      : `attachment; filename="${filename}"`;

    const res = new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": detectedMime,
        "Content-Disposition": disposition,
        "Content-Length": String(buffer.length),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=3600",
      },
    });

    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
