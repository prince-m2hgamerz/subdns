import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { authorizeTokenScope, resolveAuthContext } from "@/lib/get-user-id";
import { applyRateLimit } from "@/lib/rate-limit";
import { rateLimitResponse } from "@/lib/limit-errors";
import {
  advanceCertificateOrder,
  renewOrRetryCertificate,
  revokeOrDeleteAcmeCertificate,
  sanitizeCertificateForApi,
  type AcmeCertificateRow,
} from "@/lib/acme-service";
import { normalizeDnsName } from "@/lib/dns-validation";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await params;
  const { data: certRow } = await supabase
    .from("acme_certificates")
    .select("*")
    .eq("id", id)
    .eq("user_id", auth.context.userId)
    .maybeSingle();

  if (!certRow) {
    return NextResponse.json({ error: "Certificate not found" }, { status: 404 });
  }

  const cert = certRow as AcmeCertificateRow;
  const scope = await authorizeTokenScope(
    auth.context,
    {
      resource: "certificates",
      operation: "READ",
      zoneId: cert.zone_id,
      domain: cert.domain,
      hostname: normalizeDnsName(cert.common_name).replace(/^\*\./, ""),
      wildcard: cert.common_name.startsWith("*."),
    },
    req,
  );
  if (!scope.allowed) {
    return NextResponse.json({ error: scope.error }, { status: scope.status });
  }

  return NextResponse.json({
    certificate: sanitizeCertificateForApi(cert),
  });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rl = await applyRateLimit(req, "acme-advance", 20, 60, auth.context.userId);
  if (!rl.allowed) {
    return rateLimitResponse({
      service: "ACME TLS Certificates",
      item: "certificate validation",
      retryAfterSeconds: rl.resetSeconds || 60,
      headers: rl.headers,
    });
  }

  const { id } = await params;
  let body: { action?: "advance" | "finalize" | "retry" | "renew" } = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const action = body.action || "advance";

  if (action === "renew" || action === "retry") {
    const res = await renewOrRetryCertificate(id, auth.context, action, req);
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    return NextResponse.json(
      { certificate: res.certificate, message: res.message },
      { status: res.status },
    );
  }

  const res = await advanceCertificateOrder(id, auth.context, req);
  if (!res.ok) {
    return NextResponse.json(
      {
        error: res.error,
        ...(res.certificate ? { certificate: res.certificate } : {}),
      },
      { status: res.status },
    );
  }

  return NextResponse.json(
    {
      certificate: res.certificate,
      propagated: res.propagated,
      message: res.message,
    },
    { status: res.propagated ? 200 : 202 },
  );
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await params;
  const res = await revokeOrDeleteAcmeCertificate(id, auth.context, req);
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }

  return NextResponse.json({ success: true });
}
