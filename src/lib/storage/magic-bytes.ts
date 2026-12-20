import path from "path";
import { AppError } from "@/lib/api-response";

export type AllowedMimeType =
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | "application/pdf"
  | "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  | "application/vnd.ms-excel"
  | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  | "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  | "text/csv";

export interface MagicByteValidationResult {
  mimeType: AllowedMimeType;
  extension: string;
  isImage: boolean;
  maxBytes: number;
}

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024; // 5 MB

const EXECUTABLE_SIGNATURES: { name: string; bytes: number[] }[] = [
  { name: "PE/EXE (MZ)", bytes: [0x4d, 0x5a] },
  { name: "ELF", bytes: [0x7f, 0x45, 0x4c, 0x46] },
  { name: "Mach-O 32", bytes: [0xfe, 0xed, 0xfa, 0xce] },
  { name: "Mach-O 64", bytes: [0xfe, 0xed, 0xfa, 0xcf] },
  { name: "Mach-O Fat", bytes: [0xca, 0xfe, 0xba, 0xbe] },
  { name: "Shebang", bytes: [0x23, 0x21] },
];

function startsWithBytes(buffer: Buffer, signature: number[], offset = 0): boolean {
  if (buffer.length < offset + signature.length) {
    return false;
  }
  for (let i = 0; i < signature.length; i++) {
    if (buffer[offset + i] !== signature[i]) {
      return false;
    }
  }
  return true;
}

function isLikelyCsvText(buffer: Buffer): boolean {
  if (buffer.length === 0) return false;
  // Reject binary / NUL bytes
  const sampleLen = Math.min(buffer.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    const b = buffer[i]!;
    if (b === 0x00) return false;
    // Allow tab (0x09), LF (0x0A), CR (0x0D), printable ASCII (0x20-0x7E), and UTF-8 high bytes (>= 0x80)
    if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d) {
      return false;
    }
  }
  return true;
}

/**
 * Detect file MIME type strictly from magic bytes (never trusting extension alone).
 */
export function detectMagicMimeType(
  buffer: Buffer,
  filename?: string,
): AllowedMimeType | null {
  if (!buffer || buffer.length === 0) {
    return null;
  }

  for (const sig of EXECUTABLE_SIGNATURES) {
    if (startsWithBytes(buffer, sig.bytes)) {
      return null;
    }
  }

  // JPEG: FF D8 FF
  if (startsWithBytes(buffer, [0xff, 0xd8, 0xff])) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (startsWithBytes(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "image/png";
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    startsWithBytes(buffer, [0x52, 0x49, 0x46, 0x46], 0) &&
    startsWithBytes(buffer, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return "image/webp";
  }

  // PDF: "%PDF-"
  if (startsWithBytes(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return "application/pdf";
  }

  // OOXML ZIP documents (.xlsx, .docx, .pptx): PK\x03\x04
  if (startsWithBytes(buffer, [0x50, 0x4b, 0x03, 0x04])) {
    const ext = filename ? path.extname(filename).toLowerCase() : ".xlsx";
    if (ext === ".xlsx") {
      return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    }
    if (ext === ".docx") {
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    }
    if (ext === ".pptx") {
      return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    }
    return null;
  }

  // Legacy OLE2 Excel (.xls): D0 CF 11 E0 A1 B1 1A E1
  if (startsWithBytes(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    const ext = filename ? path.extname(filename).toLowerCase() : "";
    if (ext === ".xls") {
      return "application/vnd.ms-excel";
    }
    return null;
  }

  // CSV: plain text without binary headers, requires .csv extension
  const ext = filename ? path.extname(filename).toLowerCase() : "";
  if (ext === ".csv" && isLikelyCsvText(buffer)) {
    return "text/csv";
  }

  return null;
}

const MIME_META: Record<
  AllowedMimeType,
  { extension: string; isImage: boolean; maxBytes: number }
> = {
  "image/jpeg": { extension: ".jpg", isImage: true, maxBytes: MAX_IMAGE_BYTES },
  "image/png": { extension: ".png", isImage: true, maxBytes: MAX_IMAGE_BYTES },
  "image/webp": { extension: ".webp", isImage: true, maxBytes: MAX_IMAGE_BYTES },
  "application/pdf": {
    extension: ".pdf",
    isImage: false,
    maxBytes: MAX_DOCUMENT_BYTES,
  },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {
    extension: ".xlsx",
    isImage: false,
    maxBytes: MAX_DOCUMENT_BYTES,
  },
  "application/vnd.ms-excel": {
    extension: ".xls",
    isImage: false,
    maxBytes: MAX_DOCUMENT_BYTES,
  },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": {
    extension: ".docx",
    isImage: false,
    maxBytes: MAX_DOCUMENT_BYTES,
  },
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": {
    extension: ".pptx",
    isImage: false,
    maxBytes: MAX_DOCUMENT_BYTES,
  },
  "text/csv": {
    extension: ".csv",
    isImage: false,
    maxBytes: MAX_DOCUMENT_BYTES,
  },
};

const EXTENSION_TO_MIME: Record<string, AllowedMimeType> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".csv": "text/csv",
};

/**
 * Validate uploaded buffer against magic-byte signatures, extension consistency,
 * and per-category maximum file size.
 */
export function validateUploadedFile(input: {
  buffer: Buffer;
  filename: string;
  claimedMime?: string | null;
}): MagicByteValidationResult {
  const { buffer, filename } = input;
  if (!buffer || buffer.length === 0) {
    throw new AppError("VALIDATION_ERROR", "File kosong tidak diperbolehkan");
  }

  const detected = detectMagicMimeType(buffer, filename);
  if (!detected) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Format file tidak didukung atau magic bytes tidak valid",
    );
  }

  const ext = path.extname(filename).toLowerCase();
  const expectedByExt = EXTENSION_TO_MIME[ext];
  if (ext && expectedByExt && expectedByExt !== detected) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Ekstensi file (${ext}) tidak sesuai dengan konten asli (${detected})`,
    );
  }

  const meta = MIME_META[detected];
  if (buffer.length > meta.maxBytes) {
    const maxMb = Math.round(meta.maxBytes / (1024 * 1024));
    throw new AppError(
      "VALIDATION_ERROR",
      `Ukuran file melebihi batas maksimal ${maxMb} MB`,
    );
  }

  return {
    mimeType: detected,
    extension: meta.extension,
    isImage: meta.isImage,
    maxBytes: meta.maxBytes,
  };
}

export function encodeFileId(storageKey: string): string {
  return Buffer.from(storageKey, "utf8").toString("base64url");
}

export function decodeFileId(fileId: string): string {
  try {
    const decoded = Buffer.from(fileId, "base64url").toString("utf8");
    if (!decoded || decoded.includes("..") || decoded.startsWith("/")) {
      throw new AppError("VALIDATION_ERROR", "ID file tidak valid");
    }
    return decoded;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError("VALIDATION_ERROR", "ID file tidak valid");
  }
}
