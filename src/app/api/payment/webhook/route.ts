import { NextResponse } from "next/server";
import { verifyWebhookSignature } from "@/lib/cashfree";
import { supabase } from "@/lib/supabase";
import { getCached, setCache } from "@/lib/redis";
import { getTrustedClientIp } from "@/lib/rate-limit";
import {
  activateSubscriptionOrder,
  handleFailedSubscriptionPayment,
} from "@/lib/billing-engine";

const WEBHOOK_BODY_LIMIT = 1024 * 100;
const EVENT_REPLAY_TTL_SECONDS = 86_400; // 24 hours

const allowedIps = (process.env.CASHFREE_WEBHOOK_IPS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

function isAllowedIp(req: Request): boolean {
  if (allowedIps.length === 0) return true;
  const ip = getTrustedClientIp(req.headers);
  return allowedIps.includes(ip);
}

export async function POST(req: Request) {
  try {
    if (!isAllowedIp(req)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const eventId = (
      req.headers.get("x-webhook-id") ||
      req.headers.get("x-idempotency-key") ||
      ""
    ).trim();
    const body = await req.text();
    if (body.length > WEBHOOK_BODY_LIMIT) {
      return NextResponse.json({ error: "Payload too large" }, { status: 413 });
    }

    const signature = req.headers.get("x-webhook-signature") || "";
    const timestamp = req.headers.get("x-webhook-timestamp") || "";

    const isValid = await verifyWebhookSignature(signature, timestamp, body);
    if (!isValid) {
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
    }

    if (eventId) {
      const replayKey = `cashfree_webhook_evt:${eventId}`;
      const alreadyProcessed = await getCached<boolean>(replayKey);
      if (alreadyProcessed) {
        return NextResponse.json({ success: true, deduplicated: true });
      }
    }

    const payload = JSON.parse(body);
    const orderId = payload?.data?.order?.order_id;
    const orderCurrency = String(payload?.data?.order?.order_currency || "INR").toUpperCase();
    const orderStatus = String(payload?.data?.order?.order_status || "").toUpperCase();
    const paymentStatus = String(payload?.data?.payment?.payment_status || "").toUpperCase();
    const rawAmount = payload?.data?.payment?.payment_amount ?? payload?.data?.order?.order_amount;
    const paidAmount = Number(rawAmount);
    const paymentMessage = payload?.data?.payment?.payment_message;

    if (!orderId || typeof orderId !== "string") {
      return NextResponse.json({ error: "Missing order_id" }, { status: 400 });
    }

    const { data: orderRecord } = await supabase
      .from("subscriptions")
      .select("id, order_amount, status, plan, user_id")
      .eq("order_id", orderId)
      .maybeSingle();

    if (!orderRecord) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    if (orderStatus === "PAID" || paymentStatus === "SUCCESS") {
      const expectedAmount = Number(orderRecord.order_amount ?? 0);
      if (
        orderCurrency !== "INR" ||
        !Number.isFinite(paidAmount) ||
        expectedAmount <= 0 ||
        paidAmount < expectedAmount
      ) {
        await handleFailedSubscriptionPayment(
          orderId,
          `Payment validation mismatch (currency=${orderCurrency}, paid=${paidAmount}, expected=${expectedAmount})`,
        );
        return NextResponse.json(
          { error: "Payment amount or currency mismatch" },
          { status: 400 },
        );
      }
      await activateSubscriptionOrder(orderId, paidAmount);
    } else if (
      ["FAILED", "USER_DROPPED", "CANCELLED", "EXPIRED"].includes(orderStatus) ||
      ["FAILED", "USER_DROPPED", "CANCELLED"].includes(paymentStatus)
    ) {
      const reason =
        typeof paymentMessage === "string" && paymentMessage.trim()
          ? paymentMessage.trim()
          : `Payment status: ${paymentStatus || orderStatus}`;
      await handleFailedSubscriptionPayment(orderId, reason);
    }

    // Record event replay key only after DB processing succeeds so failed attempts can be retried
    if (eventId) {
      await setCache(`cashfree_webhook_evt:${eventId}`, true, EVENT_REPLAY_TTL_SECONDS);
    }

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Webhook processing failed";
    console.error("Payment webhook error:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
