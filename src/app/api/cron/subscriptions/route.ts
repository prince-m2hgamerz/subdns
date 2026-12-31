import { NextRequest, NextResponse } from "next/server";
import { processSubscriptionLifecycle } from "@/lib/billing-engine";
import { requireAdmin } from "@/lib/admin-auth-guard";

async function isAuthorizedCron(req: NextRequest): Promise<{ ok: boolean; response?: NextResponse }> {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.get("authorization") || "";
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    return { ok: true };
  }

  const adminAuth = await requireAdmin();
  if (adminAuth.allowed) {
    return { ok: true };
  }

  return { ok: false, response: adminAuth.response };
}

export async function GET(req: NextRequest) {
  const gate = await isAuthorizedCron(req);
  if (!gate.ok) return gate.response!;

  const summary = await processSubscriptionLifecycle();
  return NextResponse.json({ ok: true, ...summary });
}

export async function POST(req: NextRequest) {
  const gate = await isAuthorizedCron(req);
  if (!gate.ok) return gate.response!;

  const summary = await processSubscriptionLifecycle();
  return NextResponse.json({ ok: true, ...summary });
}
