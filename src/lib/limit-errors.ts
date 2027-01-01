import { NextResponse } from "next/server";

export interface PlanLimitErrorOptions {
  resource: string;
  item: string;
  service: string;
  current: number;
  limit: number;
  planName: string;
  upgradeUrl?: string;
}

export function buildPlanLimitPayload(opts: PlanLimitErrorOptions) {
  const upgradeUrl = opts.upgradeUrl ?? "/dashboard/upgrade";
  return {
    error: `Limit reached for ${opts.resource} (${opts.service}): ${opts.current}/${opts.limit} used on your ${opts.planName} plan. Upgrade your plan at ${upgradeUrl} for higher limits.`,
    code: "PLAN_LIMIT_REACHED",
    resource: opts.resource,
    item: opts.item,
    service: opts.service,
    current: opts.current,
    limit: opts.limit,
    plan: opts.planName,
    upgradeUrl,
  };
}

export function planLimitResponse(opts: PlanLimitErrorOptions, status = 429) {
  return NextResponse.json(buildPlanLimitPayload(opts), { status });
}

export interface RateLimitErrorOptions {
  service: string;
  item: string;
  retryAfterSeconds?: number;
  headers?: Record<string, string>;
}

export function rateLimitResponse(opts: RateLimitErrorOptions) {
  const wait = opts.retryAfterSeconds ? Math.max(1, opts.retryAfterSeconds) : 60;
  return NextResponse.json(
    {
      error: `Rate limit reached on ${opts.service} (${opts.item}). Too many requests — please wait ~${wait}s and try again.`,
      code: "RATE_LIMIT_REACHED",
      service: opts.service,
      item: opts.item,
      retryAfterSeconds: wait,
    },
    { status: 429, headers: opts.headers },
  );
}
