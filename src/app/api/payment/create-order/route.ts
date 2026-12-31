import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getUserId } from "@/lib/get-user-id";
import { createOrder } from "@/lib/cashfree";
import { getSettings } from "@/lib/settings-store";
import { getLivePlan } from "@/lib/plans-server";
import { getEffectiveUserPlan } from "@/lib/subscription";
import { applyRateLimit } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  try {
    const userId = await getUserId(req);
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const orderRl = await applyRateLimit(req, "payment-create-order", 10, 600, userId);
    if (!orderRl.allowed) {
      return NextResponse.json(
        { error: "Too many checkout requests. Please wait before trying again." },
        { status: 429, headers: orderRl.headers },
      );
    }

    const body = (await req.json().catch(() => null)) as {
      planId?: string;
      retryOrderId?: string;
    } | null;

    const upperPlanId = typeof body?.planId === "string" ? body.planId.trim().toUpperCase() : "";
    if (!["SILVER", "GOLD"].includes(upperPlanId)) {
      return NextResponse.json({ error: "Invalid paid plan selected" }, { status: 400 });
    }

    const plan = await getLivePlan(upperPlanId);
    if (!plan || plan.price <= 0) {
      return NextResponse.json({ error: "Invalid plan price configuration" }, { status: 400 });
    }

    const { data: user } = await supabase
      .from("users")
      .select("email, name, phone")
      .eq("id", userId)
      .single();

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // Enforce strict server-side active plan state before creating checkout order
    const effective = await getEffectiveUserPlan(userId);
    if (effective.plan.priority > plan.priority) {
      return NextResponse.json(
        { error: "You already have a higher active plan. Contact support to downgrade." },
        { status: 400 },
      );
    }

    // If retrying a failed/pending order, verify it belongs to user and mark superseded
    if (body?.retryOrderId) {
      const { data: oldOrder } = await supabase
        .from("subscriptions")
        .select("id, status")
        .eq("order_id", body.retryOrderId)
        .eq("user_id", userId)
        .maybeSingle();

      if (oldOrder && oldOrder.status === "PENDING") {
        await supabase
          .from("subscriptions")
          .update({
            status: "CANCELLED",
            failure_reason: "Superseded by retry checkout",
            updated_at: new Date().toISOString(),
          })
          .eq("id", oldOrder.id);
      }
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
        { error: "Failed to initiate subscription order" },
        { status: 500 },
      );
    }

    const order = await createOrder({
      orderId,
      amount: plan.price,
      customerId: userId,
      customerEmail: user.email,
      customerPhone: user.phone || undefined,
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
      isRenewal: effective.isPaidActive && effective.plan.id === plan.id,
      mode,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to create order";
    console.error("Create order error:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
