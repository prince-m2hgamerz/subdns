import { NextRequest, NextResponse } from "next/server";
import { getUserId } from "@/lib/get-user-id";
import { getEffectiveUserPlan } from "@/lib/subscription";
import { getDnsAnalytics } from "@/lib/analytics";

export async function GET(req: NextRequest) {
  const userId = await getUserId(req);
  if (!userId) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });

  const requestedDays = parseInt(req.nextUrl.searchParams.get("days") || "7", 10);
  const cleanDays = Number.isFinite(requestedDays) ? Math.min(Math.max(requestedDays, 1), 90) : 7;

  const effective = await getEffectiveUserPlan(userId);
  const maxDays = effective.plan.analyticsMaxDays;

  if (cleanDays > maxDays) {
    return NextResponse.json(
      {
        success: false,
        error: `Analytics lookback beyond ${maxDays} days requires a higher plan (current: ${effective.plan.name}).`,
        maxDays,
        plan: effective.plan.id,
      },
      { status: 403 },
    );
  }

  const data = await getDnsAnalytics(userId, cleanDays);
  return NextResponse.json({
    success: true,
    maxDays,
    plan: effective.plan.id,
    ...data,
  });
}
