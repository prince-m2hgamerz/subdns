import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { requireAdmin } from "@/lib/admin-auth-guard";
import { logActivity } from "@/lib/activity";
import { isPlaceholderEmail } from "@/lib/sms";
import { sendCustomAdminEmail, sendNotificationEmail, type EmailTemplate } from "@/lib/email";

type AudienceSegment = "ALL" | "ACTIVE" | "BRONZE" | "SILVER" | "GOLD" | "SELECTED";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const { data: users } = await supabase
    .from("users")
    .select("id, name, email, plan, is_banned, created_at")
    .order("created_at", { ascending: false });

  const eligibleUsers = (users ?? []).filter(
    (u) => Boolean(u.email) && !isPlaceholderEmail(u.email),
  );

  const counts = {
    all: eligibleUsers.length,
    active: eligibleUsers.filter((u) => !u.is_banned).length,
    bronze: eligibleUsers.filter((u) => !u.is_banned && (u.plan || "BRONZE").toUpperCase() === "BRONZE").length,
    silver: eligibleUsers.filter((u) => !u.is_banned && (u.plan || "").toUpperCase() === "SILVER").length,
    gold: eligibleUsers.filter((u) => !u.is_banned && (u.plan || "").toUpperCase() === "GOLD").length,
  };

  let logs: Array<Record<string, unknown>> = [];
  try {
    const { data, error } = await supabase
      .from("email_logs")
      .select("id, recipient_email, recipient_user_id, subject, template, mode, status, error_message, created_at")
      .order("created_at", { ascending: false })
      .limit(40);
    if (!error && Array.isArray(data)) {
      logs = data;
    }
  } catch {
    logs = [];
  }

  return NextResponse.json({
    users: eligibleUsers.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      plan: (u.plan || "BRONZE").toUpperCase(),
      isBanned: Boolean(u.is_banned),
    })),
    counts,
    logs,
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const body = (await req.json().catch(() => null)) as {
    mode?: string;
    userId?: string;
    to?: string;
    segment?: AudienceSegment;
    userIds?: string[];
    subject?: string;
    heading?: string;
    eyebrow?: string;
    message?: string;
    ctaLabel?: string;
    ctaUrl?: string;
    testTemplate?: EmailTemplate;
  } | null;

  if (!body) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  if (body.mode === "test_template") {
    const targetEmail = (body.to || "").trim();
    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      return NextResponse.json({ error: "Valid recipient email required" }, { status: 400 });
    }
    const tpl = body.testTemplate || "onboarding";
    const ok = await sendNotificationEmail(
      targetEmail,
      tpl,
      {
        name: "demo-app",
        domain: "m2hio.in",
        subdomainId: "demo-id",
        subdomainName: "demo-app.m2hio.in",
        target: "192.0.2.42",
        dnsMode: "STANDARD",
        recordType: "A",
        recordName: "@",
        recordContent: "192.0.2.42",
        keyName: "ci-deploy-key",
        oldPlan: "BRONZE",
        plan: "SILVER",
        orderId: "order_demo_123",
        dueDate: new Date(Date.now() + 2 * 86400_000).toDateString(),
        daysRemaining: 2,
        reportId: "RPT-104",
        reportSubject: "DNS configuration verification",
        status: "RESOLVED",
        statusCode: 502,
        checkedAt: new Date().toUTCString(),
        provider: "Google OAuth",
        loginAt: new Date().toUTCString(),
        ip: "203.0.113.10",
      },
      { sentBy: auth.userId, mode: "individual" },
    );

    return NextResponse.json({ success: ok, total: 1, sent: ok ? 1 : 0, failed: ok ? 0 : 1 });
  }

  const subject = (body.subject || "").trim();
  const message = (body.message || "").trim();

  if (!subject || !message) {
    return NextResponse.json(
      { error: "Subject and message are required" },
      { status: 400 },
    );
  }

  const common = {
    subject,
    heading: (body.heading || subject).trim(),
    eyebrow: body.eyebrow?.trim() || "Announcement",
    message,
    ctaLabel: body.ctaLabel?.trim() || undefined,
    ctaUrl: body.ctaUrl?.trim() || undefined,
    sentBy: auth.userId,
  };

  if (body.mode === "individual") {
    let recipientEmail = (body.to || "").trim();
    let recipientUserId: string | null = null;

    if (body.userId) {
      const { data: u } = await supabase
        .from("users")
        .select("id, email")
        .eq("id", body.userId)
        .maybeSingle();
      if (!u || !u.email) {
        return NextResponse.json({ error: "Selected user not found" }, { status: 404 });
      }
      if (isPlaceholderEmail(u.email)) {
        return NextResponse.json({ error: "Phone-only account has no deliverable email" }, { status: 400 });
      }
      recipientEmail = u.email;
      recipientUserId = u.id;
    }

    if (!recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
      return NextResponse.json({ error: "Valid recipient email is required" }, { status: 400 });
    }

    const ok = await sendCustomAdminEmail({
      ...common,
      to: recipientEmail,
      recipientUserId,
      mode: "individual",
    });

    await logActivity({
      userId: auth.userId,
      event: "ADMIN_EMAIL_SENT",
      metadata: { mode: "individual", recipientEmail, subject, ok },
      ip: req.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req.headers.get("user-agent") ?? undefined,
    });

    if (!ok) {
      return NextResponse.json({ error: "Failed to send email. Check RESEND_API_KEY configuration." }, { status: 500 });
    }

    return NextResponse.json({ success: true, total: 1, sent: 1, failed: 0 });
  }

  if (body.mode === "bulk") {
    const segment = (body.segment || "ACTIVE").toUpperCase() as AudienceSegment;
    const { data: users } = await supabase
      .from("users")
      .select("id, email, plan, is_banned")
      .order("created_at", { ascending: false });

    const selectedSet = new Set(Array.isArray(body.userIds) ? body.userIds : []);

    const recipients = (users ?? []).filter((u) => {
      if (!u.email || isPlaceholderEmail(u.email)) return false;
      const plan = (u.plan || "BRONZE").toUpperCase();
      switch (segment) {
        case "ALL":
          return true;
        case "ACTIVE":
          return !u.is_banned;
        case "BRONZE":
        case "SILVER":
        case "GOLD":
          return !u.is_banned && plan === segment;
        case "SELECTED":
          return selectedSet.has(u.id);
        default:
          return false;
      }
    });

    if (recipients.length === 0) {
      return NextResponse.json({ error: "No eligible recipients match this segment" }, { status: 400 });
    }

    let sent = 0;
    let failed = 0;
    const failedEmails: string[] = [];

    const chunkSize = 2;
    for (let i = 0; i < recipients.length; i += chunkSize) {
      const batch = recipients.slice(i, i + chunkSize);
      const results = await Promise.all(
        batch.map(async (recipient) => {
          const ok = await sendCustomAdminEmail({
            ...common,
            to: recipient.email,
            recipientUserId: recipient.id,
            mode: "bulk",
          });
          return { email: recipient.email, ok };
        }),
      );
      for (const r of results) {
        if (r.ok) sent += 1;
        else {
          failed += 1;
          failedEmails.push(r.email);
        }
      }
      if (i + chunkSize < recipients.length) {
        await sleep(1100);
      }
    }

    await logActivity({
      userId: auth.userId,
      event: "ADMIN_BULK_EMAIL_SENT",
      metadata: { mode: "bulk", segment, total: recipients.length, sent, failed, subject },
      ip: req.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req.headers.get("user-agent") ?? undefined,
    });

    return NextResponse.json({
      success: sent > 0 || failed === 0,
      total: recipients.length,
      sent,
      failed,
      failedEmails: failedEmails.slice(0, 10),
    });
  }

  return NextResponse.json({ error: "Invalid email mode" }, { status: 400 });
}
