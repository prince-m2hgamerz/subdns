import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import * as cloudflare from "@/lib/cloudflare";
import { logActivity } from "@/lib/activity";
import { isValidSubdomain, isReservedName } from "@/lib/utils";
import { validateDnsRecordInput } from "@/lib/dns-validation";
import { authorizeTokenScope, resolveAuthContext } from "@/lib/get-user-id";
import { camelCaseKeys } from "@/lib/transform";
import { getEffectiveUserPlan } from "@/lib/subscription";
import { planSupportsFeature } from "@/lib/plans";
import { planLimitResponse } from "@/lib/limit-errors";
import {
  scoreSubdomainName,
  checkAbuseVelocity,
  scoreTargetDomain,
  computeVerdict,
  inspectDnsTargetSafety,
  hasUnresolvedAbuseFlags,
} from "@/lib/abuse-detection";
import { getSettings } from "@/lib/settings-store";
import { classifyAbuse } from "@/lib/abuse-llm";
import { notify } from "@/lib/notifications";
import { validateNameservers } from "@/lib/validate-nameservers";

export async function GET(req: NextRequest) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const userId = auth.context.userId;

  const readPerm = await authorizeTokenScope(auth.context, {
    resource: "subdomains",
    operation: "READ",
    collectionList: true,
  }, req);
  if (!readPerm.allowed) {
    return NextResponse.json({ error: readPerm.error }, { status: readPerm.status });
  }

  const { data: subdomains } = await supabase
    .from("subdomains")
    .select("*, dns_records(*)")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  let filtered = subdomains ?? [];
  if (auth.context.authType === "api_key" && !auth.context.isUnrestricted) {
    const { data: rootDomains } = await supabase.from("root_domains").select("domain, zone_id");
    const zoneByDomain = new Map((rootDomains ?? []).map((r) => [String(r.domain).toLowerCase(), r.zone_id as string | null]));
    const allowedList = [];
    for (const s of filtered) {
      const fqdn = `${s.name}.${s.domain}`;
      const perm = await authorizeTokenScope(auth.context, {
        resource: "subdomains",
        operation: "READ",
        zoneId: zoneByDomain.get(String(s.domain).toLowerCase()) ?? null,
        domain: s.domain,
        hostname: fqdn,
      });
      if (perm.allowed) allowedList.push(s);
    }
    filtered = allowedList;
  }

  return NextResponse.json({
    subdomains: filtered.map((s) => ({
      ...camelCaseKeys(s),
      nameservers:
        typeof s.nameservers === "string"
          ? JSON.parse(s.nameservers)
          : s.nameservers,
    })),
  });
}

export async function POST(req: NextRequest) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const userId = auth.context.userId;

  const { name, target, type = "CNAME", proxied = false, domain, dnsMode = "STANDARD", nameservers: rawNameservers } = await req.json();
  let nameservers = rawNameservers;

  if (!name) {
    return NextResponse.json({ error: "Name is required" }, { status: 400 });
  }

  if (!isValidSubdomain(name)) {
    return NextResponse.json(
      { error: "Invalid subdomain name. Use only lowercase letters, numbers, and hyphens." },
      { status: 400 }
    );
  }

  if (isReservedName(name)) {
    return NextResponse.json({ error: "This subdomain name is reserved." }, { status: 400 });
  }

  if (!domain) {
    return NextResponse.json({ error: "Domain selection is required" }, { status: 400 });
  }

  if (dnsMode === "DELEGATED") {
    const nsResult = validateNameservers(nameservers);
    if (!nsResult.ok) {
      return NextResponse.json({ error: nsResult.error }, { status: 400 });
    }
    nameservers = nsResult.nameservers;
  } else if (!target) {
    return NextResponse.json({ error: "Target is required" }, { status: 400 });
  }

  const [
    { data: rootDomain },
    subSettings,
    { data: existing },
    { count: userSubdomainCount },
    effective,
  ] = await Promise.all([
    supabase
      .from("root_domains")
      .select("domain, zone_id, is_active")
      .eq("domain", domain)
      .maybeSingle(),
    getSettings(),
    supabase
      .from("subdomains")
      .select("id")
      .eq("name", name)
      .eq("domain", domain)
      .maybeSingle(),
    supabase
      .from("subdomains")
      .select("*", { count: "exact", head: true })
      .eq("user_id", userId),
    getEffectiveUserPlan(userId),
  ]);

  const plan = effective.plan;

  if (dnsMode === "DELEGATED" && !planSupportsFeature(plan, "delegated_ns")) {
    return NextResponse.json(
      {
        error: `Delegated Nameservers (NS mode) is a Silver+ feature and is not available on your active ${plan.name} plan. Upgrade at /dashboard/upgrade.`,
        code: "PLAN_FEATURE_UNAVAILABLE",
        resource: "Delegated Nameservers (NS mode)",
        item: "delegated_ns",
        service: "Subdomain DNS Delegation",
        plan: plan.name,
        upgradeUrl: "/dashboard/upgrade",
      },
      { status: 403 }
    );
  }

  if (!rootDomain) {
    return NextResponse.json({ error: "Selected root domain not found" }, { status: 404 });
  }

  if (!rootDomain.is_active) {
    return NextResponse.json({ error: "Selected root domain is not active" }, { status: 400 });
  }

  const zoneId =
    typeof rootDomain.zone_id === "string" && rootDomain.zone_id.trim()
      ? rootDomain.zone_id.trim()
      : "";
  if (!zoneId) {
    return NextResponse.json(
      {
        error: `Cloudflare zone_id is not configured for domain "${domain}". Subdomain creation refused until configured.`,
      },
      { status: 422 },
    );
  }
  const createPerm = await authorizeTokenScope(auth.context, {
    resource: "subdomains",
    operation: "CREATE",
    zoneId,
    domain,
    hostname: `${name}.${domain}`,
    recordType: dnsMode === "DELEGATED" ? "NS" : String(type).toUpperCase(),
  }, req);
  if (!createPerm.allowed) {
    return NextResponse.json({ error: createPerm.error }, { status: createPerm.status });
  }

  const maxLen = parseInt(subSettings.maxSubdomainLength ?? "63");
  if (name.length > maxLen) {
    return NextResponse.json(
      { error: `Subdomain name must be at most ${maxLen} characters` },
      { status: 400 }
    );
  }

  if (existing) {
    return NextResponse.json({ error: "Subdomain already taken" }, { status: 409 });
  }

  // Block delete-then-recreate bypass if this hostname has an unresolved/rejected abuse takedown
  const { data: rejectedFlag } = await supabase
    .from("abuse_flags")
    .select("id")
    .eq("subdomain_name", name)
    .eq("target_domain", domain)
    .eq("review_status", "rejected")
    .limit(1);
  if (Array.isArray(rejectedFlag) && rejectedFlag.length > 0) {
    return NextResponse.json(
      { error: "This subdomain name was suspended for abuse and cannot be recreated until cleared by an administrator." },
      { status: 403 },
    );
  }

  const kycRequired = subSettings.requireKyc === "true";
  if (kycRequired) {
    const { data: kyc } = await supabase
      .from("kyc_verifications")
      .select("verification_status")
      .eq("user_id", userId)
      .maybeSingle();

    if (!kyc || kyc.verification_status === "rejected") {
      return NextResponse.json(
        { error: "KYC verification is required before creating subdomains. Please complete verification in your account settings." },
        { status: 403 }
      );
    }
  }

  const limit = plan.maxSubdomains;

  if ((userSubdomainCount ?? 0) >= limit) {
    return planLimitResponse({
      resource: "Subdomains",
      item: "subdomain",
      service: "Subdomain Manager",
      current: userSubdomainCount ?? limit,
      limit,
      planName: plan.name,
    });
  }

  if (dnsMode !== "DELEGATED" && target) {
    const valCheck = validateDnsRecordInput(String(type).toUpperCase(), String(target));
    if (!valCheck.valid) {
      return NextResponse.json(
        { error: valCheck.error || `Invalid ${String(type).toUpperCase()} target` },
        { status: 400 },
      );
    }

    const targetSafety = inspectDnsTargetSafety({
      type,
      name,
      content: target,
      targetDomain: domain,
    });
    if (!targetSafety.allowed) {
      try {
        await supabase.from("abuse_flags").insert({
          subdomain_name: name,
          target_domain: domain,
          user_id: userId,
          score: targetSafety.score,
          signals: targetSafety.signals,
          verdict: "block",
          review_status: "pending",
        });
        await logActivity({
          userId,
          event: "SECURITY_EVENT",
          description: `Blocked unsafe DNS target on "${name}.${domain}": ${targetSafety.reason}`,
          metadata: { name, domain, type, target, signals: targetSafety.signals },
          ip: req.headers.get("x-forwarded-for") ?? undefined,
          userAgent: req.headers.get("user-agent") ?? undefined,
        });
      } catch {}
      return NextResponse.json(
        { error: targetSafety.reason || "Unsafe DNS target blocked by security moderation." },
        { status: 403 },
      );
    }
  }

  if (dnsMode !== "DELEGATED" && proxied && (await hasUnresolvedAbuseFlags(userId))) {
    return NextResponse.json(
      {
        error:
          "Cloudflare orange-cloud proxy is disabled while your account has pending or rejected abuse flags.",
      },
      { status: 403 },
    );
  }

  const nameSignals = scoreSubdomainName(name, domain, target || null);
  const velocitySignals = await checkAbuseVelocity(userId);
  const targetSignals = scoreTargetDomain(domain);
  const allSignals = [...nameSignals, ...velocitySignals, ...targetSignals];
  const totalScore = allSignals.reduce((sum, s) => sum + s.points, 0);
  const verdict = computeVerdict(totalScore);

  if (verdict === "block") {
    try {
      await supabase.from("abuse_flags").insert({
        subdomain_name: name,
        target_domain: domain,
        user_id: userId,
        score: totalScore,
        signals: allSignals,
        verdict,
        review_status: "pending",
      });

      await logActivity({
        userId,
        event: "SECURITY_EVENT",
        description: `Abuse block: "${name}.${domain}" (score: ${totalScore})`,
        metadata: { name, domain, score: totalScore, signals: allSignals },
        ip: req.headers.get("x-forwarded-for") ?? undefined,
        userAgent: req.headers.get("user-agent") ?? undefined,
      });
    } catch { }

    return NextResponse.json(
      { error: "This subdomain name was flagged by our security system and cannot be created." },
      { status: 403 }
    );
  }

  let abuseFlagId: string | null = null;

  if (verdict === "review_sync") {
    const userData = await supabase
      .from("users")
      .select("created_at")
      .eq("id", userId)
      .single();

    const accountAgeDays = userData.data?.created_at
      ? (Date.now() - new Date(userData.data.created_at).getTime()) / (1000 * 60 * 60 * 24)
      : 999;

    const llmResult = await classifyAbuse({
      subdomain: name,
      targetDomain: domain,
      accountAgeDays,
      heuristicSignals: allSignals.map(s => `${s.name}(+${s.points})`).join(", "),
    });

    if (llmResult?.isAbusive && llmResult.confidence !== "low") {
      try {
        await supabase.from("abuse_flags").insert({
          subdomain_name: name,
          target_domain: domain,
          user_id: userId,
          score: totalScore,
          signals: allSignals,
          verdict: "block",
          review_status: "pending",
          llm_verdict: llmResult,
        });

        await logActivity({
          userId,
          event: "SECURITY_EVENT",
          description: `Abuse block (LLM confirmed): "${name}.${domain}" (score: ${totalScore})`,
          metadata: { name, domain, score: totalScore, signals: allSignals, llm: llmResult },
          ip: req.headers.get("x-forwarded-for") ?? undefined,
          userAgent: req.headers.get("user-agent") ?? undefined,
        });
      } catch { }

      return NextResponse.json(
        { error: "This subdomain name was flagged by our security system and cannot be created." },
        { status: 403 }
      );
    }

    const { data: flag } = await supabase.from("abuse_flags").insert({
      subdomain_name: name,
      target_domain: domain,
      user_id: userId,
      score: totalScore,
      signals: allSignals,
      verdict: "review_sync",
      llm_verdict: llmResult,
    }).select("id").maybeSingle();

    abuseFlagId = flag?.id ?? null;
  }

  if (verdict === "review_async") {
    const { data: flag } = await supabase.from("abuse_flags").insert({
      subdomain_name: name,
      target_domain: domain,
      user_id: userId,
      score: totalScore,
      signals: allSignals,
      verdict: "review_async",
    }).select("id").maybeSingle();

    abuseFlagId = flag?.id ?? null;
  }

  try {
    const isDelegated = dnsMode === "DELEGATED";

    let cfId = "";
    const nsCloudflareIds: string[] = [];

    if (isDelegated) {
      for (const ns of nameservers) {
        const cfRecord = await cloudflare.createDnsRecord({
          type: "NS",
          name,
          content: ns,
          ttl: 3600,
        }, zoneId);
        if (cfRecord.result?.id) {
          nsCloudflareIds.push(cfRecord.result.id);
        }
      }
    } else {
      const cfRecord = await cloudflare.createDnsRecord({
        type,
        name,
        content: target,
        proxied,
        ttl: 1,
      }, zoneId);
      cfId = cfRecord.result?.id ?? "";
    }

    const { data: subdomain } = await supabase
      .from("subdomains")
      .insert({
        name,
        domain,
        full_domain: `${name}.${domain}`,
        target: isDelegated ? null : target,
        type: isDelegated ? "NS" : type,
        proxied: isDelegated ? false : proxied,
        dns_mode: dnsMode,
        nameservers: isDelegated ? JSON.stringify(nameservers) : null,
        status: "ACTIVE",
        cloudflare_id: cfId,
        user_id: userId,
      })
      .select("id")
      .single();

    if (!subdomain) {
      return NextResponse.json({ error: "Failed to create subdomain" }, { status: 500 });
    }

    if (isDelegated) {
      for (const nsId of nsCloudflareIds) {
        await supabase
          .from("dns_records")
          .insert({
            type: "NS",
            name,
            content: nameservers[nsCloudflareIds.indexOf(nsId)],
            ttl: 3600,
            proxied: false,
            status: "ACTIVE",
            cloudflare_id: nsId,
            subdomain_id: subdomain.id,
          });
      }
    } else if (cfId) {
      await supabase
        .from("dns_records")
        .insert({
          type,
          name,
          content: target,
          ttl: 1,
          proxied,
          status: "ACTIVE",
          cloudflare_id: cfId,
          subdomain_id: subdomain.id,
        });
    }

    const { data: subdomainWithRecords } = await supabase
      .from("subdomains")
      .select("*, dns_records(*)")
      .eq("id", subdomain.id)
      .single();

    await logActivity({
      userId,
      event: "SUBDOMAIN_CREATED",
      metadata: { name, domain, target, type, proxied, dnsMode, abuseFlagId: abuseFlagId ?? undefined },
      ip: req.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req.headers.get("user-agent") ?? undefined,
    });

    try { await notify(userId, "subdomain_created", { subdomainId: subdomain.id, name, domain, target, dnsMode }); } catch {}

    return NextResponse.json({ subdomain: camelCaseKeys(subdomainWithRecords) }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create subdomain";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
