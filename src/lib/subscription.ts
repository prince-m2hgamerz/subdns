import { supabase } from "./supabase";
import { PLANS, getPlan, planSupportsFeature, type Plan, type PlanFeature, type PlanId } from "./plans";
import { getLivePlan } from "./plans-server";
import {
  expireStaleSubscriptionsForUser,
  isSubscriptionRowExpired,
  type Subscription,
} from "./billing-engine";

export type { Subscription, SubscriptionStatus } from "./billing-engine";

async function queryLatestActiveRow(userId: string): Promise<Subscription | null> {
  const { data } = await supabase
    .from("subscriptions")
    .select("*")
    .eq("user_id", userId)
    .eq("status", "ACTIVE")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!data) return null;
  const sub = data as Subscription;
  if (isSubscriptionRowExpired(sub)) return null;
  return sub;
}

export async function getActiveSubscription(userId: string): Promise<Subscription | null> {
  await expireStaleSubscriptionsForUser(userId);
  return queryLatestActiveRow(userId);
}

export async function isSubscriptionActive(userId: string): Promise<boolean> {
  const sub = await getActiveSubscription(userId);
  return sub !== null;
}

export async function getEffectiveUserPlan(userId: string): Promise<{
  plan: Plan;
  planId: PlanId;
  activeSubscription: Subscription | null;
  isPaidActive: boolean;
}> {
  await expireStaleSubscriptionsForUser(userId);

  const { data: user } = await supabase
    .from("users")
    .select("plan")
    .eq("id", userId)
    .maybeSingle();

  const rawPlan = ((user?.plan || "BRONZE").toUpperCase() as PlanId);
  const sub = await queryLatestActiveRow(userId);

  if (rawPlan !== "BRONZE") {
    if (!sub) {
      await supabase.from("users").update({ plan: "BRONZE" }).eq("id", userId);
      const bronze = await getLivePlan("BRONZE");
      return {
        plan: bronze,
        planId: "BRONZE",
        activeSubscription: null,
        isPaidActive: false,
      };
    }

    const activePlan = await getLivePlan(sub.plan);
    if (activePlan.id !== rawPlan) {
      await supabase.from("users").update({ plan: activePlan.id }).eq("id", userId);
    }
    return {
      plan: activePlan,
      planId: activePlan.id,
      activeSubscription: sub,
      isPaidActive: true,
    };
  }

  // If user still has an active paid subscription while users.plan says BRONZE, reconcile up
  if (sub) {
    const subPlan = await getLivePlan(sub.plan);
    if (subPlan.id !== "BRONZE") {
      await supabase.from("users").update({ plan: subPlan.id }).eq("id", userId);
      return {
        plan: subPlan,
        planId: subPlan.id,
        activeSubscription: sub,
        isPaidActive: true,
      };
    }
  }

  const bronze = await getLivePlan("BRONZE");
  return {
    plan: bronze,
    planId: "BRONZE",
    activeSubscription: null,
    isPaidActive: false,
  };
}

export async function checkPlanAccess(
  userId: string,
  requiredPlan: string,
): Promise<{ ok: boolean; error?: string; plan?: Plan }> {
  const { data: user } = await supabase
    .from("users")
    .select("id")
    .eq("id", userId)
    .maybeSingle();

  if (!user) return { ok: false, error: "User not found" };

  const effective = await getEffectiveUserPlan(userId);
  const required = getPlan(requiredPlan);

  if (effective.plan.priority >= required.priority) {
    return { ok: true, plan: effective.plan };
  }

  const neededName = PLANS[required.id]?.name || requiredPlan;
  return {
    ok: false,
    plan: effective.plan,
    error: `This action requires an active ${neededName} or higher subscription.`,
  };
}

const FEATURE_LABELS: Record<PlanFeature, { label: string; minPlan: string }> = {
  webhooks: { label: "Webhooks", minPlan: "Silver" },
  custom_domains: { label: "Custom Domains (BYOD)", minPlan: "Silver" },
  uptime: { label: "Uptime Monitoring", minPlan: "Silver" },
  delegated_ns: { label: "Delegated Nameservers (NS mode)", minPlan: "Silver" },
  certificate: { label: "Ownership PDF Certificates", minPlan: "Silver" },
  priority_support: { label: "Priority Support", minPlan: "Gold" },
};

export async function checkPlanFeature(
  userId: string,
  feature: PlanFeature,
): Promise<{ ok: boolean; error?: string; plan: Plan; status: number }> {
  const effective = await getEffectiveUserPlan(userId);
  if (planSupportsFeature(effective.plan, feature)) {
    return { ok: true, plan: effective.plan, status: 200 };
  }

  const meta = FEATURE_LABELS[feature];
  return {
    ok: false,
    plan: effective.plan,
    status: 403,
    error: `${meta.label} is not included in your active ${effective.plan.name} plan. Upgrade to ${meta.minPlan} or higher.`,
  };
}
