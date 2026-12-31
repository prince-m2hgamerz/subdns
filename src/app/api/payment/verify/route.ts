import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getUserId } from "@/lib/get-user-id";
import { verifyPayment } from "@/lib/cashfree";
import {
  activateSubscriptionOrder,
  handleFailedSubscriptionPayment,
} from "@/lib/billing-engine";

export async function GET(req: NextRequest) {
  try {
    const userId = await getUserId(req);
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const orderId = searchParams.get("order_id");
    if (!orderId) {
      return NextResponse.json({ error: "Missing order_id" }, { status: 400 });
    }

    const { data: sub } = await supabase
      .from("subscriptions")
      .select("*")
      .eq("order_id", orderId)
      .eq("user_id", userId)
      .single();

    if (!sub) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    if (sub.status === "ACTIVE") {
      return NextResponse.json({
        success: true,
        plan: sub.plan,
        status: "ACTIVE",
        expiresAt: sub.expires_at ?? null,
      });
    }

    const payment = await verifyPayment(orderId);
    const paidAmount = Number(payment.payment_amount ?? 0);
    const statusUpper = String(payment.order_status || "").toUpperCase();
    const isSuccess =
      (statusUpper === "SUCCESS" || statusUpper === "PAID") &&
      paidAmount >= Number(sub.order_amount ?? 0);

    if (isSuccess) {
      const activation = await activateSubscriptionOrder(orderId, paidAmount);
      return NextResponse.json({
        success: true,
        plan: activation.plan,
        status: "ACTIVE",
        expiresAt: activation.expiresAt ?? null,
      });
    }

    if (["FAILED", "USER_DROPPED", "CANCELLED", "VOID", "EXPIRED"].includes(statusUpper)) {
      await handleFailedSubscriptionPayment(orderId, `Cashfree status: ${statusUpper}`);
      return NextResponse.json({
        success: false,
        plan: sub.plan,
        status: "FAILED",
      });
    }

    return NextResponse.json({
      success: false,
      plan: sub.plan,
      status: sub.status || "PENDING",
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Verification failed";
    console.error("Verify payment error:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
