import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";
import {
  DEFAULT_SYSTEM_PORTAL_ORIGIN,
  isSubscriptionOnlyHost,
} from "@/lib/subscription/config";

const SESSION_COOKIE_NAME = "educore_session";

async function hasValidJwt(req: NextRequest): Promise<boolean> {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const secret = process.env.AUTH_SECRET;
  if (!token || !secret) {
    return false;
  }

  try {
    const { payload } = await jwtVerify(
      token,
      new TextEncoder().encode(secret),
      { algorithms: ["HS256"] },
    );
    return (
      typeof payload.sid === "string" &&
      typeof payload.jti === "string" &&
      typeof payload.sub === "string" &&
      typeof payload.roleCode === "string"
    );
  } catch {
    return false;
  }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // On the dedicated `educore-suite` subscription host, `/` renders the Subscription Portal
  // and complex system routes redirect to `educore-suite-system`.
  if (isSubscriptionOnlyHost(req.headers.get("host"))) {
    if (pathname === "/" || pathname === "/subscription") {
      return NextResponse.rewrite(new URL("/subscription", req.url));
    }
    const targetUrl = new URL(
      `${pathname}${req.nextUrl.search}`,
      DEFAULT_SYSTEM_PORTAL_ORIGIN,
    );
    return NextResponse.redirect(targetUrl);
  }

  if (pathname === "/subscription") {
    return NextResponse.next();
  }

  const authenticated = await hasValidJwt(req);

  if (pathname === "/login") {
    if (authenticated) {
      return NextResponse.redirect(new URL("/", req.url));
    }
    return NextResponse.next();
  }

  if (!authenticated) {
    const loginUrl = new URL("/login", req.url);
    if (pathname !== "/") {
      loginUrl.searchParams.set("redirect", pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|images|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico|css|js)$).*)",
  ],
};
