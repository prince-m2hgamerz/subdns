import { NextRequest, NextResponse } from "next/server";
import { applyRateLimit, getTrustedClientIp } from "@/lib/rate-limit";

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
  "/api/cron/",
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

const isProd = process.env.NODE_ENV === "production";

const CSP_DIRECTIVES = [
  "default-src 'self'",
  [
    "script-src 'self' 'unsafe-inline'",
    !isProd ? "'unsafe-eval'" : "",
    "https://sdk.cashfree.com https://api.cashfree.com https://sandbox.cashfree.com",
    "https://challenges.cloudflare.com https://static.cloudflareinsights.com",
    "https://pagead2.googlesyndication.com https://ep2.adtrafficquality.google",
    "https://va.vercel-scripts.com",
    !isProd ? "https://vercel.live" : "",
  ]
    .filter(Boolean)
    .join(" "),
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' blob: data: https:",
  "font-src 'self' https://fonts.gstatic.com",
  [
    "connect-src 'self'",
    "https://*.upstash.io",
    "https://sdk.cashfree.com https://api.cashfree.com https://sandbox.cashfree.com",
    "https://challenges.cloudflare.com",
    "https://ep2.adtrafficquality.google https://pagead2.googlesyndication.com",
    !isProd ? "https://vercel.live wss://*.vercel.live" : "",
  ]
    .filter(Boolean)
    .join(" "),
  [
    "frame-src",
    "https://sdk.cashfree.com https://api.cashfree.com https://sandbox.cashfree.com",
    "https://challenges.cloudflare.com https://googleads.g.doubleclick.net",
    !isProd ? "https://vercel.live" : "",
  ]
    .filter(Boolean)
    .join(" "),
  [
    "child-src 'self'",
    "https://sdk.cashfree.com https://api.cashfree.com https://sandbox.cashfree.com",
    "https://challenges.cloudflare.com",
    !isProd ? "https://vercel.live" : "",
  ]
    .filter(Boolean)
    .join(" "),
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self' https://sdk.cashfree.com https://api.cashfree.com https://sandbox.cashfree.com",
  ...(isProd ? ["upgrade-insecure-requests"] : []),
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

function resolveApiServiceName(path: string): { service: string; item: string } {
  if (path.startsWith("/api/api-keys")) return { service: "Developer API Keys", item: "api_key_requests" };
  if (path.startsWith("/api/subdomains")) return { service: "Subdomain Manager", item: "subdomain_requests" };
  if (path.startsWith("/api/dns")) return { service: "DNS Management", item: "dns_requests" };
  if (path.startsWith("/api/webhooks")) return { service: "Webhook Notifications", item: "webhook_requests" };
  if (path.startsWith("/api/uptime")) return { service: "Uptime Monitoring", item: "uptime_requests" };
  if (path.startsWith("/api/custom-domains")) return { service: "Custom Domains", item: "custom_domain_requests" };
  if (path.startsWith("/api/auth/")) return { service: "Authentication", item: "auth_requests" };
  if (path.startsWith("/api/agent/")) return { service: "AI Assistant", item: "agent_requests" };
  return { service: "SubDNS API", item: path };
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

  if (path.startsWith("/api/")) {
    const ip = getTrustedClientIp(req.headers);
    const isWrite = STATE_CHANGING_METHODS.has(req.method);
    const isAuthWrite = path.startsWith("/api/auth/") && isWrite;
    const isWebhookOrCron =
      path === "/api/payment/webhook" || path.startsWith("/api/cron/");

    if (!isWebhookOrCron) {
      const limit = isAuthWrite ? 20 : isWrite ? 60 : 180;
      const scope = isAuthWrite ? "proxy-auth" : isWrite ? "proxy-api-write" : "proxy-api-read";
      const rl = await applyRateLimit(req, scope, limit, 60, ip);
      if (!rl.allowed) {
        const meta = resolveApiServiceName(path);
        const retryAfter = rl.headers["Retry-After"] || "60";
        return new NextResponse(
          JSON.stringify({
            error: `Rate limit reached on ${meta.service} (${path}): limit ${limit} requests/minute exceeded. Wait ~${retryAfter}s before retrying.`,
            code: "RATE_LIMIT_REACHED",
            service: meta.service,
            item: meta.item,
            limit,
            retryAfterSeconds: Number(retryAfter),
          }),
          {
            status: 429,
            headers: { "Content-Type": "application/json", ...rl.headers },
          },
        );
      }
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
