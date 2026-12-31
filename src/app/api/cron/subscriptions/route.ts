import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { processSubscriptionLifecycle } from "@/lib/billing-engine";

function timingSafeSecretMatch(expected: string, provided: string): boolean {
  const a = Buffer.from(expected, "utf-8");
  const b = Buffer.from(provided, "utf-8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function authorizeCron(req: NextRequest): { ok: true } | { ok: false; response: NextResponse } {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "CRON_SECRET is not configured" },
        { status: 503 },
      ),
    };
  }

  const authHeader = req.headers.get("authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : "";

  if (!token || !timingSafeSecretMatch(cronSecret, token)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  return { ok: true };
}

export async function GET(req: NextRequest) {
  const gate = authorizeCron(req);
  if (!gate.ok) return gate.response;

  const summary = await processSubscriptionLifecycle();
  return NextResponse.json({ ok: true, ...summary });
}

export async function POST(req: NextRequest) {
  const gate = authorizeCron(req);
  if (!gate.ok) return gate.response;

  const summary = await processSubscriptionLifecycle();
  return NextResponse.json({ ok: true, ...summary });
}
