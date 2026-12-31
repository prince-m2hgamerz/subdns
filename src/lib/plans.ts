export type PlanId = "BRONZE" | "SILVER" | "GOLD";

export interface Plan {
  id: PlanId;
  name: string;
  price: number;
  priceDisplay: string;
  description: string;
  features: string[];
  maxSubdomains: number;
  maxDnsRecords: number;
  maxApiKeys: number;
  activityRetentionDays: number;
  priority: number;
}

export interface PlanConfigRow {
  id?: string;
  plan_id: string;
  name?: string | null;
  description?: string | null;
  price?: number | null;
  features?: string[] | null;
  max_subdomains?: number | null;
  max_dns_records?: number | null;
  is_active?: boolean | null;
}

export const PLANS: Record<PlanId, Plan> = {
  BRONZE: {
    id: "BRONZE",
    name: "Bronze",
    price: 0,
    priceDisplay: "₹0",
    description: "Your free corner of the internet — no credit card, no catch.",
    features: [
      "Up to 5 subdomains",
      "50 DNS records",
      "All DNS record types",
      "Cloudflare proxy (orange cloud)",
      "REST API access",
      "Community support",
    ],
    maxSubdomains: 5,
    maxDnsRecords: 50,
    maxApiKeys: 3,
    activityRetentionDays: 7,
    priority: 0,
  },
  SILVER: {
    id: "SILVER",
    name: "Silver",
    price: 49,
    priceDisplay: "₹49",
    description: "More corners, more control — for professionals who ship.",
    features: [
      "Up to 30 subdomains",
      "500 DNS records",
      "All DNS record types",
      "Cloudflare proxy (orange cloud)",
      "REST API + CLI access",
      "Activity logs (30-day retention)",
      "Webhook notifications",
      "Email support",
    ],
    maxSubdomains: 30,
    maxDnsRecords: 500,
    maxApiKeys: 10,
    activityRetentionDays: 30,
    priority: 1,
  },
  GOLD: {
    id: "GOLD",
    name: "Gold",
    price: 149,
    priceDisplay: "₹149",
    description: "Collaborate at scale with shared workspaces and priority support.",
    features: [
      "Up to 100 subdomains",
      "2,500 DNS records",
      "All DNS record types",
      "Cloudflare proxy (orange cloud)",
      "REST API + CLI access",
      "Activity logs (90-day retention)",
      "Webhook notifications",
      "Team workspaces",
      "Priority support",
    ],
    maxSubdomains: 100,
    maxDnsRecords: 2500,
    maxApiKeys: 25,
    activityRetentionDays: 90,
    priority: 2,
  },
};

function parseFeatureLimit(features: string[] | null | undefined, pattern: RegExp): number | null {
  if (!Array.isArray(features)) return null;
  for (const item of features) {
    if (typeof item !== "string") continue;
    const match = pattern.exec(item.replace(/,/g, ""));
    if (match?.[1]) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  return null;
}

export function mergePlanWithDb(
  defaultPlan: Plan,
  dbRow?: PlanConfigRow | null,
): Plan & { dbId?: string | null; isActive?: boolean } {
  const features =
    Array.isArray(dbRow?.features) && dbRow.features.length > 0
      ? dbRow.features
      : defaultPlan.features;
  const price =
    typeof dbRow?.price === "number" && Number.isFinite(dbRow.price)
      ? dbRow.price
      : defaultPlan.price;

  const parsedSubdomains = parseFeatureLimit(features, /up to\s+(\d+)\s+subdomains?/i);
  const parsedDnsRecords = parseFeatureLimit(features, /(\d+)\s+dns\s+records?/i);

  return {
    ...defaultPlan,
    name: dbRow?.name?.trim() || defaultPlan.name,
    description: dbRow?.description?.trim() || defaultPlan.description,
    price,
    priceDisplay: `₹${price}`,
    features,
    maxSubdomains: dbRow?.max_subdomains ?? parsedSubdomains ?? defaultPlan.maxSubdomains,
    maxDnsRecords: dbRow?.max_dns_records ?? parsedDnsRecords ?? defaultPlan.maxDnsRecords,
    ...(dbRow ? { dbId: dbRow.id ?? null, isActive: dbRow.is_active ?? true } : {}),
  };
}

export function getPlan(planId: string): Plan {
  return PLANS[planId.toUpperCase() as PlanId] ?? PLANS.BRONZE;
}

export function getUpgradablePlans(currentPlanId: string): Plan[] {
  const current = getPlan(currentPlanId);
  return Object.values(PLANS)
    .filter((p) => p.priority > current.priority)
    .sort((a, b) => a.priority - b.priority);
}
