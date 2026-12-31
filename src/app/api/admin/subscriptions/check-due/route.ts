import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth-guard";
import { processSubscriptionLifecycle } from "@/lib/billing-engine";

export async function POST() {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const summary = await processSubscriptionLifecycle();
  return NextResponse.json(summary);
}
