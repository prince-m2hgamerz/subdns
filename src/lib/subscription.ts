import { supabase } from "./supabase";
import { notify } from "./notifications";
import { logActivity } from "./activity";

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
  created_at: string;
}

const BILLING_PERIOD_MS = 30 * 24 * 60 * 60 * 1000;
const DUE_REMINDER_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

async function expireSubscription(userId: string, sub: Subscription): Promise<void> {
  const { data: updated } = await supabase
    .from("subscriptions")
    .update({ status: "EXPIRED" })
    .eq("id", sub.id)
    .neq("status", "EXPIRED")
    .select("id")
    .maybeSingle();

  await supabase
    .from("users")
    .update({ plan: "BRONZE" })
    .eq("id", userId);

  if (updated) {
    try {
      await notify(userId, "plan_changed", { oldPlan: sub.plan, plan: "BRONZE" });
    } catch {
      // Never block subscription checks if notifications fail
    }
  }
}

async function maybeNotifySubscriptionDue(userId: string, sub: Subscription, expiresAt: Date): Promise<void> {
  const msRemaining = expiresAt.getTime() - Date.now();
  if (msRemaining <= 0 || msRemaining > DUE_REMINDER_WINDOW_MS) return;

  const cutoff = new Date(Date.now() - DUE_REMINDER_WINDOW_MS).toISOString();
  const { data: recent } = await supabase
    .from("activities")
    .select("id")
    .eq("user_id", userId)
    .eq("type", "SUBSCRIPTION_DUE_NOTIFIED")
    .gte("created_at", cutoff)
    .limit(1)
    .maybeSingle();

  if (recent) return;

  const daysRemaining = Math.max(1, Math.ceil(msRemaining / (24 * 60 * 60 * 1000)));
  const dueDate = expiresAt.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  await logActivity({
    userId,
    type: "SUBSCRIPTION_DUE_NOTIFIED",
    description: `Renewal reminder due ${dueDate} for ${sub.plan}`,
    metadata: { subscriptionId: sub.id, plan: sub.plan, dueDate, daysRemaining },
  });

  try {
    await notify(userId, "subscription_due", {
      plan: sub.plan,
      dueDate,
      daysRemaining,
    });
  } catch {
    // Ignore notification errors
  }
}

export async function getActiveSubscription(userId: string): Promise<Subscription | null> {
  const { data } = await supabase
    .from("subscriptions")
    .select("*")
    .eq("user_id", userId)
    .eq("status", "ACTIVE")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return data as Subscription | null;
}

export async function isSubscriptionActive(userId: string): Promise<boolean> {
  const sub = await getActiveSubscription(userId);
  if (!sub) return false;
  if (!sub.paid_at) return false;

  const paidAt = new Date(sub.paid_at);
  const expiresAt = new Date(paidAt.getTime() + BILLING_PERIOD_MS);

  if (new Date() > expiresAt) {
    await expireSubscription(userId, sub);
    return false;
  }

  await maybeNotifySubscriptionDue(userId, sub, expiresAt);
  return true;
}

export async function checkPlanAccess(userId: string, requiredPlan: string): Promise<{ ok: boolean; error?: string }> {
  const { data: user } = await supabase
    .from("users")
    .select("plan")
    .eq("id", userId)
    .single();

  if (!user) return { ok: false, error: "User not found" };

  const planPriority: Record<string, number> = { BRONZE: 0, SILVER: 1, GOLD: 2 };
  const userPriority = planPriority[user.plan] ?? 0;
  const requiredPriority = planPriority[requiredPlan] ?? 0;

  if (userPriority >= requiredPriority) {
    if (user.plan !== "BRONZE") {
      const sub = await getActiveSubscription(userId);
      if (!sub) {
        await supabase
          .from("users")
          .update({ plan: "BRONZE" })
          .eq("id", userId);
        return { ok: false, error: "Your subscription has expired. Please purchase a new plan." };
      }

      if (sub.paid_at) {
        const paidAt = new Date(sub.paid_at);
        const expiresAt = new Date(paidAt.getTime() + BILLING_PERIOD_MS);
        if (new Date() > expiresAt) {
          await expireSubscription(userId, sub);
          return { ok: false, error: "Your subscription has expired. Please purchase a new plan." };
        }
        await maybeNotifySubscriptionDue(userId, sub, expiresAt);
      }
    }

    return { ok: true };
  }

  return { ok: false, error: "Please upgrade your plan to access this feature." };
}
