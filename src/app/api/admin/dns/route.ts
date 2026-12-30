import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import {
  createDnsRecord as cfCreate,
  deleteDnsRecord as cfDelete,
  detectDuplicateRecords,
  validateDnsRecord,
} from "@/lib/cloudflare";
import { logActivity } from "@/lib/activity";
import { requireAdmin } from "@/lib/admin-auth-guard";

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const { data: records, error } = await supabase
    .from("dns_records")
    .select("*, subdomain:subdomains(name, domain, user_id)")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json(records);
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const { subdomainId, type, name, content, ttl = 1, priority, proxied = false } = await req.json();

  if (!subdomainId || !type || !content) {
    return NextResponse.json(
      { error: "subdomainId, type, and content are required" },
      { status: 400 }
    );
  }

  const validation = await validateDnsRecord(type, content);
  if (!validation.valid) {
    return NextResponse.json(
      { error: validation.error || `Invalid ${type} record value` },
      { status: 400 }
    );
  }

  const { data: subdomain } = await supabase
    .from("subdomains")
    .select("id, name, domain, cloudflare_id")
    .eq("id", subdomainId)
    .single();

  if (!subdomain) {
    return NextResponse.json({ error: "Subdomain not found" }, { status: 404 });
  }

  const isDuplicate = await detectDuplicateRecords(
    type,
    name ?? subdomain.name,
    content
  );

  if (isDuplicate) {
    return NextResponse.json({ error: "This DNS record already exists" }, { status: 409 });
  }

  const cfPayload: Record<string, unknown> = {
    type,
    name: name ?? subdomain.name,
    content,
    proxied,
    ttl,
  };
  if (priority !== undefined && priority !== null) cfPayload.priority = priority;

  try {
    const cfRecord = await cfCreate(cfPayload as Parameters<typeof cfCreate>[0]);

    const insertPayload: Record<string, unknown> = {
      type,
      name: name ?? subdomain.name,
      content,
      ttl,
      proxied,
      status: "ACTIVE",
      cloudflare_id: cfRecord.result?.id ?? "",
      subdomain_id: subdomainId,
    };
    if (priority !== undefined && priority !== null) insertPayload.priority = priority;

    const { data: record, error: insertError } = await supabase
      .from("dns_records")
      .insert(insertPayload)
      .select("*")
      .single();

    if (insertError) {
      return NextResponse.json({ error: insertError.message }, { status: 500 });
    }

    await logActivity({
      userId: auth.userId,
      event: "ADMIN_DNS_CREATED",
      metadata: { subdomainId, type, name, content },
      ip: req.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req.headers.get("user-agent") ?? undefined,
    });

    return NextResponse.json({ record }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create DNS record";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const id = new URL(req.url).searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Record id is required" }, { status: 400 });
  }

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("dns_records")
      .select("id, cloudflare_id, subdomain_id, type, name, content")
      .eq("id", id)
      .single();

    if (fetchError || !existing) {
      return NextResponse.json({ error: "DNS record not found" }, { status: 404 });
    }

    if (existing.cloudflare_id) {
      await cfDelete(existing.cloudflare_id).catch(() => null);
    }

    const { error: deleteError } = await supabase
      .from("dns_records")
      .delete()
      .eq("id", id);

    if (deleteError) {
      return NextResponse.json({ error: deleteError.message }, { status: 500 });
    }

    await logActivity({
      userId: auth.userId,
      subdomainId: existing.subdomain_id ?? undefined,
      event: "ADMIN_DNS_DELETED",
      metadata: {
        recordId: existing.id,
        type: existing.type,
        name: existing.name,
        content: existing.content,
      },
      ip: req.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req.headers.get("user-agent") ?? undefined,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete DNS record";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
