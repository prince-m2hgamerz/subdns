import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getUserId } from "@/lib/get-user-id";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notifications";
import { sendCustomAdminEmail, sendNotificationEmail } from "@/lib/email";
import { parseSupportAttachments, SUPPORT_STATUSES, type ParsedAttachment } from "@/lib/support";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await getUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  const [{ data: actor }, { data: ticket }] = await Promise.all([
    supabase.from("users").select("id, role, name, email").eq("id", userId).maybeSingle(),
    supabase.from("support_tickets").select("*").eq("id", id).maybeSingle(),
  ]);

  if (!ticket) {
    return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
  }

  const isAdmin = actor?.role === "ADMIN" || actor?.role === "SUPER_ADMIN";
  const isOwner =
    ticket.user_id === userId ||
    (Boolean(actor?.email) && ticket.contact_email === actor?.email);

  if (!isAdmin && !isOwner) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const contentType = req.headers.get("content-type") || "";
  let messageText = "";
  let isInternal = false;
  let nextStatus: string | null = null;
  let parsedAttachments: ParsedAttachment[] = [];

  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    messageText = String(form.get("message") || "").trim();
    isInternal = String(form.get("isInternal") || "").toLowerCase() === "true";
    const statusRaw = String(form.get("status") || "").trim().toUpperCase();
    if (statusRaw) nextStatus = statusRaw;

    const attResult = await parseSupportAttachments(form.getAll("attachments"));
    if (!attResult.ok) {
      return NextResponse.json({ error: attResult.error }, { status: 400 });
    }
    parsedAttachments = attResult.attachments;
  } else {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    messageText = typeof body.message === "string" ? body.message.trim() : "";
    isInternal = body.isInternal === true;
    if (typeof body.status === "string" && body.status.trim()) {
      nextStatus = body.status.trim().toUpperCase();
    }
  }

  if (isInternal && !isAdmin) {
    return NextResponse.json({ error: "Only administrators can add internal notes" }, { status: 403 });
  }

  if (!messageText || messageText.length > 10000) {
    return NextResponse.json(
      { error: "Reply message is required and must be under 10,000 characters." },
      { status: 400 },
    );
  }

  if (nextStatus && !(SUPPORT_STATUSES as readonly string[]).includes(nextStatus)) {
    return NextResponse.json({ error: "Invalid status value" }, { status: 400 });
  }

  if (nextStatus && !isAdmin) {
    return NextResponse.json({ error: "Only administrators can override reply status" }, { status: 403 });
  }

  const senderRole = isAdmin && !isOwner ? "ADMIN" : isAdmin ? "ADMIN" : "USER";
  const senderName =
    senderRole === "ADMIN"
      ? `${actor?.name || "SubDNS Support"} (Staff)`
      : actor?.name || ticket.contact_name;

  const { data: msgRow, error: msgErr } = await supabase
    .from("support_messages")
    .insert({
      ticket_id: id,
      sender_id: userId,
      sender_role: senderRole,
      sender_name: senderName,
      message: messageText,
      is_internal: isInternal,
    })
    .select("*")
    .single();

  if (msgErr || !msgRow) {
    return NextResponse.json({ error: msgErr?.message || "Failed to post reply" }, { status: 500 });
  }

  if (parsedAttachments.length > 0) {
    await supabase.from("support_attachments").insert(
      parsedAttachments.map((att) => ({
        ticket_id: id,
        message_id: msgRow.id,
        uploader_id: userId,
        file_name: att.fileName,
        mime_type: att.mimeType,
        file_size: att.fileSize,
        content_base64: att.contentBase64,
      })),
    );
  }

  const nowIso = new Date().toISOString();
  const computedStatus =
    nextStatus ??
    (isInternal
      ? ticket.status
      : senderRole === "ADMIN"
        ? "WAITING_ON_USER"
        : ticket.status === "RESOLVED" || ticket.status === "CLOSED" || ticket.status === "WAITING_ON_USER"
          ? "OPEN"
          : ticket.status);

  const ticketUpdate: Record<string, unknown> = {
    updated_at: nowIso,
    status: computedStatus,
  };
  if (!isInternal) {
    ticketUpdate.last_reply_by = senderRole;
    ticketUpdate.last_message_at = nowIso;
    if (computedStatus === "RESOLVED" || computedStatus === "CLOSED") {
      ticketUpdate.resolved_at = nowIso;
    } else if (computedStatus === "OPEN") {
      ticketUpdate.resolved_at = null;
    }
  }

  await supabase.from("support_tickets").update(ticketUpdate).eq("id", id);

  await logActivity({
    userId,
    type: "SUPPORT_TICKET_REPLIED",
    description: `${isInternal ? "Internal note" : "Reply"} on ticket ${ticket.ticket_number}`,
    metadata: { ticketId: id, ticketNumber: ticket.ticket_number, isInternal, status: computedStatus },
  });

  if (!isInternal) {
    const preview = messageText.slice(0, 600);
    if (senderRole === "ADMIN") {
      if (ticket.user_id) {
        try {
          await notify(ticket.user_id, "support_ticket_reply", {
            ticketId: ticket.id,
            ticketNumber: ticket.ticket_number,
            subject: ticket.subject,
            senderName,
            preview,
            status: computedStatus,
          });
        } catch {
          // Ignore notification error
        }
      } else if (ticket.contact_email) {
        try {
          await sendNotificationEmail(
            ticket.contact_email,
            "support_ticket_reply",
            {
              ticketId: ticket.id,
              ticketNumber: ticket.ticket_number,
              subject: ticket.subject,
              senderName,
              preview,
              status: computedStatus,
            },
            { mode: "notification" },
          );
        } catch {
          // Ignore error
        }
      }
    } else {
      const staffInbox = process.env.SUPPORT_EMAIL || process.env.ADMIN_EMAIL;
      if (staffInbox && staffInbox !== ticket.contact_email) {
        try {
          await sendCustomAdminEmail({
            to: staffInbox,
            subject: `[${ticket.ticket_number}] User replied: ${ticket.subject}`,
            heading: `New user reply on ${ticket.ticket_number}`,
            eyebrow: ticket.priority,
            message: `From: ${ticket.contact_name} (${ticket.contact_email})\n\n${preview}`,
            ctaLabel: "Reply in Admin Support",
            ctaUrl: "/admin/support",
            mode: "individual",
          });
        } catch {
          // Ignore error
        }
      }
    }
  }

  return NextResponse.json({ message: msgRow, status: computedStatus }, { status: 201 });
}
