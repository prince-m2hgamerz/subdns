import { supabase } from "./supabase";

type ActivityEvent =
  | "DNS_CREATED" | "DNS_DELETED" | "DNS_UPDATED" | "DNS_BULK_DELETED" | "DNS_RECORD_ADOPTED" | "DNS_LEASE_WARNED" | "DNS_LEASE_EXPIRED"
  | "SUBDOMAIN_CREATED" | "SUBDOMAIN_DELETED" | "SUBDOMAIN_UPDATED" | "SUBDOMAIN_BULK_DELETED"
  | "LOGIN" | "LOGOUT" | "REGISTER" | "API_REQUEST"
  | "SECURITY_EVENT" | "PROXY_ENABLED" | "PROXY_DISABLED"
  | "API_KEY_CREATED" | "API_KEY_UPDATED" | "API_KEY_DELETED" | "API_KEY_REVOKED" | "API_KEY_PERMISSION_DENIED"
  | "ACME_CERT_REQUESTED" | "ACME_CERT_ISSUED" | "ACME_CERT_RENEWED" | "ACME_CERT_FAILED" | "ACME_PRIVATE_KEY_DOWNLOADED"
  | "ADMIN_DNS_CREATED" | "ADMIN_DNS_DELETED" | "ADMIN_DNS_UPDATED" | "ADMIN_SUBDOMAIN_CREATED" | "ADMIN_SUBDOMAIN_DELETED" | "ADMIN_SUBDOMAIN_UPDATED"
  | "CONTACT_SENT" | "REPORT_SUBMITTED"
  | "SUBSCRIPTION_CREATED" | "SUBSCRIPTION_ACTIVATED" | "SUBSCRIPTION_FAILED" | "SUBSCRIPTION_CANCELLED" | "SUBSCRIPTION_EXPIRED" | "SUBSCRIPTION_DUE_NOTIFIED" | "SUBSCRIPTION_OVERDUE_NOTIFIED"
  | "SUPPORT_TICKET_CREATED" | "SUPPORT_TICKET_REPLIED" | "SUPPORT_TICKET_UPDATED"
  | "ADMIN_EMAIL_SENT" | "ADMIN_BULK_EMAIL_SENT"
  | "VERIFICATION_CREATED" | "NETLIFY_VERIFICATION_QUEUED" | "VERIFICATION_DELETED"
  | "ADMIN_VERIFICATION_APPROVED" | "ADMIN_VERIFICATION_REJECTED" | "ADMIN_VERIFICATION_REVOKED";

export async function logActivity(params: {
  userId?: string;
  subdomainId?: string;
  ip?: string;
  userAgent?: string;
  type?: ActivityEvent;
  event?: ActivityEvent;
  description?: string;
  metadata?: unknown;
}) {
  try {
    await supabase.from("activities").insert({
      type: params.type || params.event || "API_REQUEST",
      description:
        params.description ||
        (typeof params.metadata === "string"
          ? params.metadata
          : JSON.stringify(params.metadata || {})),
      user_id: params.userId,
      subdomain_id: params.subdomainId,
      ip: params.ip,
      user_agent: params.userAgent,
      metadata: typeof params.metadata === "object" && params.metadata !== null
        ? params.metadata
        : {},
    });
  } catch (error) {
    console.error("Failed to log activity:", error);
  }
}
