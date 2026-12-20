import crypto from "node:crypto";
import { AppError } from "@/lib/api-response";
import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { getStorageAdapter } from "@/lib/storage";
import {
  BIOMETRIC_V2_DIM,
  DEFAULT_VERMUK_THRESHOLD_V2,
  LEGACY_VERMUK_THRESHOLD_V1,
  computeBiometricSimilarity,
} from "@/lib/biometric/face-descriptor";
import {
  detectMagicMimeType,
  encodeFileId,
  MAX_IMAGE_BYTES,
} from "@/lib/storage/magic-bytes";
import type {
  EnrollFaceProfileInput,
  FacePose,
} from "@/lib/validators/attendance";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";

export function decodeVermukImageBase64(dataUrlOrBase64: string): {
  buffer: Buffer;
  extension: string;
} {
  const stripped = dataUrlOrBase64
    .trim()
    .replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "");
  if (!stripped || !/^[A-Za-z0-9+/=]+$/.test(stripped)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Format foto verifikasi muka (base64) tidak valid",
    );
  }
  const buffer = Buffer.from(stripped, "base64");
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Ukuran foto verifikasi muka harus antara 1 byte hingga 2 MB",
    );
  }
  const detected = detectMagicMimeType(buffer);
  if (
    detected !== "image/jpeg" &&
    detected !== "image/png" &&
    detected !== "image/webp"
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Foto verifikasi muka harus berupa gambar JPEG, PNG, atau WebP yang valid",
    );
  }
  const extension =
    detected === "image/png"
      ? ".png"
      : detected === "image/webp"
        ? ".webp"
        : ".jpg";
  return { buffer, extension };
}

export function computePoseSimilarity(
  a?: number[] | null,
  b?: number[] | null,
): number | null {
  return computeBiometricSimilarity(a, b);
}

const VERMUK_CHALLENGE_TTL_MS = 120_000;

export function issueVermukChallenge(auth: AuthenticatedContext): {
  token: string;
  poseRequested: FacePose;
  expiresAt: string;
} {
  if (auth.roleCode !== "SISWA" || !auth.studentId) {
    throw new AppError("FORBIDDEN", "Challenge Vermuk hanya untuk akun siswa");
  }
  const poses: FacePose[] = ["FRONT", "LEFT", "RIGHT"];
  const poseRequested = poses[crypto.randomInt(0, poses.length)] ?? "FRONT";
  const exp = Date.now() + VERMUK_CHALLENGE_TTL_MS;
  const nonce = crypto.randomBytes(8).toString("hex");
  const payload = Buffer.from(
    JSON.stringify({
      sid: auth.studentId,
      uid: auth.userId,
      pose: poseRequested,
      exp,
      nonce,
    }),
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getEnv().AUTH_SECRET)
    .update(payload)
    .digest("base64url");
  return {
    token: `${payload}.${sig}`,
    poseRequested,
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifyVermukChallenge(
  auth: AuthenticatedContext,
  token: string,
  requestedPose?: FacePose,
): void {
  const parts = token.split(".");
  if (parts.length !== 2) {
    throw new AppError("VALIDATION_ERROR", "Token tantangan Vermuk tidak valid");
  }
  const [payload, sig] = parts as [string, string];
  const expectedSig = crypto
    .createHmac("sha256", getEnv().AUTH_SECRET)
    .update(payload)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new AppError("FORBIDDEN", "Tanda tangan tantangan Vermuk tidak valid");
  }

  let parsed: { sid?: string; uid?: string; pose?: FacePose; exp?: number } = {};
  try {
    parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    throw new AppError("VALIDATION_ERROR", "Payload tantangan Vermuk rusak");
  }

  if (!parsed.exp || parsed.exp < Date.now()) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Challenge Vermuk kedaluwarsa. Muat ulang kamera dan ambil foto ulang.",
    );
  }
  if (parsed.sid !== auth.studentId || parsed.uid !== auth.userId) {
    throw new AppError(
      "FORBIDDEN",
      "Token verifikasi wajah tidak cocok dengan akun siswa yang sedang login (anti-joki).",
    );
  }
  if (requestedPose && parsed.pose !== requestedPose) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Pose yang dikirim (${requestedPose}) tidak sesuai challenge (${parsed.pose})`,
    );
  }
}

export async function getStudentFaceProfile(
  auth: AuthenticatedContext,
  requestedStudentId?: string | null,
) {
  let targetStudentId = requestedStudentId ?? null;
  if (auth.roleCode === "SISWA") {
    if (!auth.studentId) {
      throw new AppError("FORBIDDEN", "Akun siswa tidak terhubung");
    }
    if (targetStudentId && targetStudentId !== auth.studentId) {
      throw new AppError("FORBIDDEN", "Tidak diizinkan mengakses data wajah siswa lain");
    }
    targetStudentId = auth.studentId;
  }

  if (!targetStudentId) {
    return {
      enrolled: false,
      studentId: null,
      poses: null,
      enrolledAt: null,
    };
  }

  const { data, error } = await supabaseAdmin
    .from("StudentFaceProfile")
    .select(
      "id, studentId, frontPhotoUrl, leftPhotoUrl, rightPhotoUrl, frontDescriptor, leftDescriptor, rightDescriptor, calibratedThreshold, biometricVersion, enrolledAt, updatedAt",
    )
    .eq("studentId", targetStudentId)
    .maybeSingle();

  if (error) throw error;
  if (!data) {
    return {
      enrolled: false,
      studentId: targetStudentId,
      poses: null,
      calibratedThreshold: DEFAULT_VERMUK_THRESHOLD_V2,
      biometricVersion: 2,
      enrolledAt: null,
    };
  }

  return {
    enrolled: true,
    studentId: data.studentId,
    poses: {
      FRONT: { photoUrl: data.frontPhotoUrl, hasDescriptor: Array.isArray(data.frontDescriptor) },
      LEFT: { photoUrl: data.leftPhotoUrl, hasDescriptor: Array.isArray(data.leftDescriptor) },
      RIGHT: { photoUrl: data.rightPhotoUrl, hasDescriptor: Array.isArray(data.rightDescriptor) },
    },
    calibratedThreshold:
      typeof data.calibratedThreshold === "number"
        ? data.calibratedThreshold
        : Array.isArray(data.frontDescriptor) && data.frontDescriptor.length === BIOMETRIC_V2_DIM
          ? DEFAULT_VERMUK_THRESHOLD_V2
          : LEGACY_VERMUK_THRESHOLD_V1,
    biometricVersion: data.biometricVersion ?? 2,
    enrolledAt: data.enrolledAt,
    updatedAt: data.updatedAt,
  };
}

export async function upsertStudentFaceProfile(
  auth: AuthenticatedContext,
  input: EnrollFaceProfileInput,
  ipAddress: string | null = null,
) {
  if (auth.roleCode !== "SISWA" || !auth.studentId) {
    throw new AppError(
      "FORBIDDEN",
      "Hanya siswa yang dapat melakukan training 3 pose wajah untuk akunnya",
    );
  }

  const storage = getStorageAdapter();
  const timestamp = Date.now();
  const ownerTag = auth.studentId;

  const posesInput: Array<{
    pose: FacePose;
    base64: string;
    descriptor?: number[];
  }> = [
    { pose: "FRONT", base64: input.frontPhotoBase64, descriptor: input.frontDescriptor },
    { pose: "LEFT", base64: input.leftPhotoBase64, descriptor: input.leftDescriptor },
    { pose: "RIGHT", base64: input.rightPhotoBase64, descriptor: input.rightDescriptor },
  ];

  const savedUrls: Record<FacePose, string> = {
    FRONT: "",
    LEFT: "",
    RIGHT: "",
  };

  for (const item of posesInput) {
    const { buffer, extension } = decodeVermukImageBase64(item.base64);
    const saved = await storage.save(
      "attendance-vermuk",
      `vermuk-${ownerTag}-${item.pose.toLowerCase()}-${timestamp}${extension}`,
      buffer,
    );
    savedUrls[item.pose] = `/api/v1/files/${encodeFileId(saved.key)}`;
  }

  const isV2 =
    Array.isArray(input.frontDescriptor) &&
    input.frontDescriptor.length === BIOMETRIC_V2_DIM;
  const calibratedThreshold =
    input.calibratedThreshold ??
    (isV2 ? DEFAULT_VERMUK_THRESHOLD_V2 : LEGACY_VERMUK_THRESHOLD_V1);
  const biometricVersion = isV2 ? 2 : 1;

  const row = await withPgTransaction(async (client) => {
    const res = await client.query<{
      id: string;
      studentId: string;
      frontPhotoUrl: string;
      leftPhotoUrl: string;
      rightPhotoUrl: string;
      calibratedThreshold: number;
      biometricVersion: number;
      enrolledAt: string;
      updatedAt: string;
    }>(
      `INSERT INTO "StudentFaceProfile" (
         "studentId", "frontPhotoUrl", "leftPhotoUrl", "rightPhotoUrl",
         "frontDescriptor", "leftDescriptor", "rightDescriptor",
         "calibratedThreshold", "biometricVersion", "enrolledAt"
       )
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9, now())
       ON CONFLICT ("studentId") DO UPDATE SET
         "frontPhotoUrl" = EXCLUDED."frontPhotoUrl",
         "leftPhotoUrl" = EXCLUDED."leftPhotoUrl",
         "rightPhotoUrl" = EXCLUDED."rightPhotoUrl",
         "frontDescriptor" = COALESCE(EXCLUDED."frontDescriptor", "StudentFaceProfile"."frontDescriptor"),
         "leftDescriptor" = COALESCE(EXCLUDED."leftDescriptor", "StudentFaceProfile"."leftDescriptor"),
         "rightDescriptor" = COALESCE(EXCLUDED."rightDescriptor", "StudentFaceProfile"."rightDescriptor"),
         "calibratedThreshold" = EXCLUDED."calibratedThreshold",
         "biometricVersion" = EXCLUDED."biometricVersion",
         "enrolledAt" = now(),
         "updatedAt" = now()
       RETURNING id, "studentId", "frontPhotoUrl", "leftPhotoUrl", "rightPhotoUrl", "calibratedThreshold", "biometricVersion", "enrolledAt", "updatedAt"`,
      [
        auth.studentId,
        savedUrls.FRONT,
        savedUrls.LEFT,
        savedUrls.RIGHT,
        input.frontDescriptor ? JSON.stringify(input.frontDescriptor) : null,
        input.leftDescriptor ? JSON.stringify(input.leftDescriptor) : null,
        input.rightDescriptor ? JSON.stringify(input.rightDescriptor) : null,
        calibratedThreshold,
        biometricVersion,
      ],
    );

    const inserted = res.rows[0]!;

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'ATTENDANCE', 'ENROLL_FACE_PROFILE', 'StudentFaceProfile', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        inserted.id,
        JSON.stringify({
          studentId: auth.studentId,
          poses: ["FRONT", "LEFT", "RIGHT"],
          biometricVersion,
          calibratedThreshold,
          enrolledAt: inserted.enrolledAt,
        }),
        ipAddress,
      ],
    );

    return inserted;
  });

  return {
    enrolled: true,
    studentId: row.studentId,
    poses: {
      FRONT: { photoUrl: row.frontPhotoUrl, hasDescriptor: Boolean(input.frontDescriptor) },
      LEFT: { photoUrl: row.leftPhotoUrl, hasDescriptor: Boolean(input.leftDescriptor) },
      RIGHT: { photoUrl: row.rightPhotoUrl, hasDescriptor: Boolean(input.rightDescriptor) },
    },
    calibratedThreshold: row.calibratedThreshold,
    biometricVersion: row.biometricVersion,
    enrolledAt: row.enrolledAt,
    updatedAt: row.updatedAt,
  };
}
