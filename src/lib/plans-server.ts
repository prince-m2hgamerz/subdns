import { supabase } from "./supabase";
import { PLANS, getPlan, mergePlanWithDb, type Plan, type PlanConfigRow } from "./plans";

export type LivePlan = Plan & { dbId?: string | null; isActive?: boolean };

const PLAN_CACHE_TTL_MS = 30_000;
let cachedPlans: LivePlan[] | null = null;
let cachedPlansExpiresAt = 0;
let inFlightPlans: Promise<LivePlan[]> | null = null;

export function invalidatePlanConfigCache(): void {
  cachedPlans = null;
  cachedPlansExpiresAt = 0;
  inFlightPlans = null;
}

export async function getLivePlans(): Promise<LivePlan[]> {
  const now = Date.now();
  if (cachedPlans && now < cachedPlansExpiresAt) {
    return cachedPlans;
  }
  if (inFlightPlans) {
    return inFlightPlans;
  }

  inFlightPlans = (async () => {
    try {
      const { data: rows } = await supabase
        .from("plan_configs")
        .select("*");

      const list = (rows as PlanConfigRow[] | null) ?? [];
      const rowMap = new Map<string, PlanConfigRow>();
      for (const row of list) {
        if (row.plan_id) rowMap.set(row.plan_id.toUpperCase(), row);
      }

      const merged = Object.values(PLANS).map((defaultPlan) =>
        mergePlanWithDb(defaultPlan, rowMap.get(defaultPlan.id)),
      );
      cachedPlans = merged;
      cachedPlansExpiresAt = Date.now() + PLAN_CACHE_TTL_MS;
      return merged;
    } catch {
      return Object.values(PLANS);
    } finally {
      inFlightPlans = null;
    }
  })();

  return inFlightPlans;
}

export async function getLivePlan(planId: string): Promise<Plan> {
  const base = getPlan(planId);
  const all = await getLivePlans();
  return all.find((p) => p.id === base.id) ?? base;
}

export async function getLiveUpgradablePlans(currentPlanId: string): Promise<Plan[]> {
  const all = await getLivePlans();
  const current = getPlan(currentPlanId);
  return all
    .filter((p) => p.priority > current.priority)
    .sort((a, b) => a.priority - b.priority);
}
