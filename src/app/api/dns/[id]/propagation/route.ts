import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getUserId } from "@/lib/get-user-id";
import { checkDnsPropagation } from "@/lib/cloudflare";

const HOSTNAME_REGEX =
  /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await getUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  const { data: record } = await supabase
    .from("dns_records")
    .select("id, name, subdomains!inner(user_id, name, domain, full_domain)")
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
