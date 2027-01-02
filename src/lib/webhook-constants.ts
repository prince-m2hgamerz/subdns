export type WebhookEvent =
  | "subdomain.created"
  | "subdomain.updated"
  | "subdomain.deleted"
  | "subdomain.flagged"
  | "subdomain.suspended"
  | "subdomain.down"
  | "dns.created"
  | "dns.updated"
  | "dns.deleted"
  | "dns.stale_warning"
  | "dns.lease_expired"
  | "dns.record.created"
  | "dns.record.updated"
  | "dns.record.deleted"
  | "ssl.issued"
  | "ssl.renewed"
  | "ssl.failed"
  | "verification.completed"
  | "uptime_monitor.down"
  | "uptime_monitor.up"
  | "account.banned"
  | "account.unbanned"
  | "account.warning"
  | "plan.changed"
  | "subscription.due"
  | "subscription.overdue"
  | "payment.failed"
  | "report.status"
  | "api_key.created"
  | "api_key.deleted"
  | "user.login"
  | "support.ticket.created"
  | "support.ticket.updated"
  | "custom_domain.created";

export const ALL_WEBHOOK_EVENTS: WebhookEvent[] = [
  "subdomain.created",
  "subdomain.updated",
  "subdomain.deleted",
  "subdomain.flagged",
  "subdomain.suspended",
  "subdomain.down",
  "dns.created",
  "dns.updated",
  "dns.deleted",
  "dns.record.created",
  "dns.record.updated",
  "dns.record.deleted",
  "dns.stale_warning",
  "dns.lease_expired",
  "ssl.issued",
  "ssl.renewed",
  "ssl.failed",
  "verification.completed",
  "uptime_monitor.down",
  "uptime_monitor.up",
  "account.banned",
  "account.unbanned",
  "account.warning",
  "plan.changed",
  "subscription.due",
  "subscription.overdue",
  "payment.failed",
  "report.status",
  "api_key.created",
  "api_key.deleted",
  "user.login",
  "support.ticket.created",
  "support.ticket.updated",
  "custom_domain.created",
];

export const WEBHOOK_EVENT_LABELS: Record<WebhookEvent, string> = {
  "subdomain.created": "Subdomain Created",
  "subdomain.updated": "Subdomain Updated",
  "subdomain.deleted": "Subdomain Deleted",
  "subdomain.flagged": "Subdomain Flagged",
  "subdomain.suspended": "Subdomain Suspended",
  "subdomain.down": "Subdomain Down",
  "dns.created": "DNS Record Created",
  "dns.updated": "DNS Record Updated",
  "dns.deleted": "DNS Record Deleted",
  "dns.record.created": "DNS Record Created",
  "dns.record.updated": "DNS Record Updated",
  "dns.record.deleted": "DNS Record Deleted",
  "dns.stale_warning": "DNS Lease Stale Warning",
  "dns.lease_expired": "DNS Lease Expired",
  "ssl.issued": "SSL Certificate Issued",
  "ssl.renewed": "SSL Certificate Renewed",
  "ssl.failed": "SSL Certificate Failed",
  "verification.completed": "Verification Completed",
  "uptime_monitor.down": "Uptime Monitor Down",
  "uptime_monitor.up": "Uptime Monitor Up",
  "account.banned": "Account Banned",
  "account.unbanned": "Account Restored",
  "account.warning": "Account Warning",
  "plan.changed": "Plan Changed",
  "subscription.due": "Subscription Due",
  "subscription.overdue": "Subscription Overdue",
  "payment.failed": "Payment Failed",
  "report.status": "Report Status",
  "api_key.created": "API Key Created",
  "api_key.deleted": "API Key Deleted",
  "user.login": "Account Sign-In",
  "support.ticket.created": "Support Ticket Created",
  "support.ticket.updated": "Support Ticket Updated",
  "custom_domain.created": "Custom Domain Created",
};

export const DEVELOPER_WEBHOOK_EVENTS: WebhookEvent[] = [
  "subdomain.created",
  "subdomain.updated",
  "subdomain.deleted",
  "dns.record.created",
  "dns.record.updated",
  "dns.record.deleted",
  "dns.stale_warning",
  "dns.lease_expired",
  "ssl.issued",
  "ssl.renewed",
  "ssl.failed",
  "verification.completed",
];

export const DEVELOPER_EVENT_LABELS: Record<string, string> = {
  "subdomain.created": "Subdomain Created",
  "subdomain.updated": "Subdomain Updated",
  "subdomain.deleted": "Subdomain Deleted",
  "dns.record.created": "DNS Record Created",
  "dns.record.updated": "DNS Record Updated",
  "dns.record.deleted": "DNS Record Deleted",
  "dns.stale_warning": "DNS Lease Stale Warning",
  "dns.lease_expired": "DNS Lease Expired",
  "ssl.issued": "SSL Certificate Issued",
  "ssl.renewed": "SSL Certificate Renewed",
  "ssl.failed": "SSL Certificate Failed",
  "verification.completed": "Verification Completed",
};

export interface WebhookRow {
  id: string;
  user_id: string;
  url: string;
  events: WebhookEvent[];
  secret: string | null;
  is_active: boolean;
  max_retries: number;
  last_sent_at: string | null;
  last_status: number | null;
  created_at: string;
}

export interface WebhookDelivery {
  id: string;
  webhook_id: string;
  event: string;
  url: string;
  status: number;
  ok: boolean;
  request_body: string;
  response_body: string;
  duration_ms: number;
  attempt: number;
  max_retries: number;
  created_at: string;
}
