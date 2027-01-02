import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { authorizeTokenScope, resolveAuthContext } from "@/lib/get-user-id";
import { checkDnsPropagation } from "@/lib/cloudflare";

const HOSTNAME_REGEX =
  /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const userId = auth.context.userId;

  const { id } = await params;

  const { data: record } = await supabase
    .from("dns_records")
    .select("id, name, type, subdomains!inner(user_id, name, domain, full_domain)")
    .eq("id", id)
    .eq("subdomains.user_id", userId)
    .maybeSingle();

  if (!record) {
    return NextResponse.json({ error: "DNS record not found" }, { status: 404 });
  }

  const subInfo = Array.isArray(record.subdomains)
    ? (record.subdomains[0] as { name?: string; domain?: string; full_domain?: string } | undefined)
    : (record.subdomains as { name?: string; domain?: string; full_domain?: string } | undefined);

  const defaultDomain =
    subInfo?.full_domain ||
    (subInfo?.name && subInfo?.domain ? `${subInfo.name}.${subInfo.domain}` : "");

  const requestedDomain = (new URL(req.url).searchParams.get("domain") || defaultDomain).trim().toLowerCase();

  if (!requestedDomain || !HOSTNAME_REGEX.test(requestedDomain)) {
    return NextResponse.json({ error: "Valid domain is required" }, { status: 400 });
  }

  // Ensure the queried domain matches the user's owned subdomain (exact or child label)
  if (
    defaultDomain &&
    requestedDomain !== defaultDomain.toLowerCase() &&
    !requestedDomain.endsWith(`.${defaultDomain.toLowerCase()}`)
  ) {
    return NextResponse.json({ error: "Domain does not belong to this record" }, { status: 403 });
  }

  const { data: rootDomain } = subInfo?.domain
    ? await supabase.from("root_domains").select("zone_id").eq("domain", subInfo.domain).maybeSingle()
    : { data: null };

  const perm = await authorizeTokenScope(auth.context, {
    resource: "dns",
    operation: "READ",
    zoneId: rootDomain?.zone_id ?? null,
    domain: subInfo?.domain ?? null,
    hostname: requestedDomain,
    recordType: typeof record.type === "string" ? record.type.toUpperCase() : undefined,
  }, req);
  if (!perm.allowed) {
    return NextResponse.json({ error: perm.error }, { status: perm.status });
  }

  try {
    const result = await checkDnsPropagation(requestedDomain);
    return NextResponse.json(result);
  } catch {
    return NextResponse.json(
      { error: "Failed to check propagation" },
      { status: 500 },
    );
  }
}
