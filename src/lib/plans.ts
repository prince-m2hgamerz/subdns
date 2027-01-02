export type PlanId = "BRONZE" | "SILVER" | "GOLD";

export type PlanFeature =
  | "webhooks"
  | "custom_domains"
  | "uptime"
  | "delegated_ns"
  | "certificate"
  | "acme"
  | "priority_support";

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
  maxWebhooks: number;
  maxCustomDomains: number;
  maxUptimeMonitors: number;
  maxAcmeCertificates: number;
  activityRetentionDays: number;
  analyticsMaxDays: number;
  allowWebhooks: boolean;
  allowCustomDomains: boolean;
  allowUptime: boolean;
  allowDelegatedNs: boolean;
  allowCertificate: boolean;
  allowAcme: boolean;
  allowPrioritySupport: boolean;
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
  max_api_keys?: number | null;
  max_webhooks?: number | null;
  max_custom_domains?: number | null;
  max_uptime_monitors?: number | null;
  max_acme_certificates?: number | null;
  activity_retention_days?: number | null;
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
      "Up to 3 API keys & REST API",
      "7-day activity & analytics",
      "Community support",
    ],
    maxSubdomains: 5,
    maxDnsRecords: 50,
    maxApiKeys: 3,
    maxWebhooks: 0,
    maxCustomDomains: 0,
    maxUptimeMonitors: 0,
    maxAcmeCertificates: 0,
    activityRetentionDays: 7,
    analyticsMaxDays: 7,
    allowWebhooks: false,
    allowCustomDomains: false,
    allowUptime: false,
    allowDelegatedNs: false,
    allowCertificate: false,
    allowAcme: false,
    allowPrioritySupport: false,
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
      "Cloudflare proxy & delegated NS",
      "Up to 3 custom domains",
      "Up to 10 uptime monitors",
      "Up to 5 webhook endpoints",
      "Up to 10 API keys & CLI access",
      "Ownership PDF certificates",
      "30-day activity & DNS analytics",
      "Email ticket support",
    ],
    maxSubdomains: 30,
    maxDnsRecords: 500,
    maxApiKeys: 10,
    maxWebhooks: 5,
    maxCustomDomains: 3,
    maxUptimeMonitors: 10,
    maxAcmeCertificates: 5,
    activityRetentionDays: 30,
    analyticsMaxDays: 30,
    allowWebhooks: true,
    allowCustomDomains: true,
    allowUptime: true,
    allowDelegatedNs: true,
    allowCertificate: true,
    allowAcme: true,
    allowPrioritySupport: false,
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
      "Cloudflare proxy & delegated NS",
      "Up to 10 custom domains",
      "Up to 50 uptime monitors",
      "Up to 20 webhook endpoints",
      "Up to 25 API keys & CLI access",
      "Ownership PDF certificates",
      "90-day activity & DNS analytics",
      "Priority ticket support",
    ],
    maxSubdomains: 100,
    maxDnsRecords: 2500,
    maxApiKeys: 25,
    maxWebhooks: 20,
    maxCustomDomains: 10,
    maxUptimeMonitors: 50,
    maxAcmeCertificates: 25,
    activityRetentionDays: 90,
    analyticsMaxDays: 90,
    allowWebhooks: true,
    allowCustomDomains: true,
    allowUptime: true,
    allowDelegatedNs: true,
    allowCertificate: true,
    allowAcme: true,
    allowPrioritySupport: true,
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
      if (Number.isFinite(parsed) && parsed >= 0) return parsed;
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

  const maxSubdomains =
    typeof dbRow?.max_subdomains === "number"
      ? dbRow.max_subdomains
      : (parseFeatureLimit(features, /up to\s+(\d+)\s+subdomains?/i) ?? defaultPlan.maxSubdomains);

  const maxDnsRecords =
    typeof dbRow?.max_dns_records === "number"
      ? dbRow.max_dns_records
      : (parseFeatureLimit(features, /(\d+)\s+dns\s+records?/i) ?? defaultPlan.maxDnsRecords);

  const maxApiKeys =
    typeof dbRow?.max_api_keys === "number"
      ? dbRow.max_api_keys
      : (parseFeatureLimit(features, /(\d+)\s+api\s+keys?/i) ?? defaultPlan.maxApiKeys);

  const maxWebhooks =
    typeof dbRow?.max_webhooks === "number"
      ? dbRow.max_webhooks
      : defaultPlan.maxWebhooks;

  const maxCustomDomains =
    typeof dbRow?.max_custom_domains === "number"
      ? dbRow.max_custom_domains
      : defaultPlan.maxCustomDomains;

  const maxUptimeMonitors =
    typeof dbRow?.max_uptime_monitors === "number"
      ? dbRow.max_uptime_monitors
      : defaultPlan.maxUptimeMonitors;

  const maxAcmeCertificates =
    typeof dbRow?.max_acme_certificates === "number"
      ? dbRow.max_acme_certificates
      : defaultPlan.maxAcmeCertificates;

  const activityRetentionDays =
    typeof dbRow?.activity_retention_days === "number"
      ? dbRow.activity_retention_days
      : defaultPlan.activityRetentionDays;

  return {
    ...defaultPlan,
    name: dbRow?.name?.trim() || defaultPlan.name,
    description: dbRow?.description?.trim() || defaultPlan.description,
    price,
    priceDisplay: `₹${price}`,
    features,
    maxSubdomains,
    maxDnsRecords,
    maxApiKeys,
    maxWebhooks,
    maxCustomDomains,
    maxUptimeMonitors,
    maxAcmeCertificates,
    activityRetentionDays,
    analyticsMaxDays: activityRetentionDays,
    allowWebhooks: maxWebhooks > 0,
    allowCustomDomains: maxCustomDomains > 0,
    allowUptime: maxUptimeMonitors > 0,
    allowDelegatedNs: defaultPlan.priority >= 1,
    allowCertificate: defaultPlan.priority >= 1,
    allowAcme: maxAcmeCertificates > 0,
    allowPrioritySupport: defaultPlan.priority >= 2,
    ...(dbRow ? { dbId: dbRow.id ?? null, isActive: dbRow.is_active ?? true } : {}),
  };
}

export function planSupportsFeature(plan: Plan, feature: PlanFeature): boolean {
  switch (feature) {
    case "webhooks":
      return plan.allowWebhooks && plan.maxWebhooks > 0;
    case "custom_domains":
      return plan.allowCustomDomains && plan.maxCustomDomains > 0;
    case "uptime":
      return plan.allowUptime && plan.maxUptimeMonitors > 0;
    case "delegated_ns":
      return plan.allowDelegatedNs;
    case "certificate":
      return plan.allowCertificate;
    case "acme":
      return plan.allowAcme && plan.maxAcmeCertificates > 0;
    case "priority_support":
      return plan.allowPrioritySupport;
  }
}

export function getPlan(planId: string): Plan {
  return PLANS[(planId || "BRONZE").toUpperCase() as PlanId] ?? PLANS.BRONZE;
}

export function getUpgradablePlans(currentPlanId: string): Plan[] {
  const current = getPlan(currentPlanId);
  return Object.values(PLANS)
    .filter((p) => p.priority > current.priority)
    .sort((a, b) => a.priority - b.priority);
}
