import type { NextConfig } from "next";

function buildLiveKitConnectSources(): string[] {
  const sources = new Set<string>([
    "https://*.livekit.cloud",
    "wss://*.livekit.cloud",
  ]);
  const raw = (process.env.LIVEKIT_URL ?? "").trim();
  if (raw) {
    try {
      const u = new URL(raw);
      const isSecure = u.protocol === "wss:" || u.protocol === "https:";
      sources.add(`${isSecure ? "https" : "http"}://${u.host}`);
      sources.add(`${isSecure ? "wss" : "ws"}://${u.host}`);
    } catch {
      // Ignore malformed LIVEKIT_URL during CSP construction
    }
  }
  return Array.from(sources);
}

const connectSources = ["'self'", ...buildLiveKitConnectSources()].join(" ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "Permissions-Policy",
    value:
      "camera=(self), microphone=(self), geolocation=(self), display-capture=(self), usb=(), payment=()",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "img-src 'self' data: blob:",
      "media-src 'self' blob:",
      "font-src 'self' data: https://fonts.gstatic.com",
      `connect-src ${connectSources}`,
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  outputFileTracingRoot: __dirname,
  serverExternalPackages: ["argon2", "@react-pdf/renderer", "pdfkit"],
  outputFileTracingIncludes: {
    "/api/**": [
      "./node_modules/pdfkit/js/standard-fonts/**/*",
      "./node_modules/pdfkit/js/data/**/*",
    ],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
