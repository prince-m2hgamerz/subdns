import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { logActivity } from "@/lib/activity";
import { requireAdmin } from "@/lib/admin-auth-guard";
import { sanitizeSearchTerm } from "@/lib/utils";
import { deleteDnsRecord, listDnsRecords } from "@/lib/cloudflare";
import { notify } from "@/lib/notifications";
import { restoreSubdomainFromSuspension, takedownSubdomainRecords } from "@/lib/url-reputation";

export async function GET(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const { searchParams } = new URL(req.url);
  const rawPage = parseInt(searchParams.get("page") ?? "1", 10);
  const rawLimit = parseInt(searchParams.get("limit") ?? "20", 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 20;
  const status = searchParams.get("status") ?? "pending";
  const search = sanitizeSearchTerm(searchParams.get("search") ?? "");

  let query = supabase
    .from("abuse_flags")
    .select("*, user:users!abuse_flags_user_id_fkey(name, email)", { count: "exact" })
    .order("score", { ascending: false })
    .range((page - 1) * limit, page * limit - 1);

  if (status !== "all") {
    query = query.eq("review_status", status);
  }

  if (search) {
    query = query.or(`subdomain_name.ilike.%${search}%,target_domain.ilike.%${search}%`);
  }

  const { data: flags, count: total } = await query;

  const mapped = (flags ?? []).map((row) => ({
    id: row.id,
    subdomainName: row.subdomain_name ?? "",
    targetDomain: row.target_domain ?? "",
    userId: row.user_id,
    score: row.score ?? 0,
    signals: Array.isArray(row.signals) ? row.signals : [],
    verdict: row.verdict ?? "review_async",
    reviewStatus: row.review_status ?? "pending",
    reviewNote: row.review_note ?? null,
    llmVerdict: row.llm_verdict ?? null,
    reviewedAt: row.reviewed_at ?? null,
    createdAt: row.created_at,
    user: row.user ?? null,
  }));

  return NextResponse.json({
    flags: mapped,
    pagination: {
      page,
      limit,
      total: total ?? 0,
      pages: Math.ceil((total ?? 0) / limit),
    },
  });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const { id, reviewStatus: rawReviewStatus, reviewNote, takedown, banUser, restore, action } =
    await req.json();

  const reviewStatus = action === "restore" ? "approved" : rawReviewStatus;

  if (!id || !reviewStatus || !["approved", "rejected"].includes(reviewStatus)) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const { data: flag } = await supabase
    .from("abuse_flags")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (!flag) {
    return NextResponse.json({ error: "Abuse flag not found" }, { status: 404 });
  }

  const wasRejected = flag.review_status === "rejected";

  const { error } = await supabase
    .from("abuse_flags")
    .update({
      review_status: reviewStatus,
      reviewer_id: auth.userId,
      review_note: reviewNote ?? null,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", id);

  if (error) {
    return NextResponse.json({ error: "Failed to update abuse flag" }, { status: 500 });
  }

  let suspendedSubdomain = false;
  let removedRecords = 0;
  let restoredSubdomain = false;
  let restoredRecords = 0;

  if (reviewStatus === "approved" && (wasRejected || restore === true || action === "restore")) {
    const { data: suspendedSubs } = await supabase
      .from("subdomains")
      .select("id")
      .eq("name", flag.subdomain_name)
      .eq("domain", flag.target_domain)
      .eq("status", "SUSPENDED");

    for (const sub of suspendedSubs ?? []) {
      const restoreRes = await restoreSubdomainFromSuspension(sub.id, {
        actorUserId: auth.userId ?? undefined,
        reason: reviewNote || `Admin approved & restored abuse flag ${id}`,
      });
      if (restoreRes.ok) {
        restoredSubdomain = true;
        restoredRecords += restoreRes.restoredRecords;
      }
    }
  }

  if (reviewStatus === "rejected" && takedown !== false) {
    const { data: subs } = await supabase
      .from("subdomains")
      .select("id, name, domain, user_id, cloudflare_id, dns_records(id, cloudflare_id)")
      .eq("name", flag.subdomain_name)
      .eq("domain", flag.target_domain);

    if (Array.isArray(subs) && subs.length > 0) {
      const { data: rootDomain } = await supabase
        .from("root_domains")
        .select("zone_id")
        .eq("domain", flag.target_domain)
        .maybeSingle();
      const zoneId =
        typeof rootDomain?.zone_id === "string" && rootDomain.zone_id.trim()
          ? rootDomain.zone_id.trim()
          : "";
      if (!zoneId) {
        return NextResponse.json(
          {
            error: `Cloudflare zone_id is not configured for domain "${flag.target_domain}". DNS takedown refused.`,
          },
          { status: 422 },
        );
      }

      for (const sub of subs) {
        const td = await takedownSubdomainRecords({
          supabase,
          subdomainId: sub.id,
          zoneId,
          deleteDnsRecord,
          listDnsRecords,
        });
        removedRecords += td.removedRecords;
        suspendedSubdomain = true;
        if (!banUser && sub.user_id) {
          try {
            await notify(sub.user_id, "subdomain_suspended", {
              subdomainName: `${sub.name}.${sub.domain}`,
              fqdn: `${sub.name}.${sub.domain}`,
              reason: reviewNote || `DNS abuse takedown for ${sub.name}.${sub.domain}`,
            });
          } catch {}
        }
      }
    }

    if (banUser && flag.user_id) {
      await supabase
        .from("users")
        .update({ is_banned: true })
        .eq("id", flag.user_id);
      try {
        await notify(flag.user_id, "account_banned", {
          reason: reviewNote || `DNS abuse takedown for ${flag.subdomain_name}.${flag.target_domain}`,
        });
      } catch {}
    }
  }

  await logActivity({
    userId: auth.userId,
    event: "SECURITY_EVENT",
    description: `Abuse flag ${reviewStatus}: ${id}${suspendedSubdomain ? ` (suspended & removed ${removedRecords} DNS records)` : restoredSubdomain ? ` (restored ${restoredRecords} DNS records)` : ""}`,
    metadata: {
      abuseFlagId: id,
      reviewStatus,
      reviewNote,
      suspendedSubdomain,
      removedRecords,
      restoredSubdomain,
      restoredRecords,
      bannedUser: Boolean(banUser),
    },
  });

  return NextResponse.json({
    ok: true,
    suspendedSubdomain,
    removedRecords,
    restoredSubdomain,
    restoredRecords,
    bannedUser: Boolean(banUser),
  });
}
