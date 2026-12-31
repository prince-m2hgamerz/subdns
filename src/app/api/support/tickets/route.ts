import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getUserId } from "@/lib/get-user-id";
import { requireAdmin } from "@/lib/admin-auth-guard";
import { getEffectiveUserPlan } from "@/lib/subscription";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notifications";
import { sendCustomAdminEmail } from "@/lib/email";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  SUPPORT_CATEGORIES,
  SUPPORT_PRIORITIES,
  generateTicketNumber,
  parseSupportAttachments,
  type ParsedAttachment,
  type SupportCategory,
  type SupportPriority,
} from "@/lib/support";

export async function GET(req: NextRequest) {
  const userId = await getUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const scope = searchParams.get("scope");
  const statusFilter = searchParams.get("status") || "";
  const categoryFilter = searchParams.get("category") || "";
  const priorityFilter = searchParams.get("priority") || "";
  const search = (searchParams.get("q") || "").trim().toLowerCase();

  let isAdminScope = false;
  if (scope === "admin") {
    const auth = await requireAdmin();
    if (!auth.allowed) return auth.response;
    isAdminScope = true;
  }

  let query = supabase
    .from("support_tickets")
    .select("*")
    .order("last_message_at", { ascending: false })
    .limit(200);

  if (!isAdminScope) {
    query = query.eq("user_id", userId);
  }

  if (statusFilter && statusFilter !== "ALL") {
    query = query.eq("status", statusFilter);
  }
  if (categoryFilter && categoryFilter !== "ALL") {
    query = query.eq("category", categoryFilter);
  }
  if (priorityFilter && priorityFilter !== "ALL") {
    query = query.eq("priority", priorityFilter);
  }

  const { data: tickets, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  let list = tickets ?? [];
  if (search) {
    list = list.filter(
      (t) =>
        t.ticket_number.toLowerCase().includes(search) ||
        t.subject.toLowerCase().includes(search) ||
        t.contact_email.toLowerCase().includes(search) ||
        t.contact_name.toLowerCase().includes(search),
    );
  }

  const allRows = tickets ?? [];
  const counts = {
    total: allRows.length,
    open: allRows.filter((t) => t.status === "OPEN").length,
    inProgress: allRows.filter((t) => t.status === "IN_PROGRESS").length,
    waitingOnUser: allRows.filter((t) => t.status === "WAITING_ON_USER").length,
    resolved: allRows.filter((t) => t.status === "RESOLVED" || t.status === "CLOSED").length,
    priority: allRows.filter((t) => t.priority === "HIGH" || t.priority === "URGENT").length,
  };

  return NextResponse.json({ tickets: list, counts });
}

export async function POST(req: NextRequest) {
  const userId = await getUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const ticketRl = await applyRateLimit(req, "support-ticket-create", 6, 900, userId);
  if (!ticketRl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded for opening support tickets. Please wait." },
      { status: 429, headers: ticketRl.headers },
    );
  }

  const { data: user } = await supabase
    .from("users")
    .select("id, name, email")
    .eq("id", userId)
    .single();

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const contentType = req.headers.get("content-type") || "";
  let subject = "";
  let category: SupportCategory = "GENERAL";
  let requestedPriority: SupportPriority = "NORMAL";
  let message = "";
  let parsedAttachments: ParsedAttachment[] = [];

  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    subject = String(form.get("subject") || "").trim();
    const rawCategory = String(form.get("category") || "GENERAL").toUpperCase();
    const rawPriority = String(form.get("priority") || "NORMAL").toUpperCase();
    message = String(form.get("message") || "").trim();

    if ((SUPPORT_CATEGORIES as readonly string[]).includes(rawCategory)) {
      category = rawCategory as SupportCategory;
    }
    if ((SUPPORT_PRIORITIES as readonly string[]).includes(rawPriority)) {
      requestedPriority = rawPriority as SupportPriority;
    }

    const attResult = await parseSupportAttachments(form.getAll("attachments"));
    if (!attResult.ok) {
      return NextResponse.json({ error: attResult.error }, { status: 400 });
    }
    parsedAttachments = attResult.attachments;
  } else {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    subject = typeof body.subject === "string" ? body.subject.trim() : "";
    const rawCategory = typeof body.category === "string" ? body.category.toUpperCase() : "GENERAL";
    const rawPriority = typeof body.priority === "string" ? body.priority.toUpperCase() : "NORMAL";
    message = typeof body.message === "string" ? body.message.trim() : "";

    if ((SUPPORT_CATEGORIES as readonly string[]).includes(rawCategory)) {
      category = rawCategory as SupportCategory;
    }
    if ((SUPPORT_PRIORITIES as readonly string[]).includes(rawPriority)) {
      requestedPriority = rawPriority as SupportPriority;
    }
  }

  if (!subject || subject.length < 3 || subject.length > 200) {
    return NextResponse.json(
      { error: "Subject must be between 3 and 200 characters." },
      { status: 400 },
    );
  }
  if (!message || message.length < 5 || message.length > 10000) {
    return NextResponse.json(
      { error: "Message must be between 5 and 10,000 characters." },
      { status: 400 },
    );
  }

  // Enforce plan-based Priority Support (Gold gets HIGH/URGENT routing)
  const effective = await getEffectiveUserPlan(userId);
  let priority: SupportPriority = requestedPriority;
  if (!effective.plan.allowPrioritySupport && (priority === "HIGH" || priority === "URGENT")) {
    priority = "NORMAL";
  } else if (effective.plan.allowPrioritySupport && priority === "NORMAL") {
    priority = "HIGH";
  }

  const ticketNumber = generateTicketNumber();
  const { data: ticket, error: ticketErr } = await supabase
    .from("support_tickets")
    .insert({
      ticket_number: ticketNumber,
      user_id: userId,
      contact_name: user.name || user.email.split("@")[0],
      contact_email: user.email,
      subject,
      category,
      priority,
      status: "OPEN",
      last_reply_by: "USER",
    })
    .select("*")
    .single();

  if (ticketErr || !ticket) {
    return NextResponse.json(
      { error: ticketErr?.message || "Failed to create support ticket" },
      { status: 500 },
    );
  }

  const { data: msgRow, error: msgErr } = await supabase
    .from("support_messages")
    .insert({
      ticket_id: ticket.id,
      sender_id: userId,
      sender_role: "USER",
      sender_name: user.name || user.email,
      message,
      is_internal: false,
    })
    .select("id")
    .single();

  if (msgErr || !msgRow) {
    return NextResponse.json({ error: msgErr?.message || "Failed to save initial message" }, { status: 500 });
  }

  if (parsedAttachments.length > 0) {
    await supabase.from("support_attachments").insert(
      parsedAttachments.map((att) => ({
        ticket_id: ticket.id,
        message_id: msgRow.id,
        uploader_id: userId,
        file_name: att.fileName,
        mime_type: att.mimeType,
        file_size: att.fileSize,
        content_base64: att.contentBase64,
      })),
    );
  }

  await logActivity({
    userId,
    type: "SUPPORT_TICKET_CREATED",
    description: `Opened support ticket ${ticketNumber}: ${subject}`,
    metadata: { ticketId: ticket.id, ticketNumber, category, priority },
    ip: req.headers.get("x-forwarded-for") ?? undefined,
    userAgent: req.headers.get("user-agent") ?? undefined,
  });

  try {
    await notify(userId, "support_ticket_created", {
      ticketId: ticket.id,
      ticketNumber,
      subject,
      category,
      priority,
    });
  } catch {
    // Do not fail ticket creation on mail transport error
  }

  const staffInbox = process.env.SUPPORT_EMAIL || process.env.ADMIN_EMAIL;
  if (staffInbox && staffInbox !== user.email) {
    try {
      await sendCustomAdminEmail({
        to: staffInbox,
        subject: `[${priority}] New Support Ticket ${ticketNumber}: ${subject}`,
        heading: `New ticket ${ticketNumber}`,
        eyebrow: `${priority} · ${category}`,
        message: `From: ${user.name || "User"} (${user.email})\nPlan: ${effective.plan.name}\n\n${message}`,
        ctaLabel: "Open Admin Support",
        ctaUrl: "/admin/support",
        mode: "individual",
      });
    } catch {
      // Optional staff alert failure ignored cleanly
    }
  }

  return NextResponse.json({ ticket }, { status: 201 });
}
