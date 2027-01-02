import { supabase } from "./supabase";

export type EmailTemplate =
  | "onboarding"
  | "user_login"
  | "subdomain_created"
  | "subdomain_updated"
  | "subdomain_deleted"
  | "dns_created"
  | "dns_updated"
  | "dns_deleted"
  | "dns_stale_warning"
  | "dns_auto_delete_warning"
  | "subdomain_down"
  | "subdomain_suspended"
  | "account_banned"
  | "account_unbanned"
  | "plan_changed"
  | "subscription_due"
  | "subscription_overdue"
  | "payment_failed"
  | "report_status"
  | "api_key_created"
  | "api_key_deleted"
  | "support_ticket_created"
  | "support_ticket_reply"
  | "support_ticket_status";

export type EmailData = Record<string, string | number | boolean | undefined>;

export interface SendEmailOptions {
  template?: string;
  mode?: "notification" | "individual" | "bulk" | "system";
  recipientUserId?: string | null;
  sentBy?: string | null;
}

export interface CustomAdminEmailParams {
  to: string;
  subject: string;
  heading?: string;
  message: string;
  eyebrow?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  recipientUserId?: string | null;
  mode?: "individual" | "bulk";
  sentBy?: string | null;
}

const appName = process.env.APP_NAME || "SubDNS";
const baseUrl = (
  process.env.NEXT_PUBLIC_BASE_URL ||
  process.env.NEXT_PUBLIC_APP_URL ||
  "https://subdns.m2hio.in"
).replace(/\/+$/, "");
const defaultFrom = process.env.EMAIL_FROM || "SubDNS <noreply@m2hio.in>";
const logoUrl = `${baseUrl}/brand/subdns-logo.png`;

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeCtaHref(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/")) return `${baseUrl.replace(/\/+$/, "")}${trimmed}`;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function strVal(data: EmailData, ...keys: string[]): string {
  for (const key of keys) {
    const v = data[key];
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      return String(v);
    }
  }
  return "";
}

function getSubdomainFull(data: EmailData): string {
  const full = strVal(data, "subdomainName", "fullDomain");
  if (full) return full;
  const name = strVal(data, "name", "subdomain");
  const domain = strVal(data, "domain");
  if (name && domain) return `${name}.${domain}`;
  return name || domain || "your subdomain";
}

export function getSubject(template: EmailTemplate, data: EmailData): string {
  const subFull = getSubdomainFull(data);
  const recType = strVal(data, "recordType", "record_type");
  const recName = strVal(data, "recordName", "name", "subdomain");
  const keyName = strVal(data, "keyName", "name") || "API key";
  const plan = strVal(data, "plan") || "Updated";

  const subjects: Record<EmailTemplate, string> = {
    onboarding: `Welcome to ${appName}`,
    user_login: `New sign-in to your ${appName} account`,
    subdomain_created: `Subdomain created: ${subFull}`,
    subdomain_updated: `Subdomain updated: ${subFull}`,
    subdomain_deleted: `Subdomain deleted: ${subFull}`,
    dns_created: `DNS record created: ${[recType, recName].filter(Boolean).join(" ") || subFull}`,
    dns_updated: `DNS record updated: ${[recType, recName].filter(Boolean).join(" ") || subFull}`,
    dns_deleted: `DNS record deleted: ${[recType, recName].filter(Boolean).join(" ") || subFull}`,
    dns_stale_warning: `Stale DNS record warning: ${subFull}`,
    dns_auto_delete_warning: `Final notice before auto-delete: ${subFull}`,
    subdomain_down: `Uptime alert: ${subFull} is down`,
    subdomain_suspended: `Subdomain suspended: ${subFull}`,
    account_banned: `Your ${appName} account has been suspended`,
    account_unbanned: `Your ${appName} account has been restored`,
    plan_changed: `Plan updated to ${plan}`,
    subscription_due: `Action required: ${plan} subscription due — Pay Now`,
    subscription_overdue: `Overdue notice: Your ${plan} subscription has expired`,
    payment_failed: `Payment failed for your ${plan} plan — Pay Now`,
    report_status: `Report #${strVal(data, "reportId")} update: ${strVal(data, "status")}`,
    api_key_created: `New API key created: ${keyName}`,
    api_key_deleted: `API key revoked: ${keyName}`,
    support_ticket_created: `[${strVal(data, "ticketNumber") || "Support"}] Ticket received: ${strVal(data, "subject") || "Support request"}`,
    support_ticket_reply: `[${strVal(data, "ticketNumber") || "Support"}] New reply on: ${strVal(data, "subject") || "Your ticket"}`,
    support_ticket_status: `[${strVal(data, "ticketNumber") || "Support"}] Ticket status updated to ${strVal(data, "status") || "Updated"}`,
  };
  return subjects[template];
}

function pillButton(href: string, label: string, variant: "primary" | "secondary" | "danger" = "primary"): string {
  const bg =
    variant === "danger"
      ? "#dc2626"
      : variant === "secondary"
        ? "#eef1f6"
        : "#121317";
  const color = variant === "secondary" ? "#121317" : "#ffffff";

  return `<a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 24px;background:${bg};color:${color};text-decoration:none;border-radius:9999px;font-size:14px;font-weight:500;line-height:1.2;letter-spacing:-0.01em;">${escapeHtml(label)}</a>`;
}

function detailCard(rows: Array<{ label: string; value: string; mono?: boolean }>, tone: "default" | "danger" = "default"): string {
  const bg = tone === "danger" ? "#fef2f2" : "#f8f9fc";
  const border = tone === "danger" ? "#fecaca" : "#e6e8ee";

  const rowsHtml = rows
    .filter((r) => r.value !== "")
    .map(
      (row, idx) => `
        <tr>
          <td style="padding:11px 0;${idx > 0 ? `border-top:1px solid ${border};` : ""}font-size:13px;color:#5f6368;width:36%;vertical-align:top;">
            ${escapeHtml(row.label)}
          </td>
          <td style="padding:11px 0;${idx > 0 ? `border-top:1px solid ${border};` : ""}font-size:13px;color:#121317;font-weight:500;text-align:right;word-break:break-word;${row.mono ? "font-family:'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,monospace;" : ""}">
            ${escapeHtml(row.value)}
          </td>
        </tr>
      `,
    )
    .join("");

  if (!rowsHtml) return "";

  return `
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin:20px 0;background:${bg};border:1px solid ${border};border-radius:16px;padding:6px 18px;">
      ${rowsHtml}
    </table>
  `;
}

function wrapEmailLayout(options: {
  eyebrow: string;
  eyebrowTone?: "blue" | "danger" | "neutral" | "success";
  heading: string;
  accountEmail?: string;
  bodyHtml: string;
  ctaHtml?: string;
  footnote?: string;
  showNotificationSettings?: boolean;
}): string {
  const badgeBg =
    options.eyebrowTone === "danger"
      ? "#fef2f2"
      : options.eyebrowTone === "success"
        ? "#ecfdf3"
        : options.eyebrowTone === "neutral"
          ? "#eef1f6"
          : "#edf4ff";
  const badgeColor =
    options.eyebrowTone === "danger"
      ? "#dc2626"
      : options.eyebrowTone === "success"
        ? "#16a34a"
        : options.eyebrowTone === "neutral"
          ? "#45474d"
          : "#2563eb";
  const headerAccentLine =
    options.eyebrowTone === "danger"
      ? "background:#dc2626;"
      : options.eyebrowTone === "success"
        ? "background:#16a34a;"
        : "background:linear-gradient(90deg,#5cc6fc 0%,#3186ff 55%,#121317 100%);";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(options.heading)}</title>
</head>
<body style="margin:0;padding:0;background:#f8f9fc;font-family:'DM Sans','Google Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;color:#121317;">
  <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#f8f9fc;padding:36px 16px;">
    <tr>
      <td align="center">
        <table width="580" cellpadding="0" cellspacing="0" role="presentation" style="width:100%;max-width:580px;background:#ffffff;border:1px solid #e4e7ec;border-radius:24px;overflow:hidden;box-shadow:0 1px 2px rgba(18,19,23,0.03),0 16px 40px -18px rgba(18,19,23,0.12);">
          <tr>
            <td style="height:3px;font-size:0;line-height:0;${headerAccentLine}">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:26px 32px 20px 32px;background:linear-gradient(180deg,rgba(187,226,255,0.26) 0%,#ffffff 100%);border-bottom:1px solid #f0f2f6;">
              <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
                <tr>
                  <td style="vertical-align:middle;">
                    <a href="${escapeHtml(baseUrl)}" style="text-decoration:none;color:#121317;display:inline-block;">
                      <table cellpadding="0" cellspacing="0" role="presentation">
                        <tr>
                          <td style="vertical-align:middle;">
                            <img src="${escapeHtml(logoUrl)}" width="30" height="30" alt="${escapeHtml(appName)}" style="display:block;width:30px;height:30px;border-radius:8px;border:0;outline:none;text-decoration:none;" />
                          </td>
                          <td style="padding-left:10px;font-size:16px;font-weight:600;letter-spacing:-0.02em;color:#121317;vertical-align:middle;">
                            ${escapeHtml(appName)}
                          </td>
                        </tr>
                      </table>
                    </a>
                  </td>
                  <td align="right" style="vertical-align:middle;">
                    <span style="display:inline-block;padding:5px 12px;border-radius:9999px;background:${badgeBg};color:${badgeColor};font-size:11px;font-weight:600;letter-spacing:0.03em;text-transform:uppercase;">
                      ${escapeHtml(options.eyebrow)}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:30px 32px 32px 32px;">
              <h1 style="margin:0;font-size:24px;line-height:1.25;font-weight:500;letter-spacing:-0.025em;color:#121317;">
                ${escapeHtml(options.heading)}
              </h1>
              ${
                options.accountEmail
                  ? `<p style="margin:8px 0 0 0;font-size:13px;line-height:1.4;color:#5f6368;">For account <span style="color:#121317;font-weight:500;">${escapeHtml(options.accountEmail)}</span></p>`
                  : ""
              }
              <div style="margin:20px 0;height:1px;background:#f0f2f6;font-size:0;line-height:0;">&nbsp;</div>
              <div style="font-size:15px;line-height:1.65;color:#45474d;">
                ${options.bodyHtml}
              </div>
              ${
                options.ctaHtml
                  ? `<div style="margin-top:26px;">${options.ctaHtml}</div>`
                  : ""
              }
              ${
                options.footnote
                  ? `<p style="margin:22px 0 0 0;padding-top:18px;border-top:1px solid #f0f2f6;font-size:12.5px;line-height:1.6;color:#6b7280;">${escapeHtml(options.footnote)}</p>`
                  : ""
              }
            </td>
          </tr>
        </table>

        <table width="580" cellpadding="0" cellspacing="0" role="presentation" style="width:100%;max-width:580px;margin-top:18px;">
          <tr>
            <td align="center" style="padding:4px 16px;font-size:12px;line-height:1.65;color:#6b7280;">
              <p style="margin:0 0 6px 0;">
                Sent by <strong>${escapeHtml(appName)}</strong> &middot; Managed Subdomain &amp; Edge DNS Platform
              </p>
              <p style="margin:0 0 8px 0;">
                <a href="${escapeHtml(baseUrl)}" style="color:#45474d;text-decoration:none;font-weight:500;">Home</a>
                &nbsp;&middot;&nbsp;
                <a href="${escapeHtml(baseUrl)}/dashboard" style="color:#45474d;text-decoration:none;font-weight:500;">Dashboard</a>
                &nbsp;&middot;&nbsp;
                <a href="${escapeHtml(baseUrl)}/docs" style="color:#45474d;text-decoration:none;font-weight:500;">Documentation</a>
                &nbsp;&middot;&nbsp;
                <a href="${escapeHtml(baseUrl)}/status" style="color:#45474d;text-decoration:none;font-weight:500;">Status</a>${
                  options.showNotificationSettings
                    ? `&nbsp;&middot;&nbsp;<a href="${escapeHtml(baseUrl)}/dashboard/settings/notifications" style="color:#45474d;text-decoration:none;font-weight:500;">Notification Settings</a>`
                    : ""
                }
              </p>
              <p style="margin:0;color:#8c919b;font-size:11px;">
                &copy; ${new Date().getFullYear()} ${escapeHtml(appName)}. You received this email regarding activity or updates on your account.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildHtml(template: EmailTemplate, data: EmailData, accountEmail?: string): string {
  const subFull = getSubdomainFull(data);
  const subId = strVal(data, "subdomainId");
  const recType = strVal(data, "recordType", "record_type");
  const recName = strVal(data, "recordName", "name", "subdomain");
  const recContent = strVal(data, "recordContent", "record_content", "target");
  const keyName = strVal(data, "keyName", "name") || "API key";
  const plan = strVal(data, "plan");

  const getTemplateSpec = (): Parameters<typeof wrapEmailLayout>[0] => {
    switch (template) {
      case "onboarding":
        return {
          eyebrow: "Welcome",
          eyebrowTone: "blue",
          heading: `Welcome to ${appName}`,
          bodyHtml: `
            <p style="margin:0 0 12px 0;">Hi${data.name ? ` ${escapeHtml(data.name)}` : ""},</p>
            <p style="margin:0;">Your ${escapeHtml(appName)} workspace is ready. Claim a subdomain on <code style="background:#eef1f6;padding:2px 6px;border-radius:6px;font-family:'JetBrains Mono',monospace;font-size:13px;color:#121317;">m2hio.in</code>, configure DNS records, enable Cloudflare proxy, or automate via CLI and SDKs.</p>
          `,
          ctaHtml: `${pillButton(`${baseUrl}/dashboard`, "Open Dashboard", "primary")}&nbsp;&nbsp;${pillButton(`${baseUrl}/docs/tutorials/getting-started`, "Read Quickstart", "secondary")}`,
          footnote: "You can customize CLI access and webhook or email alerts anytime from Dashboard Settings.",
          showNotificationSettings: true,
        };

      case "user_login":
        return {
          eyebrow: "Security Alert",
          eyebrowTone: "blue",
          heading: `New sign-in to ${appName}`,
          bodyHtml: `
            <p style="margin:0;">We noticed a sign-in to your ${escapeHtml(appName)} account. If this was you, no action is needed.</p>
            ${detailCard([
              { label: "Method", value: strVal(data, "provider", "method") || "Account login" },
              { label: "Signed In At", value: strVal(data, "loginAt") || new Date().toUTCString() },
              { label: "IP Address", value: strVal(data, "ip") || "Unavailable", mono: true },
            ])}
          `,
          ctaHtml: pillButton(`${baseUrl}/dashboard/settings`, "Check Activity", "primary"),
          footnote: "If you do not recognize this sign-in, change your password and revoke unused API keys immediately.",
          showNotificationSettings: true,
        };

      case "subdomain_created":
        return {
          eyebrow: "Subdomain Active",
          eyebrowTone: "success",
          heading: "Your subdomain is live",
          bodyHtml: `
            <p style="margin:0;">Your subdomain has been registered and synced with Cloudflare edge DNS.</p>
            ${detailCard([
              { label: "Subdomain", value: subFull, mono: true },
              { label: "Target", value: strVal(data, "target"), mono: true },
              { label: "DNS Mode", value: strVal(data, "dnsMode") || "STANDARD" },
            ])}
          `,
          ctaHtml: pillButton(`${baseUrl}/dashboard/subdomains${subId ? `/${subId}` : ""}`, "Manage Subdomain", "primary"),
          showNotificationSettings: true,
        };

      case "subdomain_updated":
        return {
          eyebrow: "Subdomain Updated",
          eyebrowTone: "blue",
          heading: "Subdomain configuration updated",
          bodyHtml: `
            <p style="margin:0;">Changes to <strong>${escapeHtml(subFull)}</strong> have been saved and propagated to edge DNS.</p>
            ${detailCard([
              { label: "Subdomain", value: subFull, mono: true },
              { label: "Target", value: strVal(data, "target") || "Delegated", mono: true },
              { label: "Edge Proxy", value: data.proxied === true ? "Proxied" : data.proxied === false ? "DNS Only" : "Unchanged" },
            ])}
          `,
          ctaHtml: pillButton(`${baseUrl}/dashboard/subdomains${subId ? `/${subId}` : ""}`, "View Subdomain", "primary"),
          showNotificationSettings: true,
        };

      case "subdomain_deleted":
        return {
          eyebrow: "Subdomain Removed",
          eyebrowTone: "neutral",
          heading: "Subdomain deleted",
          bodyHtml: `
            <p style="margin:0;">Your subdomain <strong>${escapeHtml(subFull)}</strong> and its associated DNS records have been permanently deleted.</p>
            ${detailCard([{ label: "Deleted Subdomain", value: subFull, mono: true }])}
          `,
          ctaHtml: pillButton(`${baseUrl}/dashboard/subdomains`, "View Subdomains", "primary"),
          showNotificationSettings: true,
        };

      case "dns_created":
        return {
          eyebrow: "DNS Created",
          eyebrowTone: "success",
          heading: "New DNS record added",
          bodyHtml: `
            <p style="margin:0;">A new DNS record has been published for <strong>${escapeHtml(subFull)}</strong>.</p>
            ${detailCard([
              { label: "Subdomain", value: subFull, mono: true },
              { label: "Type", value: recType, mono: true },
              { label: "Host Name", value: recName, mono: true },
              { label: "Target Content", value: recContent, mono: true },
            ])}
          `,
          ctaHtml: pillButton(`${baseUrl}/dashboard/subdomains${subId ? `/${subId}` : ""}`, "Inspect Records", "primary"),
          showNotificationSettings: true,
        };

      case "dns_updated":
        return {
          eyebrow: "DNS Updated",
          eyebrowTone: "blue",
          heading: "DNS record updated",
          bodyHtml: `
            <p style="margin:0;">Your <strong>${escapeHtml(recType)} ${escapeHtml(recName)}</strong> record on <strong>${escapeHtml(subFull)}</strong> was updated.</p>
            ${detailCard([
              { label: "Subdomain", value: subFull, mono: true },
              { label: "Record", value: `${recType} ${recName}`.trim(), mono: true },
              { label: "New Content", value: recContent, mono: true },
            ])}
          `,
          ctaHtml: pillButton(`${baseUrl}/dashboard/subdomains${subId ? `/${subId}` : ""}`, "View Record", "primary"),
          showNotificationSettings: true,
        };

      case "dns_deleted":
        return {
          eyebrow: "DNS Deleted",
          eyebrowTone: "neutral",
          heading: "DNS record deleted",
          bodyHtml: `
            <p style="margin:0;">A DNS record was removed from <strong>${escapeHtml(subFull)}</strong>.</p>
            ${detailCard([
              { label: "Subdomain", value: subFull, mono: true },
              { label: "Removed Record", value: `${recType} ${recName}`.trim(), mono: true },
              { label: "Previous Content", value: recContent, mono: true },
            ])}
          `,
          ctaHtml: pillButton(`${baseUrl}/dashboard/subdomains${subId ? `/${subId}` : ""}`, "Manage DNS", "primary"),
          showNotificationSettings: true,
        };

      case "subdomain_down":
        return {
          eyebrow: "Uptime Alert",
          eyebrowTone: "danger",
          heading: "Endpoint health check failed",
          bodyHtml: `
            <p style="margin:0;">Monitoring detected that <strong>${escapeHtml(subFull)}</strong> did not return a healthy response.</p>
            ${detailCard(
              [
                { label: "Subdomain", value: subFull, mono: true },
                { label: "Status Code", value: strVal(data, "statusCode") || "Unreachable", mono: true },
                { label: "Checked At", value: strVal(data, "checkedAt") },
              ],
              "danger",
            )}
          `,
          ctaHtml: pillButton(`${baseUrl}/dashboard/uptime`, "Inspect Uptime Monitor", "danger"),
          showNotificationSettings: true,
        };

      case "subdomain_suspended":
        return {
          eyebrow: "Subdomain Notice",
          eyebrowTone: "danger",
          heading: "Subdomain suspended pending review",
          bodyHtml: `
            <p style="margin:0 0 12px 0;">Your subdomain <strong>${escapeHtml(subFull)}</strong> has been suspended and its DNS records were removed due to a security or abuse finding. Your account itself remains active for your other subdomains.</p>
            ${detailCard(
              [
                { label: "Subdomain", value: subFull, mono: true },
                { label: "Reason", value: strVal(data, "reason") || "URL reputation / abuse policy match" },
              ],
              "danger",
            )}
            <p style="margin:0;color:#6b7280;">If this was a false positive or the target has been remediated, open a support ticket so an administrator can review and restore this subdomain.</p>
          `,
          ctaHtml: pillButton(`${baseUrl}/dashboard/support`, "Request Review", "primary"),
        };

      case "account_banned":
        return {
          eyebrow: "Account Notice",
          eyebrowTone: "danger",
          heading: "Account suspended",
          bodyHtml: `
            <p style="margin:0 0 12px 0;">Your ${escapeHtml(appName)} account has been suspended due to a policy or security review.</p>
            <p style="margin:0;color:#6b7280;">If you believe this happened in error, reach out to our team with your account email.</p>
          `,
          ctaHtml: pillButton(`${baseUrl}/contact`, "Contact Support", "primary"),
        };

      case "account_unbanned":
        return {
          eyebrow: "Account Restored",
          eyebrowTone: "success",
          heading: "Your account is active again",
          bodyHtml: `
            <p style="margin:0 0 12px 0;">Good news — the suspension on your ${escapeHtml(appName)} account has been lifted.</p>
            <p style="margin:0;">You can sign back in to manage your subdomains, DNS records, and API keys.</p>
          `,
          ctaHtml: pillButton(`${baseUrl}/dashboard`, "Open Dashboard", "primary"),
        };

      case "plan_changed":
        return {
          eyebrow: "Billing & Plan",
          eyebrowTone: "blue",
          heading: `Plan updated to ${plan || "Updated Tier"}`,
          bodyHtml: `
            <p style="margin:0;">Your ${escapeHtml(appName)} subscription quotas and plan features have been updated.</p>
            ${detailCard([
              { label: "Previous Plan", value: strVal(data, "oldPlan") || "—" },
              { label: "Current Plan", value: plan || "—" },
              { label: "Order Reference", value: strVal(data, "orderId"), mono: true },
            ])}
          `,
          ctaHtml: pillButton(`${baseUrl}/dashboard/billing`, "View Billing & Quotas", "primary"),
          showNotificationSettings: true,
        };

      case "subscription_due": {
        const payNowHref =
          strVal(data, "payNowUrl") ||
          `${baseUrl}/dashboard/upgrade?plan=${encodeURIComponent(plan || "SILVER")}&pay_now=1`;
        return {
          eyebrow: "Renewal Due",
          eyebrowTone: "danger",
          heading: `Your ${plan || "SubDNS"} subscription is due soon`,
          bodyHtml: `
            <p style="margin:0;">Your paid subscription billing cycle is due for renewal. Pay now to avoid automatic downgrade to Bronze limits and interruption of higher-tier features.</p>
            ${detailCard(
              [
                { label: "Plan", value: plan || "Paid Plan" },
                { label: "Amount Due", value: strVal(data, "amount") || "See checkout", mono: true },
                { label: "Due Date", value: strVal(data, "dueDate") || "Upcoming" },
                { label: "Time Remaining", value: strVal(data, "daysRemaining") ? `${data.daysRemaining} day(s)` : "Soon" },
              ],
              "danger",
            )}
          `,
          ctaHtml: `${pillButton(payNowHref, "Pay Now", "primary")}&nbsp;&nbsp;${pillButton(`${baseUrl}/dashboard/billing`, "View Billing", "secondary")}`,
          footnote: "You can complete payment in seconds via Cashfree UPI, cards, or netbanking from your SubDNS checkout.",
          showNotificationSettings: true,
        };
      }

      case "subscription_overdue": {
        const payNowHref =
          strVal(data, "payNowUrl") ||
          `${baseUrl}/dashboard/upgrade?plan=${encodeURIComponent(plan || "SILVER")}&pay_now=1`;
        const orderId = strVal(data, "orderId");
        return {
          eyebrow: "Overdue Payment",
          eyebrowTone: "danger",
          heading: `Your ${plan || "SubDNS"} subscription has expired`,
          bodyHtml: `
            <p style="margin:0;">Your 30-day billing period has ended and renewal payment is overdue. Your account has been switched to <strong>Bronze</strong> limits until your plan is renewed.</p>
            ${detailCard(
              [
                { label: "Expired Plan", value: plan || "Paid Plan" },
                { label: "Amount Due", value: strVal(data, "amount") || "See checkout", mono: true },
                { label: "Expired On", value: strVal(data, "expiredAt") || strVal(data, "dueDate") || "Today" },
                { label: "Previous Order", value: orderId, mono: true },
              ],
              "danger",
            )}
          `,
          ctaHtml: `${pillButton(payNowHref, "Pay Now", "primary")}&nbsp;&nbsp;${pillButton(`${baseUrl}/dashboard/billing${orderId ? `/${encodeURIComponent(orderId)}` : ""}`, "View Invoice", "secondary")}`,
          footnote: "Existing DNS records remain preserved, and higher quotas & paid features restore immediately once payment succeeds.",
          showNotificationSettings: true,
        };
      }

      case "payment_failed": {
        const orderId = strVal(data, "orderId");
        const payNowHref =
          strVal(data, "payNowUrl") ||
          `${baseUrl}/dashboard/upgrade?plan=${encodeURIComponent(plan || "SILVER")}${orderId ? `&retry=${encodeURIComponent(orderId)}` : ""}&pay_now=1`;
        return {
          eyebrow: "Payment Failed",
          eyebrowTone: "danger",
          heading: `Action needed: payment did not complete`,
          bodyHtml: `
            <p style="margin:0;">We could not confirm payment for your <strong>${escapeHtml(plan || "SubDNS")}</strong> order. Retry payment below to activate your plan immediately.</p>
            ${detailCard(
              [
                { label: "Order ID", value: orderId || "Pending", mono: true },
                { label: "Plan", value: plan || "Paid Plan" },
                { label: "Amount", value: strVal(data, "amount"), mono: true },
                { label: "Reason", value: strVal(data, "reason") || "Payment unsuccessful or timed out" },
              ],
              "danger",
            )}
          `,
          ctaHtml: `${pillButton(payNowHref, "Pay Now", "primary")}&nbsp;&nbsp;${pillButton(`${baseUrl}/dashboard/billing${orderId ? `/${encodeURIComponent(orderId)}` : ""}`, "Inspect Order", "secondary")}`,
          footnote: "No charges are finalized for failed attempts. Click Pay Now to launch a fresh checkout session.",
          showNotificationSettings: true,
        };
      }

      case "report_status":
        return {
          eyebrow: "Report Update",
          eyebrowTone: "blue",
          heading: `Report #${strVal(data, "reportId")} updated`,
          bodyHtml: `
            <p style="margin:0;">The review status of your submitted report has changed.</p>
            ${detailCard([
              { label: "Report ID", value: `#${strVal(data, "reportId")}`, mono: true },
              { label: "Subject", value: strVal(data, "reportSubject") },
              { label: "Status", value: strVal(data, "status") },
            ])}
          `,
          ctaHtml: pillButton(`${baseUrl}/dashboard/reports`, "View Reports", "primary"),
          showNotificationSettings: true,
        };

      case "dns_stale_warning": {
        const fqdnVal = strVal(data, "fqdn") || subFull;
        return {
          eyebrow: "Stale Record Warning",
          eyebrowTone: "danger",
          heading: `DNS record heartbeat stale: ${fqdnVal}`,
          bodyHtml: `
            <p style="margin:0;">A leased DNS record has not checked in recently. Refresh its heartbeat or remove it if the underlying host was decommissioned.</p>
            ${detailCard([
              { label: "Hostname", value: fqdnVal, mono: true },
              { label: "Record Type", value: strVal(data, "recordType", "type") || "A", mono: true },
              { label: "Target", value: strVal(data, "content", "recordContent"), mono: true },
              { label: "Last Seen", value: strVal(data, "lastSeenAt") || "Inactive" },
              { label: "Lease Expires", value: strVal(data, "leaseExpiresAt") || "Not set" },
            ])}
          `,
          ctaHtml: pillButton(`${baseUrl}/dashboard/stale-records`, "Refresh Heartbeat or Clean Up", "primary"),
          footnote: "Auto-delete only runs on records where you explicitly enabled opt-in lease cleanup.",
          showNotificationSettings: true,
        };
      }

      case "dns_auto_delete_warning": {
        const fqdnVal = strVal(data, "fqdn") || subFull;
        return {
          eyebrow: "Final Notice Before Auto-Delete",
          eyebrowTone: "danger",
          heading: `Opt-in lease deletion pending for ${fqdnVal}`,
          bodyHtml: `
            <p style="margin:0;">You enabled opt-in automatic cleanup on this leased DNS record, and its lease is expiring or expired without a heartbeat. It will be removed on the next cleanup sweep unless you refresh the heartbeat now.</p>
            ${detailCard(
              [
                { label: "Hostname", value: fqdnVal, mono: true },
                { label: "Record Type", value: strVal(data, "recordType", "type") || "A", mono: true },
                { label: "Target", value: strVal(data, "content", "recordContent"), mono: true },
                { label: "Last Seen", value: strVal(data, "lastSeenAt") || "Inactive" },
                { label: "Lease Expires", value: strVal(data, "leaseExpiresAt") || "Expired" },
              ],
              "danger",
            )}
          `,
          ctaHtml: `${pillButton(`${baseUrl}/dashboard/stale-records`, "Keep Record (Ping Heartbeat)", "primary")}&nbsp;&nbsp;${pillButton(`${baseUrl}/dashboard/stale-records`, "Manage Leases", "secondary")}`,
          footnote: "Opt-in auto-delete removes both the DNS record from Cloudflare and the tracked row from SubDNS.",
          showNotificationSettings: true,
        };
      }

      case "api_key_created":
        return {
          eyebrow: "Security",
          eyebrowTone: "blue",
          heading: "New API key generated",
          bodyHtml: `
            <p style="margin:0;">A new API key was added to your ${escapeHtml(appName)} account.</p>
            ${detailCard([{ label: "Key Name", value: keyName, mono: true }])}
          `,
          ctaHtml: pillButton(`${baseUrl}/dashboard/api-keys`, "Manage API Keys", "primary"),
          footnote: "If you did not create this API key, revoke it immediately and rotate your credentials.",
          showNotificationSettings: true,
        };

      case "api_key_deleted":
        return {
          eyebrow: "Security",
          eyebrowTone: "neutral",
          heading: "API key revoked",
          bodyHtml: `
            <p style="margin:0;">An API key was revoked and deleted from your ${escapeHtml(appName)} account. Any CLI or CI integrations using this token will no longer authenticate.</p>
            ${detailCard([{ label: "Revoked Key Name", value: keyName, mono: true }])}
          `,
          ctaHtml: pillButton(`${baseUrl}/dashboard/api-keys`, "View API Keys", "primary"),
          showNotificationSettings: true,
        };

      case "support_ticket_created": {
        const ticketId = strVal(data, "ticketId");
        const ticketUrl =
          strVal(data, "ticketUrl") ||
          (ticketId ? `${baseUrl}/dashboard/support/${encodeURIComponent(ticketId)}` : `${baseUrl}/dashboard/support`);
        return {
          eyebrow: "Support Ticket",
          eyebrowTone: "blue",
          heading: `We received your support request`,
          bodyHtml: `
            <p style="margin:0;">Thanks for contacting ${escapeHtml(appName)} support. Your ticket has been logged and our team will respond shortly.</p>
            ${detailCard([
              { label: "Ticket Number", value: strVal(data, "ticketNumber"), mono: true },
              { label: "Subject", value: strVal(data, "subject") },
              { label: "Category", value: strVal(data, "category") },
              { label: "Priority", value: strVal(data, "priority") },
            ])}
          `,
          ctaHtml: pillButton(ticketUrl, "Track Ticket", "primary"),
          footnote: "You can reply directly in your Support Center and attach logs or screenshots at any time.",
        };
      }

      case "support_ticket_reply": {
        const ticketId = strVal(data, "ticketId");
        const ticketUrl =
          strVal(data, "ticketUrl") ||
          (ticketId ? `${baseUrl}/dashboard/support/${encodeURIComponent(ticketId)}` : `${baseUrl}/dashboard/support`);
        return {
          eyebrow: "Ticket Reply",
          eyebrowTone: "blue",
          heading: `New reply on ${strVal(data, "ticketNumber") || "your support ticket"}`,
          bodyHtml: `
            <p style="margin:0 0 12px 0;"><strong>${escapeHtml(strVal(data, "senderName") || "SubDNS Support")}</strong> replied to your ticket:</p>
            <div style="margin:14px 0;padding:14px 16px;background:#f8f9fc;border:1px solid #e6e8ee;border-radius:16px;font-size:14px;line-height:1.6;color:#121317;white-space:pre-wrap;">${escapeHtml(strVal(data, "preview") || strVal(data, "message"))}</div>
            ${detailCard([
              { label: "Ticket Number", value: strVal(data, "ticketNumber"), mono: true },
              { label: "Subject", value: strVal(data, "subject") },
              { label: "Status", value: strVal(data, "status") },
            ])}
          `,
          ctaHtml: pillButton(ticketUrl, "View & Reply", "primary"),
        };
      }

      case "support_ticket_status": {
        const ticketId = strVal(data, "ticketId");
        const ticketUrl =
          strVal(data, "ticketUrl") ||
          (ticketId ? `${baseUrl}/dashboard/support/${encodeURIComponent(ticketId)}` : `${baseUrl}/dashboard/support`);
        const statusVal = strVal(data, "status") || "UPDATED";
        return {
          eyebrow: "Ticket Updated",
          eyebrowTone: statusVal === "RESOLVED" ? "success" : "neutral",
          heading: `Ticket ${strVal(data, "ticketNumber")} marked ${statusVal}`,
          bodyHtml: `
            <p style="margin:0;">The status of your support request has been updated.</p>
            ${detailCard([
              { label: "Ticket Number", value: strVal(data, "ticketNumber"), mono: true },
              { label: "Subject", value: strVal(data, "subject") },
              { label: "Status", value: statusVal },
            ])}
          `,
          ctaHtml: pillButton(ticketUrl, "View Ticket", "primary"),
          footnote: "If you need more help on this issue, open the ticket to post another reply and reopen it.",
        };
      }
    }
  };

  return wrapEmailLayout({ ...getTemplateSpec(), accountEmail });
}

export function renderCustomAdminEmailHtml(params: {
  heading: string;
  message: string;
  eyebrow?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  accountEmail?: string;
}): string {
  const safeParagraphs = params.message
    .trim()
    .split(/\n{2,}/)
    .map((block) => `<p style="margin:0 0 14px 0;">${escapeHtml(block).replace(/\n/g, "<br />")}</p>`)
    .join("");

  const href = safeCtaHref(params.ctaUrl);
  const ctaHtml = href && params.ctaLabel ? pillButton(href, params.ctaLabel.trim(), "primary") : undefined;

  return wrapEmailLayout({
    eyebrow: params.eyebrow?.trim() || "Announcement",
    heading: params.heading.trim(),
    accountEmail: params.accountEmail,
    bodyHtml: safeParagraphs || `<p style="margin:0;">&nbsp;</p>`,
    ctaHtml,
    showNotificationSettings: false,
  });
}

async function logEmailDelivery(entry: {
  recipient_email: string;
  recipient_user_id?: string | null;
  subject: string;
  template: string;
  mode: string;
  status: "sent" | "failed";
  error_message?: string | null;
  sent_by?: string | null;
}): Promise<void> {
  try {
    await supabase.from("email_logs").insert({
      recipient_email: entry.recipient_email,
      recipient_user_id: entry.recipient_user_id ?? null,
      subject: entry.subject,
      template: entry.template,
      mode: entry.mode,
      status: entry.status,
      error_message: entry.error_message ?? null,
      sent_by: entry.sent_by ?? null,
    });
  } catch {
    // Email delivery should never fail if optional email_logs migration has not run
  }
}

export const MAJOR_UPDATE_PROMO_SUBJECT =
  "SubDNS Major Update: Support Center, Smart Billing, CLI v0.3.0 & Redesigned UI";

export function buildMajorUpdatePromoHtml(
  accountEmail?: string,
  recipientName?: string | null,
): string {
  const firstName = (recipientName || "").trim().split(/\s+/)[0];
  const greeting = firstName ? `Hi ${escapeHtml(firstName)},` : "Hi there,";

  const cardRows = detailCard([
    {
      label: "New UI",
      value: "Redesigned light-first interface, self-hosted fonts & mobile-ready dashboard",
    },
    {
      label: "Support",
      value: "Built-in ticket portal with screenshot attachments, live thread updates & FAQs",
    },
    {
      label: "Billing",
      value: "Bronze (₹0), Silver (₹49/mo) & Gold (₹149/mo) plans with direct Pay Now checkout",
    },
    {
      label: "Dev Tools",
      value: "SubDNS CLI v0.3.0, @subdns/sdk v1.2.0, plus Python & Go libraries + webhooks",
    },
  ]);

  return wrapEmailLayout({
    eyebrow: "Major Release",
    eyebrowTone: "blue",
    heading: "Meet the new, faster SubDNS",
    accountEmail,
    bodyHtml: `
      <p style="margin:0 0 12px 0;">${greeting}</p>
      <p style="margin:0 0 14px 0;">We just shipped our biggest ${escapeHtml(appName)} release yet — combining a complete interface redesign with major upgrades across developer automation, billing clarity, and dedicated customer support.</p>
      ${cardRows}
      <p style="margin:14px 0 0 0;">Whether you manage one subdomain or automate production fleets with our CLI and SDKs, everything is faster, simpler, and ready in your dashboard today.</p>
    `,
    ctaHtml: `${pillButton(`${baseUrl}/dashboard`, "Open Dashboard", "primary")}&nbsp;&nbsp;${pillButton(`${baseUrl}/pricing`, "Explore Silver & Gold", "secondary")}`,
    footnote: `Read the full changelog at ${baseUrl}/changelog or reach our new Support Desk anytime at ${baseUrl}/dashboard/support.`,
    showNotificationSettings: true,
  });
}

async function postToResend(
  resendKey: string,
  payload: { from: string; to: string[]; subject: string; html: string; text: string },
): Promise<{ ok: boolean; errorMsg: string | null }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        return { ok: true, errorMsg: null };
      }
      const bodyText = await res.text().catch(() => res.statusText);
      if (res.status === 429 && attempt < 2) {
        const retryAfter = Number(res.headers.get("retry-after") || "1");
        const delayMs = Math.max(1000, Math.min(5000, Math.ceil(retryAfter * 1000)));
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      return { ok: false, errorMsg: `Resend HTTP ${res.status}: ${bodyText.slice(0, 220)}` };
    } catch (err) {
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      return { ok: false, errorMsg: err instanceof Error ? err.message : "Resend fetch failed" };
    }
  }
  return { ok: false, errorMsg: "Resend retry attempts exhausted" };
}

async function sendEmail(
  to: string,
  subject: string,
  html: string,
  options?: SendEmailOptions,
): Promise<boolean> {
  const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  const resendKey = process.env.RESEND_API_KEY?.trim();

  let ok = false;
  let errorMsg: string | null = null;

  if (resendKey) {
    const resendRes = await postToResend(resendKey, {
      from: defaultFrom,
      to: [to],
      subject,
      html,
      text,
    });
    ok = resendRes.ok;
    errorMsg = resendRes.errorMsg;
  }

  if (!ok) {
    try {
      const { error } = await supabase.functions.invoke("send-email", {
        body: { to, subject, html, text },
      });
      if (!error) {
        ok = true;
        errorMsg = null;
      } else if (!errorMsg) {
        errorMsg = error.message || "Edge function send-email error";
      }
    } catch (err) {
      if (!errorMsg) {
        errorMsg = err instanceof Error ? err.message : "Edge function invoke failed";
      }
    }
  }

  await logEmailDelivery({
    recipient_email: to,
    recipient_user_id: options?.recipientUserId,
    subject,
    template: options?.template ?? "custom",
    mode: options?.mode ?? "notification",
    status: ok ? "sent" : "failed",
    error_message: errorMsg,
    sent_by: options?.sentBy,
  });

  if (!ok && errorMsg) {
    console.error("Email send failed:", { to, subject, errorMsg });
  }

  return ok;
}

export async function sendNotificationEmail(
  to: string,
  template: EmailTemplate,
  data: EmailData,
  options?: Omit<SendEmailOptions, "template">,
): Promise<boolean> {
  const subject = getSubject(template, data);
  const html = buildHtml(template, data, to);
  return sendEmail(to, subject, html, { ...options, template });
}

export async function sendCustomAdminEmail(params: CustomAdminEmailParams): Promise<boolean> {
  const heading = params.heading?.trim() || params.subject.trim();
  const html = renderCustomAdminEmailHtml({
    heading,
    message: params.message,
    eyebrow: params.eyebrow,
    ctaLabel: params.ctaLabel,
    ctaUrl: params.ctaUrl,
    accountEmail: params.to,
  });
  return sendEmail(params.to, params.subject.trim(), html, {
    template: "admin_custom",
    mode: params.mode ?? "individual",
    recipientUserId: params.recipientUserId,
    sentBy: params.sentBy,
  });
}

export async function sendMajorUpdatePromoEmail(params: {
  to: string;
  recipientUserId?: string | null;
  recipientName?: string | null;
  mode?: "individual" | "bulk";
  sentBy?: string | null;
}): Promise<boolean> {
  const html = buildMajorUpdatePromoHtml(params.to, params.recipientName);
  return sendEmail(params.to, MAJOR_UPDATE_PROMO_SUBJECT, html, {
    template: "major_update_promo",
    mode: params.mode ?? "individual",
    recipientUserId: params.recipientUserId,
    sentBy: params.sentBy,
  });
}

export async function sendPasswordResetEmail(to: string, resetUrl: string): Promise<boolean> {
  const subject = `Reset your ${appName} password`;
  const html = wrapEmailLayout({
    eyebrow: "Security",
    heading: "Reset your password",
    accountEmail: to,
    bodyHtml: `
      <p style="margin:0 0 12px 0;">We received a request to reset the password for your ${escapeHtml(appName)} account.</p>
      <p style="margin:0 0 12px 0;">Use the button below to choose a new password. This link remains valid for 1 hour.</p>
    `,
    footnote: "If you did not request a password reset, you can safely ignore this message — your password has not changed.",
    ctaHtml: pillButton(resetUrl, "Reset Password", "primary"),
  });
  return sendEmail(to, subject, html, { template: "password_reset", mode: "system" });
}

export { sendEmail };
