import { supabase } from "./supabase";
import { PLANS, getPlan, mergePlanWithDb, type Plan, type PlanConfigRow } from "./plans";

export async function getLivePlans(): Promise<
  Array<Plan & { dbId?: string | null; isActive?: boolean }>
> {
  try {
    const { data: rows } = await supabase
      .from("plan_configs")
      .select("*");

    const list = (rows as PlanConfigRow[] | null) ?? [];
    return Object.values(PLANS).map((defaultPlan) => {
      const dbRow = list.find(
        (r) => r.plan_id?.toUpperCase() === defaultPlan.id,
      );
      return mergePlanWithDb(defaultPlan, dbRow);
    });
  } catch {
    return Object.values(PLANS);
  }
}

export async function getLivePlan(planId: string): Promise<Plan> {
  const base = getPlan(planId);
  try {
    const { data: dbRow } = await supabase
      .from("plan_configs")
      .select("*")
      .eq("plan_id", base.id)
      .maybeSingle();

    return mergePlanWithDb(base, dbRow as PlanConfigRow | null);
  } catch {
    return base;
  }
}

export async function getLiveUpgradablePlans(currentPlanId: string): Promise<Plan[]> {
  const all = await getLivePlans();
  const current = getPlan(currentPlanId);
  return all
    .filter((p) => p.priority > current.priority)
    .sort((a, b) => a.priority - b.priority);
}
