import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { requireAdmin } from "@/lib/admin-auth-guard";
import {
  adminReviewVerification,
  sanitizeVerificationRow,
  type DomainVerificationRow,
} from "@/lib/platform-verifications";

export async function GET(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const url = new URL(req.url);
  const status = (url.searchParams.get("status") || "").trim().toUpperCase();
  const provider = (url.searchParams.get("provider") || "").trim().toLowerCase();

  let query = supabase
    .from("domain_verifications")
    .select("*, user:users(id, name, email), subdomain:subdomains(id, name, domain, full_domain, status)")
    .order("created_at", { ascending: false });

  if (status && status !== "ALL") {
    query = query.eq("status", status);
  }
  if (provider && provider !== "all") {
    query = query.eq("provider", provider);
  }

  const { data, error } = await query.limit(200);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const rows = ((data ?? []) as Array<
    DomainVerificationRow & {
      user?: { id: string; name: string | null; email: string } | null;
      subdomain?: { id: string; name: string; domain: string; full_domain: string; status: string } | null;
    }
  >).map((row) => ({
    ...sanitizeVerificationRow(row),
    user: row.user ?? null,
    subdomain: row.subdomain ?? null,
  }));

  return NextResponse.json({ verifications: rows });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const body = await req.json().catch(() => ({}));
  const id = typeof body?.id === "string" ? body.id.trim() : "";
  const action = typeof body?.action === "string" ? body.action.trim().toLowerCase() : "";
  const reviewNote = typeof body?.reviewNote === "string" ? body.reviewNote.trim() : null;

  if (!id || !["approve", "reject", "revoke"].includes(action)) {
    return NextResponse.json(
      { error: 'id and action ("approve" | "reject" | "revoke") are required' },
      { status: 400 },
    );
  }

  const result = await adminReviewVerification({
    verificationId: id,
    action: action as "approve" | "reject" | "revoke",
    reviewNote,
    adminUserId: auth.userId || "",
    req,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ verification: result.verification });
}
