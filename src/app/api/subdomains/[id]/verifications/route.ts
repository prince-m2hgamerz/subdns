import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { authorizeTokenScope, resolveAuthContext } from "@/lib/get-user-id";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  createPlatformVerification,
  listSubdomainVerifications,
} from "@/lib/platform-verifications";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await params;
  const { data: subdomain } = await supabase
    .from("subdomains")
    .select("id, user_id, name, domain")
    .eq("id", id)
    .eq("user_id", auth.context.userId)
    .single();

  if (!subdomain) {
    return NextResponse.json({ error: "Subdomain not found" }, { status: 404 });
  }

  const { data: rootDomain } = await supabase
    .from("root_domains")
    .select("zone_id")
    .eq("domain", subdomain.domain)
    .maybeSingle();

  const perm = await authorizeTokenScope(
    auth.context,
    {
      resource: "dns",
      operation: "READ",
      zoneId: rootDomain?.zone_id ?? null,
      domain: subdomain.domain,
      hostname: `${subdomain.name}.${subdomain.domain}`,
      recordType: "TXT",
    },
    req,
  );
  if (!perm.allowed) {
    return NextResponse.json({ error: perm.error }, { status: perm.status });
  }

  const result = await listSubdomainVerifications(auth.context.userId, id);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ verifications: result.verifications });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rl = await applyRateLimit(req, "platform-verification", 20, 300, auth.context.userId);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many verification requests. Please wait before trying again." },
      { status: 429, headers: rl.headers },
    );
  }

  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const provider = typeof body?.provider === "string" ? body.provider : "";
  const value = typeof body?.value === "string" ? body.value : "";
  const targetHostname =
    typeof body?.targetHostname === "string" ? body.targetHostname : undefined;

  const result = await createPlatformVerification({
    subdomainId: id,
    provider,
    value,
    targetHostname,
    authContext: auth.context,
    req,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json(
    {
      verification: result.verification,
      message: result.message,
    },
    { status: result.status },
  );
}
