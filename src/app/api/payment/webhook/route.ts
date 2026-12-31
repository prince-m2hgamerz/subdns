import { NextResponse } from "next/server";
import { verifyWebhookSignature } from "@/lib/cashfree";
import {
  activateSubscriptionOrder,
  handleFailedSubscriptionPayment,
} from "@/lib/billing-engine";

const WEBHOOK_BODY_LIMIT = 1024 * 100;
const processedIds = new Set<string>();
setInterval(() => processedIds.clear(), 300_000);

const allowedIps = (process.env.CASHFREE_WEBHOOK_IPS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

function isAllowedIp(req: Request): boolean {
  if (allowedIps.length === 0) return true;
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "";
  return allowedIps.includes(ip);
}

export async function POST(req: Request) {
  try {
    if (!isAllowedIp(req)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const eventId = req.headers.get("x-webhook-id") || "";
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
      if (processedIds.has(eventId)) {
        return NextResponse.json({ success: true });
      }
      processedIds.add(eventId);
    }

    const payload = JSON.parse(body);
    const orderId = payload?.data?.order?.order_id;
    const orderStatus = String(payload?.data?.order?.order_status || "").toUpperCase();
    const paymentStatus = String(payload?.data?.payment?.payment_status || "").toUpperCase();
    const paidAmount = payload?.data?.order?.order_amount;
    const paymentMessage = payload?.data?.payment?.payment_message;

    if (!orderId) {
      return NextResponse.json({ error: "Missing order_id" }, { status: 400 });
    }

    if (orderStatus === "PAID" || paymentStatus === "SUCCESS") {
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

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Webhook processing failed";
    console.error("Payment webhook error:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
