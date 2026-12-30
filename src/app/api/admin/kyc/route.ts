import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { requireAdmin } from "@/lib/admin-auth-guard";
import { logActivity } from "@/lib/activity";

export async function GET(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const { searchParams } = new URL(req.url);
  const status = (searchParams.get("status") ?? "ALL").toLowerCase();
  const search = (searchParams.get("search") ?? "").trim().toLowerCase();

  const { data: rows, error } = await supabase
    .from("kyc_verifications")
    .select("*, user:users!kyc_verifications_user_id_fkey(id, name, email, plan)")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  interface KycRow {
    id: string;
    user_id: string;
    full_name: string;
    date_of_birth: string;
    address: string;
    phone: string | null;
    purpose: string | null;
    id_type: string | null;
    id_number: string | null;
    id_front_url: string | null;
    id_back_url: string | null;
    verification_status: "pending" | "verified" | "rejected";
    rejection_reason: string | null;
    verified_at: string | null;
    verified_by: string | null;
    created_at: string;
    updated_at: string;
    user: { id: string; name: string | null; email: string; plan: string } | null;
  }

  const allRows = (rows ?? []) as KycRow[];

  const counts = {
    total: allRows.length,
    pending: allRows.filter((r) => r.verification_status === "pending").length,
    verified: allRows.filter((r) => r.verification_status === "verified").length,
    rejected: allRows.filter((r) => r.verification_status === "rejected").length,
  };

  const filtered = allRows.filter((r) => {
    const matchesStatus = status === "all" || r.verification_status === status;
    if (!matchesStatus) return false;
    if (!search) return true;
    const haystack = [
      r.full_name,
      r.phone ?? "",
      r.purpose ?? "",
      r.address ?? "",
      r.user?.email ?? "",
      r.user?.name ?? "",
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(search);
  });

  const verifications = filtered.map((r) => ({
    id: r.id,
    userId: r.user_id,
    fullName: r.full_name,
    dateOfBirth: r.date_of_birth,
    address: r.address,
    phone: r.phone,
    purpose: r.purpose,
    idType: r.id_type,
    idNumber: r.id_number,
    status: r.verification_status,
    rejectionReason: r.rejection_reason,
    verifiedAt: r.verified_at,
    verifiedBy: r.verified_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    user: r.user,
  }));

  return NextResponse.json({ verifications, counts });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const body = (await req.json()) as {
    id?: string;
    action?: "verify" | "reject" | "reset";
    rejectionReason?: string;
  };

  if (!body.id || !body.action) {
    return NextResponse.json(
      { error: "id and action are required" },
      { status: 400 },
    );
  }

  const now = new Date().toISOString();
  const updates: Record<string, unknown> = { updated_at: now };

  if (body.action === "verify") {
    updates.verification_status = "verified";
    updates.rejection_reason = null;
    updates.verified_at = now;
    updates.verified_by = auth.userId;
  } else if (body.action === "reject") {
    updates.verification_status = "rejected";
    updates.rejection_reason =
      body.rejectionReason?.trim() || "Rejected during administrative review";
    updates.verified_at = null;
    updates.verified_by = null;
  } else if (body.action === "reset") {
    updates.verification_status = "pending";
    updates.rejection_reason = null;
    updates.verified_at = null;
    updates.verified_by = null;
  } else {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }

  const { data: verification, error } = await supabase
    .from("kyc_verifications")
    .update(updates)
    .eq("id", body.id)
    .select("*")
    .single();

  if (error || !verification) {
    return NextResponse.json(
      { error: error?.message || "KYC record not found" },
      { status: error ? 500 : 404 },
    );
  }

  await logActivity({
    userId: auth.userId,
    event: "SECURITY_EVENT",
    metadata: {
      type: "ADMIN_KYC_REVIEWED",
      kycId: body.id,
      targetUserId: verification.user_id,
      action: body.action,
      status: verification.verification_status,
    },
    ip: req.headers.get("x-forwarded-for") ?? undefined,
    userAgent: req.headers.get("user-agent") ?? undefined,
  });

  return NextResponse.json({ verification });
}
