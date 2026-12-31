import { NextResponse } from "next/server";
import { getLivePlans } from "@/lib/plans-server";

export const dynamic = "force-dynamic";

export async function GET() {
  const plans = await getLivePlans();
  return NextResponse.json({ plans });
}
