import { NextRequest, NextResponse } from "next/server";
import { Redis } from "@upstash/redis";

const RAW_ALLOWED_ORIGINS = [
  process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
  process.env.NEXTAUTH_URL || "",
  "http://localhost:3000",
  "http://localhost:3001",
  "http://localhost:3005",
].filter(Boolean);

const ALLOWED_ORIGINS = new Set(
  RAW_ALLOWED_ORIGINS.flatMap((entry) => {
    try {
      return [new URL(entry).origin];
    } catch {
      return [];
    }
  }),
);

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const CSRF_EXEMPT_PREFIXES = [
  "/api/ddns/",
  "/api/nic/",
  "/api/payment/webhook",
  "/api/auth/callback/",
  "/api/auth/signin",
  "/api/auth/signout",
  "/api/auth/session",
  "/api/auth/csrf",
  "/api/auth/providers",
  "/api/auth/error",
];

function isValidOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");
  const source = origin || referer || "";
  if (!source) return false;

  try {
    const parsed = new URL(source);
    if (
      process.env.NODE_ENV !== "production" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return ALLOWED_ORIGINS.has(parsed.origin);
  } catch {
    return false;
  }
}

const CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-eval' 'unsafe-inline' https://sdk.cashfree.com https://*.cashfree.com https://pagead2.googlesyndication.com https://*.cloudflare.com https://challenges.cloudflare.com https://va.vercel-scripts.com https://vercel.live https://ep2.adtrafficquality.google https://*.google",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' blob: data: https:",
  "font-src 'self' https://fonts.gstatic.com",
  "connect-src 'self' https://*.upstash.io https://sdk.cashfree.com https://api.cashfree.com https://sandbox.cashfree.com https://*.cashfree.com https://*.cloudflare.com https://vercel.live wss://*.vercel.live https://*.google.com https://*.doubleclick.net https://ep2.adtrafficquality.google https://*.google https://*.g.doubleclick.net",
  "frame-src https://sdk.cashfree.com https://api.cashfree.com https://sandbox.cashfree.com https://*.cashfree.com https://challenges.cloudflare.com https://vercel.live https://googleads.g.doubleclick.net https://*.google.com https://*.google",
  "child-src 'self' https://sdk.cashfree.com https://api.cashfree.com https://sandbox.cashfree.com https://*.cashfree.com https://challenges.cloudflare.com https://vercel.live https://*.google.com",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self' https://sdk.cashfree.com https://api.cashfree.com https://sandbox.cashfree.com https://*.cashfree.com",
  ...(process.env.NODE_ENV === "production" ? ["upgrade-insecure-requests"] : []),
];

const SECURITY_HEADERS: Record<string, string> = {
  "X-DNS-Prefetch-Control": "on",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "X-XSS-Protection": "1; mode=block",
  "X-Permitted-Cross-Domain-Policies": "none",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy": CSP_DIRECTIVES.join("; "),
};

const redisUrl = process.env.REDIS_URL;
const redisToken = process.env.REDIS_TOKEN;

function getClientIp(req: NextRequest): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "127.0.0.1"
  );
}

export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;

  const isExempt = CSRF_EXEMPT_PREFIXES.some((p) => path.startsWith(p));
  const hasBearerAuth = req.headers.get("authorization")?.startsWith("Bearer ") ?? false;
  const hasOriginOrReferer = Boolean(req.headers.get("origin") || req.headers.get("referer"));
  const stateChangingApi =
    path.startsWith("/api/") &&
    !isExempt &&
    STATE_CHANGING_METHODS.has(req.method) &&
    (!hasBearerAuth || hasOriginOrReferer);

  if (stateChangingApi && !isValidOrigin(req)) {
    return NextResponse.json({ error: "CSRF validation failed" }, { status: 403 });
  }

  if (redisUrl && redisToken) {
    try {
      const redis = new Redis({ url: redisUrl, token: redisToken });
      const ip = getClientIp(req);
      const isAuthWrite =
        path.startsWith("/api/auth/") && STATE_CHANGING_METHODS.has(req.method);
      const bucket = isAuthWrite ? `ratelimit:auth:${ip}` : `ratelimit:${ip}`;
      const limit = isAuthWrite ? 20 : 60;

      const count = await redis.incr(bucket);
      if (count === 1) {
        await redis.expire(bucket, 60);
      }
      if (count > limit) {
        return new NextResponse(JSON.stringify({ error: "Too Many Requests" }), {
          status: 429,
          headers: { "Content-Type": "application/json", "Retry-After": "60" },
        });
      }
    } catch {
      // Rate limiting unavailable if Redis unreachable
    }
  }

  const response = NextResponse.next();

  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    response.headers.set(key, value);
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
