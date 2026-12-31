export const SUPPORT_CATEGORIES = [
  "GENERAL",
  "BILLING",
  "DNS_TECHNICAL",
  "ACCOUNT_KYC",
  "ABUSE_SECURITY",
] as const;

export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

export const SUPPORT_CATEGORY_LABELS: Record<SupportCategory, string> = {
  GENERAL: "General Help",
  BILLING: "Billing & Subscriptions",
  DNS_TECHNICAL: "DNS & Subdomains",
  ACCOUNT_KYC: "Account & KYC Verification",
  ABUSE_SECURITY: "Abuse & Security",
};

export const SUPPORT_PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;
export type SupportPriority = (typeof SUPPORT_PRIORITIES)[number];

export const SUPPORT_STATUSES = [
  "OPEN",
  "IN_PROGRESS",
  "WAITING_ON_USER",
  "RESOLVED",
  "CLOSED",
] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_ATTACHMENTS_PER_MESSAGE = 3;

export const ALLOWED_ATTACHMENT_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
]);

export interface SupportFaqItem {
  id: string;
  category: SupportCategory;
  question: string;
  answer: string;
}

export const SUPPORT_FAQS: SupportFaqItem[] = [
  {
    id: "faq-billing-expiry",
    category: "BILLING",
    question: "What happens if my Silver or Gold subscription expires or a payment fails?",
    answer:
      "When a 30-day billing period ends without renewal, your account reverts automatically to Bronze limits and we send an overdue email with a Pay Now button. Existing subdomains and DNS records remain intact — paying immediately restores your higher quotas and paid features.",
  },
  {
    id: "faq-billing-gst-invoice",
    category: "BILLING",
    question: "Where can I download GST invoices or retry an unpaid order?",
    answer:
      "Open Dashboard -> Billing & Subscriptions. You can download PDF GST invoices for any order and click Pay Now next to any PENDING, FAILED, or EXPIRED invoice to jump straight back into Cashfree checkout.",
  },
  {
    id: "faq-plans-features",
    category: "GENERAL",
    question: "Which features require Silver or Gold instead of Bronze?",
    answer:
      "Bronze (free) includes 5 subdomains, 50 DNS records, 3 API keys, Cloudflare orange-cloud proxy, and 7-day logs. Silver (₹49/month) unlocks 30 subdomains, 500 DNS records, 10 API keys, custom domains (BYOD), delegated NS, webhooks, uptime monitors, ownership PDF certificates, and 30-day logs. Gold (₹149/month) raises limits to 100 subdomains, 2,500 DNS records, 25 API keys, 50 uptime monitors, 90-day retention, and priority support.",
  },
  {
    id: "faq-dns-propagation",
    category: "DNS_TECHNICAL",
    question: "How long do subdomain and DNS record changes take to go live?",
    answer:
      "SubDNS provisions records straight to Cloudflare's global anycast edge, so updates typically resolve worldwide within 10 to 60 seconds. Use our Propagation Checker on any DNS record to inspect public resolvers.",
  },
  {
    id: "faq-custom-domain",
    category: "DNS_TECHNICAL",
    question: "How do I connect a Custom Domain (BYOD) on Silver or Gold?",
    answer:
      "Go to Dashboard -> Custom Domains, enter your domain, add the generated TXT verification token (`sdns-verify-...`) at your registrar, and click Verify. Once verified, traffic can route cleanly to your SubDNS target.",
  },
  {
    id: "faq-kyc",
    category: "ACCOUNT_KYC",
    question: "How long does KYC verification take?",
    answer:
      "Submitted KYC requests are reviewed by administrators in Dashboard -> Support / Admin KYC. You will receive an update if additional clarification is requested or once approved.",
  },
  {
    id: "faq-abuse",
    category: "ABUSE_SECURITY",
    question: "How do I report phishing or suspicious activity on a subdomain?",
    answer:
      "Open a ticket under Abuse & Security (or visit /dashboard/report) with the offending hostname and screenshots or logs attached. Our security team reviews reports promptly.",
  },
];

export function generateTicketNumber(): string {
  const rand = Math.floor(100000 + Math.random() * 900000);
  return `TKT-${rand}`;
}

export function sanitizeFileName(name: string): string {
  const base = name.split(/[/\\]/).pop() || "attachment";
  return base.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "attachment";
}

export interface ParsedAttachment {
  fileName: string;
  mimeType: string;
  fileSize: number;
  contentBase64: string;
}

export async function parseSupportAttachments(files: FormDataEntryValue[]): Promise<{
  ok: boolean;
  attachments: ParsedAttachment[];
  error?: string;
}> {
  const realFiles = files.filter((f): f is File => typeof File !== "undefined" && f instanceof File && f.size > 0);
  if (realFiles.length > MAX_ATTACHMENTS_PER_MESSAGE) {
    return {
      ok: false,
      attachments: [],
      error: `At most ${MAX_ATTACHMENTS_PER_MESSAGE} attachments are allowed per message.`,
    };
  }

  const parsed: ParsedAttachment[] = [];
  for (const file of realFiles) {
    if (file.size > MAX_ATTACHMENT_BYTES) {
      return {
        ok: false,
        attachments: [],
        error: `Attachment "${file.name}" exceeds the 5 MB limit.`,
      };
    }
    const mime = (file.type || "").toLowerCase();
    if (!ALLOWED_ATTACHMENT_MIMES.has(mime)) {
      return {
        ok: false,
        attachments: [],
        error: `Unsupported file type "${file.type || "unknown"}" for "${file.name}". Allowed: PNG, JPEG, WebP, GIF, PDF, TXT.`,
      };
    }
    const buf = Buffer.from(await file.arrayBuffer());
    parsed.push({
      fileName: sanitizeFileName(file.name),
      mimeType: mime,
      fileSize: buf.byteLength,
      contentBase64: buf.toString("base64"),
    });
  }

  return { ok: true, attachments: parsed };
}
