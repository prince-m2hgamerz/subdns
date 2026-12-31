import { supabase } from "./supabase";
import { notify } from "./notifications";
import { logActivity } from "./activity";
import { getLivePlan } from "./plans-server";
import type { PlanId } from "./plans";

export type SubscriptionStatus = "PENDING" | "ACTIVE" | "FAILED" | "CANCELLED" | "EXPIRED";

export interface Subscription {
  id: string;
  user_id: string;
  plan: string;
  order_id: string;
  order_amount: number;
  payment_session_id: string | null;
  paid_amount: number | null;
  status: SubscriptionStatus;
  paid_at: string | null;
  expires_at?: string | null;
  due_notified_at?: string | null;
  overdue_notified_at?: string | null;
  failed_notified_at?: string | null;
  failure_reason?: string | null;
  created_at: string;
  updated_at?: string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const BILLING_TERM_DAYS = 30;
export const BILLING_PERIOD_MS = BILLING_TERM_DAYS * DAY_MS;
export const DUE_REMINDER_WINDOW_MS = 3 * DAY_MS;
const STALE_PENDING_ORDER_MS = 24 * 60 * 60 * 1000;

const baseUrl = (
  process.env.NEXT_PUBLIC_BASE_URL ||
  process.env.NEXT_PUBLIC_APP_URL ||
  "https://subdns.m2hio.in"
).replace(/\/+$/, "");

export function getSubscriptionExpiry(sub: Pick<Subscription, "paid_at" | "expires_at" | "created_at">): Date | null {
  if (sub.expires_at) {
    const d = new Date(sub.expires_at);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const anchor = sub.paid_at;
  if (!anchor) return null;
  const d = new Date(anchor);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + BILLING_PERIOD_MS);
}

export function isSubscriptionRowExpired(sub: Pick<Subscription, "paid_at" | "expires_at" | "created_at">, nowMs = Date.now()): boolean {
  const expiresAt = getSubscriptionExpiry(sub);
  if (!expiresAt) return true;
  return nowMs > expiresAt.getTime();
}

export function buildPayNowUrl(planId: string, retryOrderId?: string | null): string {
  const qs = new URLSearchParams({
    plan: (planId || "SILVER").toUpperCase(),
    pay_now: "1",
  });
  if (retryOrderId) qs.set("retry", retryOrderId);
  return `${baseUrl}/dashboard/upgrade?${qs.toString()}`;
}

export function buildUpgradePath(planId: string, retryOrderId?: string | null): string {
  const qs = new URLSearchParams({
    plan: (planId || "SILVER").toUpperCase(),
    pay_now: "1",
  });
  if (retryOrderId) qs.set("retry", retryOrderId);
  return `/dashboard/upgrade?${qs.toString()}`;
}

async function hasAnotherValidActiveSubscription(userId: string, excludeId: string): Promise<boolean> {
  const { data: others } = await supabase
    .from("subscriptions")
    .select("id, paid_at, expires_at, created_at")
    .eq("user_id", userId)
    .eq("status", "ACTIVE")
    .neq("id", excludeId);

  const nowMs = Date.now();
  return (others ?? []).some((row) => !isSubscriptionRowExpired(row as Subscription, nowMs));
}

export async function expireSingleSubscription(
  sub: Subscription,
  notifyOverdue = true,
): Promise<{ expiredNow: boolean; overdueEmailSent: boolean }> {
  const nowIso = new Date().toISOString();
  const { data: updated } = await supabase
    .from("subscriptions")
    .update({ status: "EXPIRED", updated_at: nowIso })
    .eq("id", sub.id)
    .eq("status", "ACTIVE")
    .select("id")
    .maybeSingle();

  if (!updated) {
    return { expiredNow: false, overdueEmailSent: false };
  }

  const stillActive = await hasAnotherValidActiveSubscription(sub.user_id, sub.id);
  if (!stillActive) {
    await supabase.from("users").update({ plan: "BRONZE" }).eq("id", sub.user_id);

    await logActivity({
      userId: sub.user_id,
      type: "SUBSCRIPTION_EXPIRED",
      description: `${sub.plan} subscription expired (order ${sub.order_id})`,
      metadata: { subscriptionId: sub.id, orderId: sub.order_id, oldPlan: sub.plan },
    });

    try {
      await notify(sub.user_id, "plan_changed", {
        oldPlan: sub.plan,
        plan: "BRONZE",
        orderId: sub.order_id,
      });
    } catch {
      // Ignore secondary notification failure
    }
  }

  let overdueEmailSent = false;
  if (notifyOverdue && !stillActive) {
    const { data: claimedOverdue } = await supabase
      .from("subscriptions")
      .update({ overdue_notified_at: nowIso })
      .eq("id", sub.id)
      .is("overdue_notified_at", null)
      .select("id")
      .maybeSingle();

    if (claimedOverdue) {
      const livePlan = await getLivePlan(sub.plan);
      const expiredAt = getSubscriptionExpiry(sub);
      const expiredStr = expiredAt
        ? expiredAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
        : "Today";

      await logActivity({
        userId: sub.user_id,
        type: "SUBSCRIPTION_OVERDUE_NOTIFIED",
        description: `Sent overdue notice for expired ${sub.plan} plan`,
        metadata: { subscriptionId: sub.id, orderId: sub.order_id, plan: sub.plan, expiredAt: expiredStr },
      });

      try {
        await notify(sub.user_id, "subscription_overdue", {
          plan: sub.plan,
          orderId: sub.order_id,
          amount: livePlan.priceDisplay,
          expiredAt: expiredStr,
          payNowUrl: buildPayNowUrl(sub.plan),
        });
        overdueEmailSent = true;
      } catch {
        // Never fail lifecycle sweep on transport error
      }
    }
  }

  return { expiredNow: true, overdueEmailSent };
}

export async function maybeNotifyDueSubscription(sub: Subscription): Promise<boolean> {
  const expiresAt = getSubscriptionExpiry(sub);
  if (!expiresAt) return false;
  const msRemaining = expiresAt.getTime() - Date.now();
  if (msRemaining <= 0 || msRemaining > DUE_REMINDER_WINDOW_MS) return false;

  const nowIso = new Date().toISOString();
  const { data: claimedDue } = await supabase
    .from("subscriptions")
    .update({ due_notified_at: nowIso })
    .eq("id", sub.id)
    .is("due_notified_at", null)
    .select("id")
    .maybeSingle();

  if (!claimedDue) return false;

  const livePlan = await getLivePlan(sub.plan);
  const daysRemaining = Math.max(1, Math.ceil(msRemaining / DAY_MS));
  const dueDate = expiresAt.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  await logActivity({
    userId: sub.user_id,
    type: "SUBSCRIPTION_DUE_NOTIFIED",
    description: `Renewal payment due ${dueDate} for ${sub.plan}`,
    metadata: { subscriptionId: sub.id, plan: sub.plan, dueDate, daysRemaining },
  });

  try {
    await notify(sub.user_id, "subscription_due", {
      plan: sub.plan,
      amount: livePlan.priceDisplay,
      dueDate,
      daysRemaining,
      payNowUrl: buildPayNowUrl(sub.plan),
    });
    return true;
  } catch {
    return false;
  }
}

export async function activateSubscriptionOrder(
  orderId: string,
  paidAmount?: number | null,
): Promise<{ activated: boolean; plan: string; userId?: string; expiresAt?: string }> {
  const { data: sub } = await supabase
    .from("subscriptions")
    .select("*")
    .eq("order_id", orderId)
    .maybeSingle();

  if (!sub) return { activated: false, plan: "BRONZE" };
  if (
    paidAmount !== undefined &&
    paidAmount !== null &&
    Number.isFinite(Number(paidAmount)) &&
    Number(sub.order_amount ?? 0) > 0 &&
    Number(paidAmount) < Number(sub.order_amount)
  ) {
    return { activated: false, plan: "BRONZE", userId: sub.user_id };
  }
  if (sub.status === "ACTIVE") {
    const existingExp = getSubscriptionExpiry(sub as Subscription);
    return {
      activated: false,
      plan: sub.plan,
      userId: sub.user_id,
      expiresAt: existingExp?.toISOString(),
    };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Check if renewing on top of an existing valid active subscription for the same tier
  const { data: priorActiveRows } = await supabase
    .from("subscriptions")
    .select("id, plan, paid_at, expires_at, created_at")
    .eq("user_id", sub.user_id)
    .eq("status", "ACTIVE")
    .neq("order_id", orderId);

  let expiryMs = nowMs + BILLING_PERIOD_MS;
  for (const prev of priorActiveRows ?? []) {
    const prevExp = getSubscriptionExpiry(prev as Subscription);
    if (prevExp && prevExp.getTime() > nowMs && prev.plan === sub.plan) {
      expiryMs = Math.max(expiryMs, prevExp.getTime() + BILLING_PERIOD_MS);
    }
    // Mark superseded active rows as EXPIRED quietly without overdue email
    await supabase
      .from("subscriptions")
      .update({ status: "EXPIRED", updated_at: nowIso })
      .eq("id", prev.id);
  }

  const expiresAtIso = new Date(expiryMs).toISOString();
  const { data: activatedRow } = await supabase
    .from("subscriptions")
    .update({
      status: "ACTIVE",
      paid_at: nowIso,
      expires_at: expiresAtIso,
      paid_amount: paidAmount ?? sub.order_amount,
      failure_reason: null,
      updated_at: nowIso,
    })
    .eq("order_id", orderId)
    .neq("status", "ACTIVE")
    .select("id")
    .maybeSingle();

  if (!activatedRow) {
    return { activated: false, plan: sub.plan, userId: sub.user_id };
  }

  const { data: prevUser } = await supabase
    .from("users")
    .select("plan")
    .eq("id", sub.user_id)
    .maybeSingle();

  await supabase.from("users").update({ plan: sub.plan }).eq("id", sub.user_id);

  await logActivity({
    userId: sub.user_id,
    type: "SUBSCRIPTION_ACTIVATED",
    description: `Activated ${sub.plan} plan (order ${orderId})`,
    metadata: {
      orderId,
      plan: sub.plan,
      paidAmount: paidAmount ?? sub.order_amount,
      expiresAt: expiresAtIso,
    },
  });

  try {
    await notify(sub.user_id, "plan_changed", {
      oldPlan: prevUser?.plan ?? "BRONZE",
      plan: sub.plan,
      orderId,
    });
  } catch {
    // Ignore mail errors after activation
  }

  return {
    activated: true,
    plan: sub.plan,
    userId: sub.user_id,
    expiresAt: expiresAtIso,
  };
}

export async function handleFailedSubscriptionPayment(
  orderId: string,
  reason = "Payment did not complete",
): Promise<boolean> {
  const { data: sub } = await supabase
    .from("subscriptions")
    .select("*")
    .eq("order_id", orderId)
    .maybeSingle();

  if (!sub || sub.status === "ACTIVE" || sub.status === "CANCELLED") {
    return false;
  }

  const nowIso = new Date().toISOString();
  const { data: updated } = await supabase
    .from("subscriptions")
    .update({
      status: "FAILED",
      failure_reason: reason,
      updated_at: nowIso,
    })
    .eq("order_id", orderId)
    .neq("status", "ACTIVE")
    .select("id")
    .maybeSingle();

  if (!updated) return false;

  const { data: claimedFail } = await supabase
    .from("subscriptions")
    .update({ failed_notified_at: nowIso })
    .eq("order_id", orderId)
    .is("failed_notified_at", null)
    .select("id")
    .maybeSingle();

  await logActivity({
    userId: sub.user_id,
    type: "SUBSCRIPTION_FAILED",
    description: `Payment failed for ${sub.plan} order ${orderId}: ${reason}`,
    metadata: { orderId, plan: sub.plan, reason, amount: sub.order_amount },
  });

  if (claimedFail) {
    const livePlan = await getLivePlan(sub.plan);
    try {
      await notify(sub.user_id, "payment_failed", {
        plan: sub.plan,
        orderId,
        amount: livePlan.price > 0 ? livePlan.priceDisplay : `₹${sub.order_amount}`,
        reason,
        payNowUrl: buildPayNowUrl(sub.plan, orderId),
      });
    } catch {
      // Ignore notification error
    }
  }

  return true;
}

const PENDING_SWEEP_TTL_MS = 60_000;
const recentPendingSweepByUser = new Map<string, number>();

export async function expireStaleSubscriptionsForUser(
  userId: string,
  options?: { forcePendingCheck?: boolean },
): Promise<Subscription | null> {
  const nowMs = Date.now();
  const lastPendingAt = recentPendingSweepByUser.get(userId) ?? 0;
  const shouldCheckPending =
    options?.forcePendingCheck || nowMs - lastPendingAt >= PENDING_SWEEP_TTL_MS;

  const staleCutoff = new Date(nowMs - STALE_PENDING_ORDER_MS).toISOString();

  const [{ data: activeSubs }, pendingRes] = await Promise.all([
    supabase
      .from("subscriptions")
      .select("*")
      .eq("user_id", userId)
      .eq("status", "ACTIVE")
      .order("created_at", { ascending: false }),
    shouldCheckPending
      ? supabase
          .from("subscriptions")
          .select("order_id")
          .eq("user_id", userId)
          .eq("status", "PENDING")
          .lt("created_at", staleCutoff)
      : Promise.resolve({ data: null }),
  ]);

  if (shouldCheckPending) {
    if (recentPendingSweepByUser.size > 1000) {
      recentPendingSweepByUser.clear();
    }
    recentPendingSweepByUser.set(userId, nowMs);
  }

  let latestValidActive: Subscription | null = null;

  for (const raw of activeSubs ?? []) {
    const sub = raw as Subscription;
    if (isSubscriptionRowExpired(sub, nowMs)) {
      await expireSingleSubscription(sub, true);
    } else {
      if (!latestValidActive) latestValidActive = sub;
      if (!sub.due_notified_at) {
        await maybeNotifyDueSubscription(sub);
      }
    }
  }

  for (const row of pendingRes.data ?? []) {
    await handleFailedSubscriptionPayment(row.order_id, "Checkout session timed out");
  }

  return latestValidActive;
}

export async function processSubscriptionLifecycle(): Promise<{
  scanned: number;
  remindersSent: number;
  expiredDowngraded: number;
  overdueNotified: number;
  failedNotified: number;
}> {
  const { data: activeSubs } = await supabase
    .from("subscriptions")
    .select("*")
    .eq("status", "ACTIVE");

  let remindersSent = 0;
  let expiredDowngraded = 0;
  let overdueNotified = 0;
  let failedNotified = 0;

  const nowMs = Date.now();

  for (const raw of activeSubs ?? []) {
    const sub = raw as Subscription;
    if (isSubscriptionRowExpired(sub, nowMs)) {
      const res = await expireSingleSubscription(sub, true);
      if (res.expiredNow) expiredDowngraded += 1;
      if (res.overdueEmailSent) overdueNotified += 1;
    } else {
      const sent = await maybeNotifyDueSubscription(sub);
      if (sent) remindersSent += 1;
    }
  }

  // Notify un-notified FAILED orders & abandon >24h PENDING checkouts
  const staleCutoff = new Date(nowMs - STALE_PENDING_ORDER_MS).toISOString();
  const { data: stalePending } = await supabase
    .from("subscriptions")
    .select("order_id")
    .eq("status", "PENDING")
    .lt("created_at", staleCutoff);

  for (const row of stalePending ?? []) {
    const ok = await handleFailedSubscriptionPayment(row.order_id, "Checkout session expired");
    if (ok) failedNotified += 1;
  }

  const { data: unnotifiedFailed } = await supabase
    .from("subscriptions")
    .select("*")
    .eq("status", "FAILED")
    .is("failed_notified_at", null);

  for (const raw of unnotifiedFailed ?? []) {
    const sub = raw as Subscription;
    const nowIso = new Date().toISOString();
    const { data: claimed } = await supabase
      .from("subscriptions")
      .update({ failed_notified_at: nowIso })
      .eq("id", sub.id)
      .is("failed_notified_at", null)
      .select("id")
      .maybeSingle();

    if (claimed) {
      const livePlan = await getLivePlan(sub.plan);
      try {
        await notify(sub.user_id, "payment_failed", {
          plan: sub.plan,
          orderId: sub.order_id,
          amount: livePlan.price > 0 ? livePlan.priceDisplay : `₹${sub.order_amount}`,
          reason: sub.failure_reason || "Payment did not complete",
          payNowUrl: buildPayNowUrl(sub.plan, sub.order_id),
        });
        failedNotified += 1;
      } catch {
        // Ignore error
      }
    }
  }

  return {
    scanned: (activeSubs ?? []).length,
    remindersSent,
    expiredDowngraded,
    overdueNotified,
    failedNotified,
  };
}

export interface UserBillingSummary {
  currentPlan: PlanId;
  activeSubscription: {
    id: string;
    orderId: string;
    plan: string;
    paidAt: string | null;
    expiresAt: string | null;
    daysRemaining: number | null;
    isDueSoon: boolean;
  } | null;
  actionRequired: {
    type: "OVERDUE" | "FAILED" | "DUE_SOON" | "PENDING";
    plan: PlanId;
    orderId?: string;
    title: string;
    description: string;
    payNowHref: string;
  } | null;
}

export async function getUserBillingSummary(userId: string): Promise<UserBillingSummary> {
  const [, { data: user }, { data: subs }] = await Promise.all([
    expireStaleSubscriptionsForUser(userId, { forcePendingCheck: true }),
    supabase.from("users").select("plan").eq("id", userId).single(),
    supabase
      .from("subscriptions")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(10),
  ]);

  const list = (subs ?? []) as Subscription[];
  const nowMs = Date.now();

  const activeSub = list.find(
    (s) => s.status === "ACTIVE" && !isSubscriptionRowExpired(s, nowMs),
  );

  let effectivePlan: PlanId = ((user?.plan || "BRONZE").toUpperCase() as PlanId);
  if (effectivePlan !== "BRONZE" && !activeSub) {
    await supabase.from("users").update({ plan: "BRONZE" }).eq("id", userId);
    effectivePlan = "BRONZE";
  }

  let activeInfo: UserBillingSummary["activeSubscription"] = null;
  if (activeSub) {
    const expiresAt = getSubscriptionExpiry(activeSub);
    const msLeft = expiresAt ? expiresAt.getTime() - nowMs : null;
    const daysRemaining = msLeft !== null ? Math.max(0, Math.ceil(msLeft / DAY_MS)) : null;
    const isDueSoon = msLeft !== null && msLeft > 0 && msLeft <= DUE_REMINDER_WINDOW_MS;
    activeInfo = {
      id: activeSub.id,
      orderId: activeSub.order_id,
      plan: activeSub.plan,
      paidAt: activeSub.paid_at,
      expiresAt: expiresAt ? expiresAt.toISOString() : null,
      daysRemaining,
      isDueSoon,
    };
  }

  let actionRequired: UserBillingSummary["actionRequired"] = null;

  if (activeInfo?.isDueSoon) {
    const targetPlan = ((activeInfo.plan || "SILVER").toUpperCase() as PlanId);
    actionRequired = {
      type: "DUE_SOON",
      plan: targetPlan,
      orderId: activeInfo.orderId,
      title: `Your ${targetPlan} renewal is due in ${activeInfo.daysRemaining} day(s)`,
      description: "Pay now to extend your subscription without interrupting higher quotas or custom domains.",
      payNowHref: buildUpgradePath(targetPlan),
    };
  } else if (!activeInfo) {
    const latest = list[0];
    if (latest) {
      const targetPlan = ((latest.plan || "SILVER").toUpperCase() as PlanId);
      if (latest.status === "EXPIRED") {
        actionRequired = {
          type: "OVERDUE",
          plan: targetPlan,
          orderId: latest.order_id,
          title: `Your ${targetPlan} subscription expired and is overdue`,
          description: "Your account is currently on Bronze limits. Pay now to reactivate your previous plan immediately.",
          payNowHref: buildUpgradePath(targetPlan),
        };
      } else if (latest.status === "FAILED") {
        actionRequired = {
          type: "FAILED",
          plan: targetPlan,
          orderId: latest.order_id,
          title: `Payment failed for your ${targetPlan} order (${latest.order_id})`,
          description: latest.failure_reason || "Your last payment attempt did not succeed. Retry now to upgrade your plan.",
          payNowHref: buildUpgradePath(targetPlan, latest.order_id),
        };
      } else if (latest.status === "PENDING") {
        actionRequired = {
          type: "PENDING",
          plan: targetPlan,
          orderId: latest.order_id,
          title: `Complete your pending ${targetPlan} checkout (${latest.order_id})`,
          description: "Your checkout order is awaiting payment completion.",
          payNowHref: buildUpgradePath(targetPlan, latest.order_id),
        };
      }
    }
  }

  return {
    currentPlan: effectivePlan,
    activeSubscription: activeInfo,
    actionRequired,
  };
}
