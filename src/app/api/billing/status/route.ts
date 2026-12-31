import { NextRequest, NextResponse } from "next/server";
import { getUserId } from "@/lib/get-user-id";
import { getUserBillingSummary } from "@/lib/billing-engine";
import { getLivePlan } from "@/lib/plans-server";

export async function GET(req: NextRequest) {
  const userId = await getUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const summary = await getUserBillingSummary(userId);
  const plan = await getLivePlan(summary.currentPlan);

  return NextResponse.json({
    ...summary,
    planDetails: plan,
  });
}
