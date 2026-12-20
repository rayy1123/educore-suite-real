"use client";

export interface DownloadedPdfResult {
  filename: string;
  byteLength: number;
}

function parseFilenameFromHeader(
  contentDisposition: string | null,
  fallback: string,
): string {
  if (!contentDisposition) return fallback;
  const utfMatch = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utfMatch?.[1]) {
    try {
      return decodeURIComponent(utfMatch[1].replace(/["']/g, "").trim());
    } catch {
      return utfMatch[1].replace(/["']/g, "").trim();
    }
  }
  const plainMatch = contentDisposition.match(/filename="?([^";]+)"?/i);
  if (plainMatch?.[1]) {
    return plainMatch[1].trim();
  }
  return fallback;
}

export async function downloadPdfFile(
  url: string,
  fallbackFilename: string,
): Promise<DownloadedPdfResult> {
  const response = await fetch(url, {
    method: "GET",
    credentials: "include",
    cache: "no-store",
  });

  if (!response.ok) {
    let message = `Gagal mengunduh PDF (HTTP ${response.status})`;
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const json = (await response.json().catch(() => null)) as {
        error?: { message?: string };
        message?: string;
      } | null;
      message = json?.error?.message ?? json?.message ?? message;
    }
    throw new Error(message);
  }

  const blob = await response.blob();
  const filename = parseFilenameFromHeader(
    response.headers.get("content-disposition"),
    fallbackFilename,
  );

  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  }

  return { filename, byteLength: blob.size };
}
