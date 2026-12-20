import { AppError } from "@/lib/api-response";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function extractHost(urlString: string): string | null {
  try {
    return new URL(urlString).host.toLowerCase();
  } catch {
    return null;
  }
}

function getExpectedHost(req: Request): string | null {
  const forwardedHost = req.headers.get("x-forwarded-host");
  if (forwardedHost) {
    return forwardedHost.split(",")[0]?.trim().toLowerCase() ?? null;
  }
  const host = req.headers.get("host");
  if (host) {
    return host.trim().toLowerCase();
  }
  return extractHost(req.url);
}

/**
 * Verify Origin or Referer header matches the request's host for state-changing requests.
 */
export function verifyCsrfOrigin(req: Request): boolean {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    return true;
  }

  const expectedHost = getExpectedHost(req);
  if (!expectedHost) {
    return false;
  }

  const origin = req.headers.get("origin");
  if (origin) {
    const originHost = extractHost(origin);
    return originHost === expectedHost;
  }

  const referer = req.headers.get("referer");
  if (referer) {
    const refererHost = extractHost(referer);
    return refererHost === expectedHost;
  }

  return false;
}

/**
 * Throws FORBIDDEN AppError if CSRF origin/referer verification fails.
 */
export function assertCsrf(req: Request): void {
  if (!verifyCsrfOrigin(req)) {
    throw new AppError("FORBIDDEN", "Invalid CSRF origin");
  }
}
