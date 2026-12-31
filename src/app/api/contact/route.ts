import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { logActivity } from "@/lib/activity";
import { getUserId } from "@/lib/get-user-id";
import { camelCaseKeys } from "@/lib/transform";
import { notify } from "@/lib/notifications";
import { sendCustomAdminEmail, sendNotificationEmail } from "@/lib/email";
import { generateTicketNumber, SUPPORT_CATEGORIES, type SupportCategory } from "@/lib/support";

export async function POST(req: NextRequest) {
  const { name, email, subject, message, category: rawCategory } = await req.json();

  if (!name || !email || !subject || !message) {
    return NextResponse.json({ error: "All fields are required" }, { status: 400 });
  }

  const userId = await getUserId(req);
  const ip = req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || undefined;
  const userAgent = req.headers.get("user-agent") || undefined;

  const { data: contact } = await supabase
    .from("contact_messages")
    .insert({ name, email, subject, message, user_id: userId })
    .select("id")
    .single();

  const normalizedCat =
    typeof rawCategory === "string" &&
    (SUPPORT_CATEGORIES as readonly string[]).includes(rawCategory.toUpperCase())
      ? (rawCategory.toUpperCase() as SupportCategory)
      : "GENERAL";

  const ticketNumber = generateTicketNumber();
  const { data: ticket } = await supabase
    .from("support_tickets")
    .insert({
      ticket_number: ticketNumber,
      user_id: userId,
      contact_name: name,
      contact_email: email,
      subject,
      category: normalizedCat,
      priority: "NORMAL",
      status: "OPEN",
      last_reply_by: "USER",
    })
    .select("id, ticket_number")
    .maybeSingle();

  if (ticket?.id) {
    await supabase.from("support_messages").insert({
      ticket_id: ticket.id,
      sender_id: userId,
      sender_role: "USER",
      sender_name: name,
      message,
      is_internal: false,
    });
  }

  await logActivity({
    userId: userId || undefined,
    type: "CONTACT_SENT",
    description: `Contact & ticket ${ticketNumber}: ${subject}`,
    ip,
    userAgent,
    metadata: { contactId: contact?.id, ticketId: ticket?.id, ticketNumber, name, email },
  });

  if (userId && ticket?.id) {
    try {
      await notify(userId, "support_ticket_created", {
        ticketId: ticket.id,
        ticketNumber,
        subject,
        category: normalizedCat,
        priority: "NORMAL",
      });
    } catch {}
  } else if (email && ticket?.id) {
    try {
      await sendNotificationEmail(
        email,
        "support_ticket_created",
        {
          ticketId: ticket.id,
          ticketNumber,
          subject,
          category: normalizedCat,
          priority: "NORMAL",
        },
        { mode: "notification" },
      );
    } catch {}
  }

  const staffInbox = process.env.SUPPORT_EMAIL || process.env.ADMIN_EMAIL;
  if (staffInbox && staffInbox !== email) {
    try {
      await sendCustomAdminEmail({
        to: staffInbox,
        subject: `New Contact Ticket ${ticketNumber}: ${subject}`,
        heading: `New ticket ${ticketNumber}`,
        eyebrow: normalizedCat,
        message: `From: ${name} (${email})\n\n${message}`,
        ctaLabel: "Open Admin Support",
        ctaUrl: "/admin/support",
        mode: "individual",
      });
    } catch {}
  }

  return NextResponse.json({
    success: true,
    id: contact?.id,
    ticketId: ticket?.id,
    ticketNumber,
  });
}

export async function GET(req: NextRequest) {
  const userId = await getUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data: user } = await supabase
    .from("users")
    .select("role")
    .eq("id", userId)
    .single();
  if (!user || (user.role !== "ADMIN" && user.role !== "SUPER_ADMIN")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");

  let query = supabase
    .from("contact_messages")
    .select("*, users(name, email)")
    .order("created_at", { ascending: false });

  if (status) {
    query = query.eq("status", status);
  }

  const { data: messages } = await query;

  return NextResponse.json({ messages: camelCaseKeys(messages) });
}
