import { supabase } from "./supabase";
import { sendNotificationEmail, type EmailTemplate, type EmailData } from "./email";
import { deliverWebhooks, type WebhookEvent } from "./webhooks";
import { sendSms, isPlaceholderEmail } from "./sms";

export type EmailEvent = EmailTemplate;

const eventToPrefColumn: Partial<Record<EmailEvent, string>> = {
  user_login: "notify_on_login",
  subdomain_created: "notify_on_subdomain_created",
  subdomain_updated: "notify_on_subdomain_updated",
  subdomain_deleted: "notify_on_subdomain_deleted",
  dns_created: "notify_on_dns_created",
  dns_updated: "notify_on_dns_updated",
  dns_deleted: "notify_on_dns_deleted",
  subdomain_down: "notify_on_subdomain_down",
  account_banned: "notify_on_account_banned",
  account_unbanned: "notify_on_account_banned",
  plan_changed: "notify_on_plan_changed",
  subscription_due: "notify_on_subscription_due",
  report_status: "notify_on_report_status",
  api_key_created: "notify_on_api_key_created",
  api_key_deleted: "notify_on_api_key_deleted",
};

const appName = process.env.APP_NAME || "SubDNS";
const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXT_PUBLIC_APP_URL || "https://subdns.m2hio.in";

const emailToWebhookEvent: Record<EmailEvent, WebhookEvent | null> = {
  onboarding: null,
  user_login: "user.login",
  subdomain_created: "subdomain.created",
  subdomain_updated: "subdomain.updated",
  subdomain_deleted: "subdomain.deleted",
  dns_created: "dns.created",
  dns_updated: "dns.updated",
  dns_deleted: "dns.deleted",
  dns_stale_warning: "dns.stale_warning",
  dns_auto_delete_warning: "dns.stale_warning",
  subdomain_down: "subdomain.down",
  subdomain_suspended: "subdomain.suspended",
  account_banned: "account.banned",
  account_unbanned: "account.unbanned",
  plan_changed: "plan.changed",
  subscription_due: "subscription.due",
  subscription_overdue: "subscription.overdue",
  payment_failed: "payment.failed",
  report_status: "report.status",
  api_key_created: "api_key.created",
  api_key_deleted: "api_key.deleted",
  support_ticket_created: "support.ticket.created",
  support_ticket_reply: "support.ticket.updated",
  support_ticket_status: "support.ticket.updated",
};

async function getUserContact(userId: string): Promise<{ email: string | null; phone: string | null }> {
  const { data } = await supabase
    .from("users")
    .select("email, phone")
    .eq("id", userId)
    .single();
  return { email: data?.email || null, phone: data?.phone || null };
}

async function shouldSendEmail(userId: string, event: EmailEvent): Promise<boolean> {
  if (
    event === "onboarding" ||
    event === "account_banned" ||
    event === "account_unbanned" ||
    event === "subscription_overdue" ||
    event === "payment_failed" ||
    event === "support_ticket_created" ||
    event === "support_ticket_reply" ||
    event === "support_ticket_status"
  ) {
    return true;
  }
  const column = eventToPrefColumn[event];
  if (!column) return true;
  try {
    const { data, error } = await supabase
      .from("user_notification_preferences")
      .select(column)
      .eq("user_id", userId)
      .maybeSingle();
    if (error || !data) return true;
    return (data as unknown as Record<string, boolean>)[column] !== false;
  } catch {
    return true;
  }
}

function formatSmsMessage(event: EmailEvent, data: EmailData): string {
  const subLabel = data.subdomainName ? String(data.subdomainName) : `${data.name ?? data.subdomain ?? ""}.${data.domain ?? ""}`;
  switch (event) {
    case "onboarding":
      return `Welcome to ${appName}! Your account has been created. Dashboard: ${baseUrl}/dashboard`;
    case "user_login":
      return `[${appName}] New sign-in detected (${data.provider || "account"}). Secure your account at ${baseUrl}/dashboard/settings`;
    case "subdomain_created":
      return `[${appName}] Subdomain created: ${subLabel}. Manage at ${baseUrl}/dashboard/subdomains`;
    case "subdomain_updated":
      return `[${appName}] Subdomain updated: ${subLabel}. View at ${baseUrl}/dashboard/subdomains`;
    case "subdomain_deleted":
      return `[${appName}] Subdomain deleted: ${subLabel}.`;
    case "dns_created":
      return `[${appName}] DNS record ${data.recordType ?? data.record_type ?? ""} created for ${subLabel}. View in dashboard.`;
    case "dns_updated":
      return `[${appName}] DNS record ${data.recordType ?? data.record_type ?? ""} updated for ${subLabel}. New value: ${data.recordContent ?? data.record_content ?? ""}`;
    case "dns_deleted":
      return `[${appName}] DNS record ${data.recordType ?? data.record_type ?? ""} deleted from ${subLabel}.`;
    case "dns_stale_warning":
      return `[${appName}] Stale DNS heartbeat warning for ${data.fqdn || subLabel}. Refresh at ${baseUrl}/dashboard/stale-records`;
    case "dns_auto_delete_warning":
      return `[${appName}] Final notice: opt-in DNS lease cleanup pending for ${data.fqdn || subLabel}. Ping now: ${baseUrl}/dashboard/stale-records`;
    case "subdomain_down":
      return `[${appName}] ALERT: ${subLabel} is DOWN (HTTP ${data.statusCode ?? "0"}). Check: ${baseUrl}/dashboard/uptime`;
    case "subdomain_suspended":
      return `[${appName}] Subdomain suspended: ${subLabel}. Request review at ${baseUrl}/dashboard/support`;
    case "account_banned":
      return `[${appName}] Your account has been suspended. Please contact support to resolve this: ${baseUrl}/contact`;
    case "account_unbanned":
      return `[${appName}] Your account suspension has been lifted. Sign in at ${baseUrl}/dashboard`;
    case "plan_changed":
      return `[${appName}] Plan updated to ${data.plan}. View: ${baseUrl}/dashboard/billing`;
    case "subscription_due":
      return `[${appName}] Reminder: your ${data.plan} subscription is due (${data.dueDate || "soon"}). Pay now: ${baseUrl}/dashboard/upgrade`;
    case "subscription_overdue":
      return `[${appName}] OVERDUE: your ${data.plan} subscription has expired. Pay now to restore access: ${baseUrl}/dashboard/upgrade`;
    case "payment_failed":
      return `[${appName}] Payment failed for order ${data.orderId || ""}. Pay now: ${baseUrl}/dashboard/upgrade`;
    case "report_status":
      return `[${appName}] Report #${data.reportId} status: ${data.status}. View: ${baseUrl}/dashboard/reports`;
    case "api_key_created":
      return `[${appName}] A new API key "${data.keyName ?? data.name ?? ""}" was created. Revoke if unexpected: ${baseUrl}/dashboard/api-keys`;
    case "api_key_deleted":
      return `[${appName}] API key "${data.keyName ?? data.name ?? ""}" was deleted from your account.`;
    case "support_ticket_created":
      return `[${appName}] Support ticket ${data.ticketNumber || ""} received: ${data.subject || ""}`;
    case "support_ticket_reply":
      return `[${appName}] New reply on ticket ${data.ticketNumber || ""}: ${data.subject || ""}`;
    case "support_ticket_status":
      return `[${appName}] Ticket ${data.ticketNumber || ""} status updated: ${data.status || ""}`;
  }
}

export async function notify(
  userId: string,
  event: EmailEvent,
  emailData: EmailData,
  webhookData?: Record<string, unknown>,
): Promise<void> {
  const [contact, prefsOk] = await Promise.all([
    getUserContact(userId),
    shouldSendEmail(userId, event),
  ]);

  const isPhoneUser = contact.email !== null && isPlaceholderEmail(contact.email);
  const tasks: Promise<boolean>[] = [];

  if (prefsOk) {
    if (!isPhoneUser && contact.email) {
      tasks.push(
        sendNotificationEmail(contact.email, event, emailData, {
          recipientUserId: userId,
          mode: "notification",
        }),
      );
    }

    if (contact.phone) {
      let shouldSms = isPhoneUser;
      if (!shouldSms && event !== "onboarding") {
        const { data: smsPref } = await supabase
          .from("user_notification_preferences")
          .select("notify_by_sms")
          .eq("user_id", userId)
          .maybeSingle();
        shouldSms = (smsPref as Record<string, boolean> | null)?.notify_by_sms === true;
      }
      if (shouldSms) {
        tasks.push(sendSms(contact.phone, formatSmsMessage(event, emailData)));
      }
    }
  }

  const whEvent = emailToWebhookEvent[event];
  if (whEvent) {
    const basePayload = webhookData || (emailData as Record<string, unknown>);
    const deliver = [deliverWebhooks(userId, whEvent, basePayload)];
    if (whEvent === "dns.created") deliver.push(deliverWebhooks(userId, "dns.record.created", basePayload));
    if (whEvent === "dns.updated") deliver.push(deliverWebhooks(userId, "dns.record.updated", basePayload));
    if (whEvent === "dns.deleted") deliver.push(deliverWebhooks(userId, "dns.record.deleted", basePayload));
    tasks.push(Promise.all(deliver).then(() => true));
  }

  await Promise.all(tasks);
}
