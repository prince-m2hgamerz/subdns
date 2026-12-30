import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getUserId } from "@/lib/get-user-id";
import { verifyPayment } from "@/lib/cashfree";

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
      return NextResponse.json({ success: true, plan: sub.plan, status: "ACTIVE" });
    }

    const payment = await verifyPayment(orderId);
    const paidAmount = Number(payment.payment_amount ?? 0);
    const isSuccess =
      payment.order_status === "SUCCESS" && paidAmount >= Number(sub.order_amount ?? 0);

    if (isSuccess) {
      await supabase
        .from("subscriptions")
        .update({
          status: "ACTIVE",
          paid_at: new Date().toISOString(),
        })
        .eq("order_id", orderId);

      await supabase
        .from("users")
        .update({ plan: sub.plan })
        .eq("id", userId);
    }

    return NextResponse.json({
      success: isSuccess,
      plan: sub.plan,
      status: isSuccess ? "ACTIVE" : "FAILED",
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Verification failed";
    console.error("Verify payment error:", message);
    return NextResponse.json(
      { error: message },
      { status: 500 }
    );
  }
}
