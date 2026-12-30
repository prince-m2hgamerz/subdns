import { supabase } from "./supabase";

type EmailTemplate =
  | "onboarding"
  | "subdomain_created"
  | "dns_created"
  | "dns_updated"
  | "subdomain_down"
  | "account_banned"
  | "plan_changed"
  | "report_status"
  | "api_key_created";

type EmailData = Record<string, string | number | boolean | undefined>;

const appName = process.env.APP_NAME || "SubDNS";
const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://subdns.m2hio.in";

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getSubject(template: EmailTemplate, data: EmailData): string {
  const subjects: Record<EmailTemplate, string> = {
    onboarding: `Welcome to ${appName}`,
    subdomain_created: `Subdomain created: ${data.name}`,
    dns_created: `DNS record created: ${data.recordType} ${data.recordName}`,
    dns_updated: `DNS record updated: ${data.recordType} ${data.recordName}`,
    subdomain_down: `Uptime alert: ${data.name} is down`,
    account_banned: `Your ${appName} account has been suspended`,
    plan_changed: `Plan updated to ${data.plan}`,
    report_status: `Report #${data.reportId} update: ${data.status}`,
    api_key_created: `New API key created: ${data.keyName}`,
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
  const bg = tone === "danger" ? "#fef2f2" : "#f4f8ff";
  const border = tone === "danger" ? "#fecaca" : "#d7ecff";

  const rowsHtml = rows
    .map(
      (row, idx) => `
        <tr>
          <td style="padding:10px 0;${idx > 0 ? `border-top:1px solid ${border};` : ""}font-size:13px;color:#555963;width:36%;vertical-align:top;">
            ${escapeHtml(row.label)}
          </td>
          <td style="padding:10px 0;${idx > 0 ? `border-top:1px solid ${border};` : ""}font-size:13px;color:#121317;font-weight:500;text-align:right;word-break:break-word;${row.mono ? "font-family:'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,monospace;" : ""}">
            ${escapeHtml(row.value)}
          </td>
        </tr>
      `,
    )
    .join("");

  return `
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin:24px 0;background:${bg};border:1px solid ${border};border-radius:16px;padding:8px 18px;">
      ${rowsHtml}
    </table>
  `;
}

function wrapEmailLayout(options: {
  eyebrow: string;
  eyebrowTone?: "blue" | "danger" | "neutral";
  heading: string;
  bodyHtml: string;
  ctaHtml?: string;
  showNotificationSettings?: boolean;
}): string {
  const badgeBg =
    options.eyebrowTone === "danger"
      ? "#fef2f2"
      : options.eyebrowTone === "neutral"
        ? "#eef1f6"
        : "#edf4ff";
  const badgeColor =
    options.eyebrowTone === "danger"
      ? "#dc2626"
      : options.eyebrowTone === "neutral"
        ? "#45474d"
        : "#3186ff";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(options.heading)}</title>
</head>
<body style="margin:0;padding:0;background:#f4f8ff;font-family:'DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;color:#121317;">
  <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#f4f8ff;padding:28px 16px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" role="presentation" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #d7ecff;border-radius:24px;overflow:hidden;box-shadow:0 16px 40px -20px rgba(15,23,58,0.18);">
          <!-- Header -->
          <tr>
            <td style="padding:28px 32px 24px 32px;background:linear-gradient(180deg,#edf6ff 0%,#ffffff 100%);border-bottom:1px solid #eef1f6;">
              <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
                <tr>
                  <td style="vertical-align:middle;">
                    <a href="${escapeHtml(baseUrl)}" style="text-decoration:none;color:#121317;display:inline-block;">
                      <table cellpadding="0" cellspacing="0" role="presentation">
                        <tr>
                          <td style="width:30px;height:30px;border-radius:10px;background:#121317;text-align:center;vertical-align:middle;">
                            <span style="color:#5cc6fc;font-size:15px;font-weight:700;line-height:30px;">▲</span>
                          </td>
                          <td style="padding-left:10px;font-size:16px;font-weight:600;letter-spacing:-0.02em;color:#121317;">
                            ${escapeHtml(appName)}
                          </td>
                        </tr>
                      </table>
                    </a>
                  </td>
                  <td align="right" style="vertical-align:middle;">
                    <span style="display:inline-block;padding:5px 12px;border-radius:9999px;background:${badgeBg};color:${badgeColor};font-size:11px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;">
                      ${escapeHtml(options.eyebrow)}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Content -->
          <tr>
            <td style="padding:32px 32px 28px 32px;">
              <h1 style="margin:0 0 14px 0;font-size:26px;line-height:1.2;font-weight:500;letter-spacing:-0.025em;color:#121317;">
                ${escapeHtml(options.heading)}
              </h1>
              <div style="font-size:15px;line-height:1.65;color:#45474d;">
                ${options.bodyHtml}
              </div>
              ${
                options.ctaHtml
                  ? `<div style="margin-top:26px;">${options.ctaHtml}</div>`
                  : ""
              }
            </td>
          </tr>

          <!-- Deep-space Closing Band (matches website dark section) -->
          <tr>
            <td style="padding:24px 32px;background:#0f173a;color:#ffffff;">
              <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
                <tr>
                  <td style="font-size:13px;font-weight:500;color:#ffffff;">
                    ${escapeHtml(appName)} &middot; Developer Subdomain &amp; DNS Platform
                  </td>
                </tr>
                <tr>
                  <td style="padding-top:8px;font-size:12px;line-height:1.6;color:#9bd4ff;">
                    <a href="${escapeHtml(baseUrl)}" style="color:#9bd4ff;text-decoration:none;">Home</a>
                    &nbsp;&middot;&nbsp;
                    <a href="${escapeHtml(baseUrl)}/docs" style="color:#9bd4ff;text-decoration:none;">Documentation</a>
                    &nbsp;&middot;&nbsp;
                    <a href="${escapeHtml(baseUrl)}/status" style="color:#9bd4ff;text-decoration:none;">Status</a>${
                      options.showNotificationSettings
                        ? `&nbsp;&middot;&nbsp;<a href="${escapeHtml(baseUrl)}/dashboard/settings/notifications" style="color:#9bd4ff;text-decoration:none;">Notification Settings</a>`
                        : ""
                    }
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildHtml(template: EmailTemplate, data: EmailData): string {
  switch (template) {
    case "onboarding":
      return wrapEmailLayout({
        eyebrow: "Welcome",
        heading: `Welcome to ${appName}`,
        bodyHtml: `
          <p style="margin:0 0 12px 0;">Hi${data.name ? ` ${escapeHtml(data.name)}` : ""},</p>
          <p style="margin:0;">Your ${escapeHtml(appName)} workspace is ready. Claim your subdomain on <code style="background:#eef1f6;padding:2px 6px;border-radius:6px;font-family:'JetBrains Mono',monospace;font-size:13px;color:#121317;">m2hio.in</code>, configure DNS records, enable Cloudflare proxy, or connect via CLI and REST API.</p>
        `,
        ctaHtml: `${pillButton(`${baseUrl}/dashboard`, "Open Dashboard", "primary")}&nbsp;&nbsp;${pillButton(`${baseUrl}/docs/tutorials/getting-started`, "Read Quickstart", "secondary")}`,
        showNotificationSettings: true,
      });

    case "subdomain_created":
      return wrapEmailLayout({
        eyebrow: "Subdomain Active",
        heading: "Your subdomain is live",
        bodyHtml: `
          <p style="margin:0;">Your subdomain has been registered and synced with Cloudflare edge DNS.</p>
          ${detailCard([
            { label: "Subdomain", value: `${data.name ?? ""}.${data.domain ?? ""}`, mono: true },
            { label: "Status", value: "Active & SSL Ready" },
          ])}
        `,
        ctaHtml: pillButton(`${baseUrl}/dashboard/subdomains/${data.subdomainId ?? ""}`, "Manage Subdomain", "primary"),
        showNotificationSettings: true,
      });

    case "dns_created":
      return wrapEmailLayout({
        eyebrow: "DNS Created",
        heading: "New DNS record added",
        bodyHtml: `
          <p style="margin:0;">A new DNS record has been published for <strong>${escapeHtml(data.subdomainName)}</strong>.</p>
          ${detailCard([
            { label: "Type", value: String(data.recordType ?? ""), mono: true },
            { label: "Host Name", value: String(data.recordName ?? ""), mono: true },
            { label: "Target Content", value: String(data.recordContent ?? ""), mono: true },
          ])}
        `,
        ctaHtml: pillButton(`${baseUrl}/dashboard/subdomains/${data.subdomainId ?? ""}`, "Inspect Records", "primary"),
        showNotificationSettings: true,
      });

    case "dns_updated":
      return wrapEmailLayout({
        eyebrow: "DNS Updated",
        heading: "DNS record updated",
        bodyHtml: `
          <p style="margin:0;">Your <strong>${escapeHtml(data.recordType)} ${escapeHtml(data.recordName)}</strong> record on <strong>${escapeHtml(data.subdomainName)}</strong> was updated.</p>
          ${detailCard([
            { label: "Subdomain", value: String(data.subdomainName ?? ""), mono: true },
            { label: "Record", value: `${data.recordType ?? ""} ${data.recordName ?? ""}`, mono: true },
            { label: "New Content", value: String(data.recordContent ?? ""), mono: true },
          ])}
        `,
        ctaHtml: pillButton(`${baseUrl}/dashboard/subdomains/${data.subdomainId ?? ""}`, "View Record", "primary"),
        showNotificationSettings: true,
      });

    case "subdomain_down":
      return wrapEmailLayout({
        eyebrow: "Uptime Alert",
        eyebrowTone: "danger",
        heading: "Endpoint health check failed",
        bodyHtml: `
          <p style="margin:0;">Monitoring detected that <strong>${escapeHtml(data.name)}.${escapeHtml(data.domain)}</strong> did not return a healthy response.</p>
          ${detailCard(
            [
              { label: "Subdomain", value: `${data.name ?? ""}.${data.domain ?? ""}`, mono: true },
              { label: "Status Code", value: String(data.statusCode ?? "Unreachable"), mono: true },
              { label: "Checked At", value: String(data.checkedAt ?? "") },
            ],
            "danger",
          )}
        `,
        ctaHtml: pillButton(`${baseUrl}/dashboard/uptime`, "Inspect Uptime Monitor", "danger"),
        showNotificationSettings: true,
      });

    case "account_banned":
      return wrapEmailLayout({
        eyebrow: "Account Notice",
        eyebrowTone: "danger",
        heading: "Account suspended",
        bodyHtml: `
          <p style="margin:0 0 12px 0;">Your ${escapeHtml(appName)} account has been suspended due to a policy or security review.</p>
          <p style="margin:0;color:#6b7280;">If you believe this happened in error, reach out to our team with your account email.</p>
        `,
        ctaHtml: pillButton(`${baseUrl}/contact`, "Contact Support", "primary"),
      });

    case "plan_changed":
      return wrapEmailLayout({
        eyebrow: "Billing & Plan",
        heading: `Plan updated to ${String(data.plan ?? "")}`,
        bodyHtml: `
          <p style="margin:0;">Your ${escapeHtml(appName)} subscription quotas and plan features have been updated.</p>
          ${detailCard([
            { label: "Previous Plan", value: String(data.oldPlan ?? "—") },
            { label: "Current Plan", value: String(data.plan ?? "") },
          ])}
        `,
        ctaHtml: pillButton(`${baseUrl}/dashboard/upgrade`, "View Plan Details", "primary"),
        showNotificationSettings: true,
      });

    case "report_status":
      return wrapEmailLayout({
        eyebrow: "Report Update",
        heading: `Report #${String(data.reportId ?? "")} updated`,
        bodyHtml: `
          <p style="margin:0;">The review status of your submitted report has changed.</p>
          ${detailCard([
            { label: "Report ID", value: `#${data.reportId ?? ""}`, mono: true },
            { label: "Subject", value: String(data.reportSubject ?? "") },
            { label: "Status", value: String(data.status ?? "") },
          ])}
        `,
        ctaHtml: pillButton(`${baseUrl}/dashboard/reports`, "View Reports", "primary"),
        showNotificationSettings: true,
      });

    case "api_key_created":
      return wrapEmailLayout({
        eyebrow: "Security",
        heading: "New API key generated",
        bodyHtml: `
          <p style="margin:0;">A new API key was added to your ${escapeHtml(appName)} account. If you did not create it, revoke it immediately and rotate your password.</p>
          ${detailCard([{ label: "Key Name", value: String(data.keyName ?? ""), mono: true }])}
        `,
        ctaHtml: pillButton(`${baseUrl}/dashboard/api-keys`, "Manage API Keys", "primary"),
        showNotificationSettings: true,
      });
  }
}

async function sendEmail(to: string, subject: string, html: string): Promise<boolean> {
  const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  const { error } = await supabase.functions.invoke("send-email", {
    body: { to, subject, html, text },
  });
  if (error) {
    console.error("send-email edge function error:", error);
    return false;
  }
  return true;
}

export async function sendNotificationEmail(
  to: string,
  template: EmailTemplate,
  data: EmailData,
): Promise<boolean> {
  const subject = getSubject(template, data);
  const html = buildHtml(template, data);
  return sendEmail(to, subject, html);
}

export async function sendPasswordResetEmail(to: string, resetUrl: string): Promise<boolean> {
  const subject = `Reset your ${appName} password`;
  const html = wrapEmailLayout({
    eyebrow: "Security",
    heading: "Reset your password",
    bodyHtml: `
      <p style="margin:0 0 12px 0;">We received a request to reset the password for your ${escapeHtml(appName)} account.</p>
      <p style="margin:0 0 12px 0;">Use the button below to choose a new password. This link remains valid for 1 hour.</p>
      <p style="margin:0;font-size:13px;color:#6b7280;">If you did not request a password reset, you can safely ignore this message.</p>
    `,
    ctaHtml: pillButton(resetUrl, "Reset Password", "primary"),
  });
  return sendEmail(to, subject, html);
}

export { sendEmail };
