import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getUserId } from "@/lib/get-user-id";
import { notify } from "@/lib/notifications";
import { logActivity } from "@/lib/activity";
import { SUPPORT_CATEGORIES, SUPPORT_PRIORITIES, SUPPORT_STATUSES } from "@/lib/support";

async function resolveTicketAccess(ticketId: string, userId: string) {
  const [{ data: actor }, { data: ticket }] = await Promise.all([
    supabase.from("users").select("role, email, name").eq("id", userId).maybeSingle(),
    supabase.from("support_tickets").select("*").eq("id", ticketId).maybeSingle(),
  ]);

  if (!ticket) {
    return { allowed: false as const, status: 404 as const };
  }

  const isAdmin = actor?.role === "ADMIN" || actor?.role === "SUPER_ADMIN";
  const isOwner =
    ticket.user_id === userId ||
    (Boolean(actor?.email) && ticket.contact_email === actor?.email);

  if (!isAdmin && !isOwner) {
    return { allowed: false as const, status: 403 as const };
  }

  return { allowed: true as const, isAdmin, isOwner, actor, ticket };
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await getUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const access = await resolveTicketAccess(id, userId);
  if (!access.allowed) {
    return NextResponse.json(
      { error: access.status === 404 ? "Ticket not found" : "Forbidden" },
      { status: access.status },
    );
  }

  let msgQuery = supabase
    .from("support_messages")
    .select("*")
    .eq("ticket_id", id)
    .order("created_at", { ascending: true });

  if (!access.isAdmin) {
    msgQuery = msgQuery.eq("is_internal", false);
  }

  const [{ data: messages }, { data: attachments }] = await Promise.all([
    msgQuery,
    supabase
      .from("support_attachments")
      .select("id, message_id, file_name, mime_type, file_size, created_at")
      .eq("ticket_id", id)
      .order("created_at", { ascending: true }),
  ]);

  const attWithUrls = (attachments ?? []).map((a) => ({
    ...a,
    downloadUrl: `/api/support/attachments/${a.id}`,
  }));

  return NextResponse.json({
    ticket: access.ticket,
    messages: messages ?? [],
    attachments: attWithUrls,
  });
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await getUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const access = await resolveTicketAccess(id, userId);
  if (!access.allowed) {
    return NextResponse.json(
      { error: access.status === 404 ? "Ticket not found" : "Forbidden" },
      { status: access.status },
    );
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const update: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  if (body.status !== undefined) {
    const nextStatus = String(body.status).toUpperCase();
    if (!(SUPPORT_STATUSES as readonly string[]).includes(nextStatus)) {
      return NextResponse.json({ error: "Invalid ticket status" }, { status: 400 });
    }
    if (!access.isAdmin && nextStatus !== "CLOSED" && nextStatus !== "OPEN") {
      return NextResponse.json(
        { error: "Only administrators can transition to this status" },
        { status: 403 },
      );
    }
    update.status = nextStatus;
    if (nextStatus === "RESOLVED" || nextStatus === "CLOSED") {
      update.resolved_at = new Date().toISOString();
    } else if (nextStatus === "OPEN") {
      update.resolved_at = null;
    }
  }

  if (body.priority !== undefined) {
    if (!access.isAdmin) {
      return NextResponse.json({ error: "Only administrators can change priority" }, { status: 403 });
    }
    const nextPriority = String(body.priority).toUpperCase();
    if (!(SUPPORT_PRIORITIES as readonly string[]).includes(nextPriority)) {
      return NextResponse.json({ error: "Invalid priority" }, { status: 400 });
    }
    update.priority = nextPriority;
  }

  if (body.category !== undefined) {
    if (!access.isAdmin) {
      return NextResponse.json({ error: "Only administrators can change category" }, { status: 403 });
    }
    const nextCat = String(body.category).toUpperCase();
    if (!(SUPPORT_CATEGORIES as readonly string[]).includes(nextCat)) {
      return NextResponse.json({ error: "Invalid category" }, { status: 400 });
    }
    update.category = nextCat;
  }

  const { data: updated, error } = await supabase
    .from("support_tickets")
    .update(update)
    .eq("id", id)
    .select("*")
    .single();

  if (error || !updated) {
    return NextResponse.json({ error: error?.message || "Update failed" }, { status: 500 });
  }

  await logActivity({
    userId,
    type: "SUPPORT_TICKET_UPDATED",
    description: `Updated ticket ${updated.ticket_number}: status=${updated.status}`,
    metadata: { ticketId: id, status: updated.status, priority: updated.priority },
  });

  if (updated.user_id && update.status && update.status !== access.ticket.status) {
    try {
      await notify(updated.user_id, "support_ticket_status", {
        ticketId: updated.id,
        ticketNumber: updated.ticket_number,
        subject: updated.subject,
        status: updated.status,
      });
    } catch {
      // Ignore notification failure
    }
  }

  return NextResponse.json({ ticket: updated });
}
