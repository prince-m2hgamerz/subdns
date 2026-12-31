import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { requireAdmin } from "@/lib/admin-auth-guard";
import { notify } from "@/lib/notifications";

const DAY_MS = 24 * 60 * 60 * 1000;
const SUBSCRIPTION_TERM_DAYS = 30;
const DUE_WINDOW_DAYS = 3;

export async function POST() {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const { data: activeSubs, error } = await supabase
    .from("subscriptions")
    .select("id, user_id, plan, paid_at, status")
    .eq("status", "ACTIVE");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const now = Date.now();
  let remindersSent = 0;
  let expiredDowngraded = 0;

  for (const sub of activeSubs ?? []) {
    if (!sub.paid_at) continue;
    const paidMs = new Date(sub.paid_at).getTime();
    const expiresMs = paidMs + SUBSCRIPTION_TERM_DAYS * DAY_MS;
    const msRemaining = expiresMs - now;

    if (msRemaining <= 0) {
      await supabase
        .from("subscriptions")
        .update({ status: "EXPIRED" })
        .eq("id", sub.id);
      await supabase
        .from("users")
        .update({ plan: "BRONZE" })
        .eq("id", sub.user_id);

      try {
        await notify(sub.user_id, "plan_changed", {
          oldPlan: sub.plan,
          plan: "BRONZE",
        });
      } catch {}
      expiredDowngraded += 1;
    } else if (msRemaining <= DUE_WINDOW_DAYS * DAY_MS) {
      const daysRemaining = Math.max(1, Math.ceil(msRemaining / DAY_MS));
      try {
        await notify(sub.user_id, "subscription_due", {
          plan: sub.plan,
          dueDate: new Date(expiresMs).toDateString(),
          daysRemaining,
        });
        remindersSent += 1;
      } catch {}
    }
  }

  return NextResponse.json({
    scanned: (activeSubs ?? []).length,
    remindersSent,
    expiredDowngraded,
  });
}
