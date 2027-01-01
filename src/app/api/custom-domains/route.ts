import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getUserId } from "@/lib/get-user-id";
import { checkPlanFeature } from "@/lib/subscription";
import { planLimitResponse } from "@/lib/limit-errors";
import { getCustomDomains, addCustomDomain } from "@/lib/custom-domains";

export async function GET(req: NextRequest) {
  const userId = await getUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const gate = await checkPlanFeature(userId, "custom_domains");
  interface CustomDomainRow {
    id: string;
    user_id: string;
    domain: string;
    subdomain_id: string | null;
    verification_token: string;
    verification_status: string;
    ssl_status: string;
    subdomains?: { name?: string } | null;
    created_at: string;
    updated_at: string;
  }
  const domains = await getCustomDomains(userId);
  const data = (domains as CustomDomainRow[]).map((d) => ({
    id: d.id,
    userId: d.user_id,
    domain: d.domain,
    subdomainId: d.subdomain_id,
    verificationToken: d.verification_token,
    verificationStatus: d.verification_status,
    sslStatus: d.ssl_status,
    subdomainName: d.subdomains?.name || null,
    createdAt: d.created_at,
    updatedAt: d.updated_at,
  }));
  return NextResponse.json({
    success: true,
    data,
    allowed: gate.ok,
    limit: gate.plan.maxCustomDomains,
    plan: gate.plan.id,
  });
}

export async function POST(req: NextRequest) {
  const userId = await getUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const gate = await checkPlanFeature(userId, "custom_domains");
  if (!gate.ok) {
    return NextResponse.json(
      {
        error: gate.error,
        code: gate.code,
        resource: gate.resource,
        item: gate.item,
        service: gate.service,
        upgradeUrl: gate.upgradeUrl,
      },
      { status: 403 },
    );
  }

  const { count } = await supabase
    .from("custom_domains")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId);

  if ((count ?? 0) >= gate.plan.maxCustomDomains) {
    return planLimitResponse({
      resource: "Custom Domains (BYOD)",
      item: "custom_domain",
      service: "Custom Domains",
      current: count ?? gate.plan.maxCustomDomains,
      limit: gate.plan.maxCustomDomains,
      planName: gate.plan.name,
    });
  }

  const { domain, subdomainId } = await req.json();
  if (!domain || typeof domain !== "string") {
    return NextResponse.json({ error: "Domain is required" }, { status: 400 });
  }
  const result = await addCustomDomain(userId, domain, subdomainId || null);
  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  return NextResponse.json({ success: true, data: result.data }, { status: 201 });
}
