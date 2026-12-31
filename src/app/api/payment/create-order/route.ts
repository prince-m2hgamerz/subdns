import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getUserId } from "@/lib/get-user-id";
import { createOrder } from "@/lib/cashfree";
import { getSettings } from "@/lib/settings-store";
import { PLANS, type PlanId } from "@/lib/plans";
import { getLivePlan } from "@/lib/plans-server";

export async function POST(req: NextRequest) {
  try {
    const userId = await getUserId(req);
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { planId } = await req.json();
    const upperPlanId = typeof planId === "string" ? planId.toUpperCase() : "";
    if (!["BRONZE", "SILVER", "GOLD"].includes(upperPlanId)) {
      return NextResponse.json({ error: "Invalid plan" }, { status: 400 });
    }
    const plan = await getLivePlan(upperPlanId);
    if (!plan || plan.price <= 0) {
      return NextResponse.json({ error: "Invalid plan" }, { status: 400 });
    }

    const { data: user } = await supabase
      .from("users")
      .select("plan, email, name")
      .eq("id", userId)
      .single();

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const currentPlan = PLANS[(user.plan || "BRONZE").toUpperCase() as PlanId] ?? PLANS.BRONZE;
    if (currentPlan.priority >= plan.priority) {
      return NextResponse.json(
        { error: "You already have this plan or a higher plan" },
        { status: 400 }
      );
    }

    const orderId = `ORD-${Date.now()}-${userId.slice(0, 8)}`;

    const { error: insertErr } = await supabase.from("subscriptions").insert({
      order_id: orderId,
      user_id: userId,
      plan: plan.id,
      order_amount: plan.price,
      status: "PENDING",
    });

    if (insertErr) {
      console.error("Failed to insert subscription:", insertErr);
      return NextResponse.json(
        { error: "Failed to initiate subscription" },
        { status: 500 }
      );
    }

    const order = await createOrder({
      orderId,
      amount: plan.price,
      customerId: userId,
      customerEmail: user.email,
    });

    await supabase
      .from("subscriptions")
      .update({ payment_session_id: order.payment_session_id })
      .eq("order_id", orderId);

    const settings = await getSettings();
    const mode = settings.payment_mode === "test" ? "sandbox" : "production";

    return NextResponse.json({
      success: true,
      payment_session_id: order.payment_session_id,
      order_id: orderId,
      amount: plan.price,
      mode,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to create order";
    console.error("Create order error:", message);
    return NextResponse.json(
      { error: message },
      { status: 500 }
    );
  }
}
