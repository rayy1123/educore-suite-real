import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/api-response";
import {
  decodeFileId,
  detectMagicMimeType,
  encodeFileId,
  MAX_DOCUMENT_BYTES,
  MAX_IMAGE_BYTES,
  validateUploadedFile,
} from "@/lib/storage/magic-bytes";

describe("Magic Bytes & File Upload Validation Unit Tests", () => {
  it("accepts valid PNG magic bytes within 2MB", () => {
    const pngHeader = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const result = validateUploadedFile({
      buffer: pngHeader,
      filename: "avatar.png",
    });

    expect(result.mimeType).toBe("image/png");
    expect(result.isImage).toBe(true);
    expect(result.maxBytes).toBe(MAX_IMAGE_BYTES);
  });

  it("accepts valid JPEG, WEBP, and PDF magic bytes", () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    expect(
      validateUploadedFile({ buffer: jpeg, filename: "photo.jpg" }).mimeType,
    ).toBe("image/jpeg");

    const webp = Buffer.from([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);
    expect(
      validateUploadedFile({ buffer: webp, filename: "photo.webp" }).mimeType,
    ).toBe("image/webp");

    const pdf = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj", "utf8");
    const pdfRes = validateUploadedFile({
      buffer: pdf,
      filename: "surat.pdf",
    });
    expect(pdfRes.mimeType).toBe("application/pdf");
    expect(pdfRes.isImage).toBe(false);
    expect(pdfRes.maxBytes).toBe(MAX_DOCUMENT_BYTES);
  });

  it("rejects spoofed .png containing Windows PE/EXE (MZ) header", () => {
    const exeHeader = Buffer.from([
      0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00,
    ]);

    expect(detectMagicMimeType(exeHeader, "malware.png")).toBeNull();
    expect(() =>
      validateUploadedFile({ buffer: exeHeader, filename: "malware.png" }),
    ).toThrowError(AppError);
  });

  it("rejects extension mismatch (e.g., PNG bytes named as .pdf)", () => {
    const pngHeader = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    expect(() =>
      validateUploadedFile({ buffer: pngHeader, filename: "fake.pdf" }),
    ).toThrowError(AppError);
  });

  it("rejects images larger than 2MB and PDFs larger than 5MB", () => {
    const bigPng = Buffer.alloc(MAX_IMAGE_BYTES + 1);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bigPng);

    expect(() =>
      validateUploadedFile({ buffer: bigPng, filename: "huge.png" }),
    ).toThrowError(AppError);

    const bigPdf = Buffer.alloc(MAX_DOCUMENT_BYTES + 1);
    Buffer.from("%PDF-1.7\n").copy(bigPdf);

    expect(() =>
      validateUploadedFile({ buffer: bigPdf, filename: "huge.pdf" }),
    ).toThrowError(AppError);
  });

  it("validates CSV and XLSX files and encodes/decodes file IDs safely", () => {
    const csv = Buffer.from("nis,fullName\n1001,Budi\n", "utf8");
    expect(
      validateUploadedFile({ buffer: csv, filename: "students.csv" }).mimeType,
    ).toBe("text/csv");

    const xlsx = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    expect(
      validateUploadedFile({ buffer: xlsx, filename: "students.xlsx" }).mimeType,
    ).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );

    const key = "uploads/test-123.png";
    const id = encodeFileId(key);
    expect(decodeFileId(id)).toBe(key);
  });
});
