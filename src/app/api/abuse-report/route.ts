import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { applyRateLimit, getTrustedClientIp } from "@/lib/rate-limit";
import { normalizeDnsName, isValidCanonicalFqdn } from "@/lib/dns-validation";
import { logActivity } from "@/lib/activity";
import { sendCustomAdminEmail } from "@/lib/email";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ABUSE_CATEGORIES = ["PHISHING", "MALWARE", "SPAM", "SCAM", "COPYRIGHT", "OTHER"] as const;

export async function POST(req: NextRequest) {
  const ipLimit = await applyRateLimit(req, "public-abuse-report-ip", 5, 900);
  if (!ipLimit.allowed) {
    return NextResponse.json(
      { error: "Too many abuse reports from this IP. Please wait before submitting again." },
      { status: 429, headers: ipLimit.headers },
    );
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const rawDomain = typeof body.domain === "string" ? body.domain.trim() : "";
  const rawCategory = typeof body.category === "string" ? body.category.trim().toUpperCase() : "PHISHING";
  const details = typeof body.details === "string" ? body.details.trim().slice(0, 5000) : "";
  const reporterEmail = typeof body.reporterEmail === "string" ? body.reporterEmail.trim().toLowerCase() : "";

  // Extract hostname even if reporter pasted a full URL
  let hostname = rawDomain;
  if (/^https?:\/\//i.test(rawDomain)) {
    try {
      hostname = new URL(rawDomain).hostname;
    } catch {
      return NextResponse.json({ error: "Enter a valid subdomain hostname or URL." }, { status: 400 });
    }
  }
  hostname = normalizeDnsName(hostname);

  if (!hostname || !isValidCanonicalFqdn(hostname)) {
    return NextResponse.json({ error: "A valid hostname or URL (e.g. app.m2hio.in) is required." }, { status: 400 });
  }
  if (!details || details.length < 10) {
    return NextResponse.json(
      { error: "Please provide at least 10 characters describing the abusive activity." },
      { status: 400 },
    );
  }
  if (reporterEmail && !EMAIL_REGEX.test(reporterEmail)) {
    return NextResponse.json({ error: "Reporter email format is invalid." }, { status: 400 });
  }

  const domainLimit = await applyRateLimit(req, "public-abuse-report-domain", 3, 3600, hostname);
  if (!domainLimit.allowed) {
    return NextResponse.json(
      { error: "Multiple reports were already received for this domain recently." },
      { status: 429, headers: domainLimit.headers },
    );
  }

  const category = (ABUSE_CATEGORIES as readonly string[]).includes(rawCategory)
    ? rawCategory
    : "OTHER";

  // Resolve matching SubDNS subdomain (exact or parent)
  const { data: candidates } = await supabase
    .from("subdomains")
    .select("id, name, domain, full_domain, user_id")
    .eq("full_domain", hostname)
    .limit(1);

  const matchedSub = Array.isArray(candidates) && candidates.length > 0 ? candidates[0] : null;
  const parts = hostname.split(".");
  const fallbackSubName = parts[0] || hostname;
  const fallbackRootDomain = parts.slice(1).join(".") || hostname;

  // Insert into abuse_flags if a matching SubDNS subdomain owner exists
  let flagId: string | null = null;
  if (matchedSub) {
    const { data: flagRow } = await supabase
      .from("abuse_flags")
      .insert({
        subdomain_name: matchedSub.name,
        target_domain: matchedSub.domain,
        user_id: matchedSub.user_id,
        score: 70,
        signals: [
          {
            name: `public_report_${category.toLowerCase()}`,
            points: 70,
            detail: `Public abuse report (${category}): ${details.slice(0, 240)}`,
          },
        ],
        verdict: "review_sync",
        review_status: "pending",
      })
      .select("id")
      .maybeSingle();
    flagId = flagRow?.id ?? null;
  }

  // Record in reports table (tolerates pre-migration schema cleanly)
  let reportId: string | null = null;
  const reportInsertPayload: Record<string, unknown> = {
    type: "ISSUE",
    subject: `[Abuse: ${category}] ${hostname}`,
    description: `${reporterEmail ? `Reporter: ${reporterEmail}\n` : "Anonymous reporter\n"}URL/Host: ${rawDomain}\n\n${details}`,
    ...(matchedSub ? { user_id: matchedSub.user_id } : {}),
    reported_domain: hostname,
    reporter_email: reporterEmail || null,
  };

  const { data: repRow, error: repErr } = await supabase
    .from("reports")
    .insert(reportInsertPayload)
    .select("id")
    .maybeSingle();
  if (!repErr && repRow?.id) {
    reportId = repRow.id;
  } else {
    // Fallback without migration 024 extra columns if schema hasn't run yet
    const fallbackInsert = await supabase
      .from("reports")
      .insert({
        type: "ISSUE",
        subject: `[Abuse: ${category}] ${hostname}`,
        description: `${reporterEmail ? `Reporter: ${reporterEmail}\n` : "Anonymous reporter\n"}URL/Host: ${rawDomain}\n\n${details}`,
        ...(matchedSub ? { user_id: matchedSub.user_id } : {}),
      })
      .select("id")
      .maybeSingle();
    reportId = fallbackInsert.data?.id ?? null;
  }

  const clientIp = getTrustedClientIp(req.headers) || undefined;
  await logActivity({
    userId: matchedSub?.user_id,
    subdomainId: matchedSub?.id,
    type: "SECURITY_EVENT",
    description: `Public abuse report (${category}) filed for ${hostname}`,
    ip: clientIp,
    userAgent: req.headers.get("user-agent") || undefined,
    metadata: {
      category,
      hostname,
      subdomainName: matchedSub?.name ?? fallbackSubName,
      rootDomain: matchedSub?.domain ?? fallbackRootDomain,
      flagId,
      reportId,
    },
  });

  if (process.env.ADMIN_EMAIL?.trim()) {
    try {
      await sendCustomAdminEmail({
        to: process.env.ADMIN_EMAIL.trim(),
        subject: `[SubDNS Abuse Report] ${category}: ${hostname}`,
        heading: "New Public Abuse Report Submitted",
        message: `Category: ${category}\nReported Host: ${hostname}\nReporter: ${reporterEmail || "Anonymous"}\n\nDetails:\n${details}`,
        eyebrow: "Abuse Desk",
        ctaLabel: "Review in Admin Abuse",
        ctaUrl: "/admin/abuse",
        mode: "individual",
      });
    } catch {}
  }

  return NextResponse.json(
    {
      success: true,
      reportId: flagId || reportId || `${hostname}-${Date.now()}`,
      matchedSubdomain: Boolean(matchedSub),
    },
    { status: 201 },
  );
}
