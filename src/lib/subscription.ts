import { supabase } from "./supabase";
import { PLANS, getPlan, planSupportsFeature, type Plan, type PlanFeature, type PlanId } from "./plans";
import { getLivePlans } from "./plans-server";
import {
  expireStaleSubscriptionsForUser,
  type Subscription,
} from "./billing-engine";

export type { Subscription, SubscriptionStatus } from "./billing-engine";

export async function getActiveSubscription(userId: string): Promise<Subscription | null> {
  return expireStaleSubscriptionsForUser(userId);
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
  const [{ data: user }, sub, allPlans] = await Promise.all([
    supabase.from("users").select("plan").eq("id", userId).maybeSingle(),
    expireStaleSubscriptionsForUser(userId),
    getLivePlans(),
  ]);

  const byId = new Map(allPlans.map((p) => [p.id, p]));
  const pickPlan = (id: string) => byId.get(getPlan(id).id) ?? getPlan(id);

  const rawPlan = ((user?.plan || "BRONZE").toUpperCase() as PlanId);

  if (rawPlan !== "BRONZE") {
    if (!sub) {
      await supabase.from("users").update({ plan: "BRONZE" }).eq("id", userId);
      const bronze = pickPlan("BRONZE");
      return {
        plan: bronze,
        planId: "BRONZE",
        activeSubscription: null,
        isPaidActive: false,
      };
    }

    const activePlan = pickPlan(sub.plan);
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
    const subPlan = pickPlan(sub.plan);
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

  const bronze = pickPlan("BRONZE");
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
  const [{ data: user }, effective] = await Promise.all([
    supabase.from("users").select("id").eq("id", userId).maybeSingle(),
    getEffectiveUserPlan(userId),
  ]);

  if (!user) return { ok: false, error: "User not found" };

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
  acme: { label: "ACME TLS Certificates", minPlan: "Silver" },
  priority_support: { label: "Priority Support", minPlan: "Gold" },
};

export async function checkPlanFeature(
  userId: string,
  feature: PlanFeature,
): Promise<{
  ok: boolean;
  error?: string;
  code?: string;
  resource?: string;
  item?: string;
  service?: string;
  upgradeUrl?: string;
  plan: Plan;
  status: number;
}> {
  const effective = await getEffectiveUserPlan(userId);
  if (planSupportsFeature(effective.plan, feature)) {
    return { ok: true, plan: effective.plan, status: 200 };
  }

  const meta = FEATURE_LABELS[feature];
  return {
    ok: false,
    plan: effective.plan,
    status: 403,
    code: "PLAN_FEATURE_UNAVAILABLE",
    resource: meta.label,
    item: feature,
    service: meta.label,
    upgradeUrl: "/dashboard/upgrade",
    error: `${meta.label} (${meta.minPlan}+ feature) is not available on your active ${effective.plan.name} plan (limit: 0). Upgrade to ${meta.minPlan} or higher at /dashboard/upgrade.`,
  };
}
