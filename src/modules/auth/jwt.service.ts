import crypto from "crypto";
import { SignJWT, jwtVerify } from "jose";
import type { NextRequest, NextResponse } from "next/server";
import type { RoleCode } from "@/lib/enums";
import { getEnv } from "@/lib/env";

export const SESSION_COOKIE_NAME = "educore_session";
export const STAFF_TTL_SECONDS = 12 * 60 * 60; // 12 hours
export const STUDENT_TTL_SECONDS = 24 * 60 * 60; // 24 hours
export const SLIDING_REFRESH_THRESHOLD_SECONDS = 2 * 60 * 60; // < 2 hours

export interface SessionJwtPayload {
  sid: string;
  jti: string;
  sub: string;
  roleCode: RoleCode;
  iat?: number;
  exp?: number;
}

function getJwtSecret(): Uint8Array {
  const secret = getEnv().AUTH_SECRET;
  return new TextEncoder().encode(secret);
}

export function getSessionTtlSeconds(roleCode: RoleCode): number {
  return roleCode === "SISWA" ? STUDENT_TTL_SECONDS : STAFF_TTL_SECONDS;
}

/**
 * Hash a session JTI with SHA-256 for storage in Session.tokenHash.
 */
export function hashSessionToken(jti: string): string {
  return crypto.createHash("sha256").update(jti).digest("hex");
}

/**
 * Sign an HS256 JWT containing sid, jti, sub, and roleCode.
 */
export async function signSessionJwt(
  payload: {
    sid: string;
    jti: string;
    sub: string;
    roleCode: RoleCode;
  },
  ttlSeconds?: number,
): Promise<string> {
  const ttl = ttlSeconds ?? getSessionTtlSeconds(payload.roleCode);
  return new SignJWT({
    sid: payload.sid,
    jti: payload.jti,
    roleCode: payload.roleCode,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setJti(payload.jti)
    .setIssuedAt()
    .setExpirationTime(`${ttl}s`)
    .sign(getJwtSecret());
}

/**
 * Verify an HS256 session JWT and return its typed payload or null.
 */
export async function verifySessionJwt(
  token: string,
): Promise<SessionJwtPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), {
      algorithms: ["HS256"],
    });

    if (
      typeof payload.sid !== "string" ||
      typeof payload.jti !== "string" ||
      typeof payload.sub !== "string" ||
      typeof payload.roleCode !== "string"
    ) {
      return null;
    }

    return {
      sid: payload.sid,
      jti: payload.jti,
      sub: payload.sub,
      roleCode: payload.roleCode as RoleCode,
      iat: payload.iat,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}

/**
 * Returns true if the token has less than 2 hours remaining before expiration.
 */
export function shouldRefreshSession(exp?: number): boolean {
  if (typeof exp !== "number") return false;
  const remaining = exp - Math.floor(Date.now() / 1000);
  return remaining > 0 && remaining < SLIDING_REFRESH_THRESHOLD_SECONDS;
}

export function setSessionCookie(
  res: NextResponse,
  token: string,
  maxAgeSeconds: number,
): void {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeSeconds,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export function getSessionTokenFromRequest(
  req: NextRequest | Request,
): string | null {
  if ("cookies" in req && typeof req.cookies?.get === "function") {
    return req.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;
  }

  const cookieHeader = req.headers.get("cookie");
  if (!cookieHeader) return null;

  for (const part of cookieHeader.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName === SESSION_COOKIE_NAME) {
      return decodeURIComponent(rest.join("="));
    }
  }

  return null;
}
