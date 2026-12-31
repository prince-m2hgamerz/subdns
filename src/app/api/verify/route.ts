import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAnon } from "@/lib/supabase";

function maskEmail(email: string | null): string | null {
  if (!email) return null;
  const parts = email.split("@");
  if (parts.length !== 2) return null;
  const [local, domain] = parts;
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, "utf-8"), Buffer.from(b, "utf-8"));
}

async function computeHmacHex(keySecret: string, data: Uint8Array): Promise<string> {
  const encoder = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(keySecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuf = await crypto.subtle.sign("HMAC", cryptoKey, data as unknown as BufferSource);
  return Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function GET(req: NextRequest) {
  try {
    const certId = req.nextUrl.searchParams.get("cert");
    if (!certId) {
      return NextResponse.json({ error: "Missing cert parameter" }, { status: 400 });
    }

    const supabaseAnon = getSupabaseAnon();
    if (!supabaseAnon) {
      return NextResponse.json({ error: "Verification service unavailable" }, { status: 503 });
    }

    const { data: cert, error } = await supabaseAnon
      .from("certificates")
      .select("*")
      .eq("cert_id", certId)
      .single();

    if (error || !cert) {
      return NextResponse.json({ error: "Certificate not found" }, { status: 404 });
    }

    const payload = {
      subdomain: cert.subdomain_name,
      domain: cert.domain,
      fullDomain: cert.full_domain,
      target: cert.target,
      status: cert.status,
      dnsMode: cert.dns_mode,
      ownerId: cert.subdomain_id,
      issuedAt: new Date(cert.issued_at).toISOString(),
      issuer: "SubDNS",
    };

    const encoder = new TextEncoder();
    const messageData = encoder.encode(JSON.stringify(payload));
    const candidateKeys = [
      process.env.CLOUDFLARE_API_TOKEN,
      process.env.NEXTAUTH_SECRET,
      process.env.SUPABASE_SERVICE_ROLE,
    ].filter((k): k is string => Boolean(k));

    if (candidateKeys.length === 0) {
      return NextResponse.json({ error: "Verification service misconfigured" }, { status: 503 });
    }

    let valid = false;
    for (const keySecret of candidateKeys) {
      const computedSig = await computeHmacHex(keySecret, messageData);
      if (typeof cert.signature === "string" && timingSafeHexEqual(computedSig, cert.signature)) {
        valid = true;
        break;
      }
    }

    return NextResponse.json({
      valid,
      certificate: {
        certId: cert.cert_id,
        ownerName: cert.owner_name,
        ownerEmail: maskEmail(cert.owner_email),
        subdomain: cert.subdomain_name,
        domain: cert.domain,
        fullDomain: cert.full_domain,
        target: cert.target,
        status: cert.status,
        dnsMode: cert.dns_mode,
        issuedAt: new Date(cert.issued_at).toISOString(),
      },
    });
  } catch (error: unknown) {
    console.error("Verify error:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Verification failed" }, { status: 500 });
  }
}
