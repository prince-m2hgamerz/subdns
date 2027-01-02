export interface DnsRecord {
  id: string;
  type: string;
  name: string;
  content: string;
  ttl: number | null;
  priority: number | null;
  proxied: boolean;
  comment?: string | null;
  data?: Record<string, unknown> | null;
  status: string;
  cloudflareId: string | null;
  createdAt: string;
}

export interface Subdomain {
  id: string;
  name: string;
  domain: string;
  target: string;
  type: string;
  proxied: boolean;
  status: string;
  dnsMode: "STANDARD" | "DELEGATED";
  nameservers: string[] | null;
  dnsRecords: DnsRecord[];
}

export interface DomainVerification {
  id: string;
  userId: string;
  subdomainId: string;
  provider: "vercel" | "netlify";
  status: "PENDING_APPROVAL" | "ACTIVE" | "REJECTED" | "REVOKED";
  scopeType: string;
  recordName: string;
  fqdn: string;
  targetHostname: string;
  value: string;
  cloudflareId: string | null;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DnsPreset {
  label: string;
  type: string;
  name?: string;
  content: string;
  ttl: number | null;
  priority: number | null;
  proxied: boolean;
}

export const DNS_PRESETS: readonly DnsPreset[] = [
  { label: "Vercel (CNAME)", type: "CNAME", name: "@", content: "cname.vercel-dns.com", ttl: 1, priority: null, proxied: false },
  { label: "Vercel (A)", type: "A", name: "@", content: "76.76.21.21", ttl: 1, priority: null, proxied: false },
  { label: "Netlify", type: "CNAME", name: "@", content: "{subdomain}.netlify.app", ttl: 1, priority: null, proxied: false },
  { label: "GitHub Pages", type: "CNAME", name: "@", content: "{subdomain}.github.io", ttl: 1, priority: null, proxied: false },
  { label: "Render", type: "CNAME", name: "@", content: "{subdomain}.onrender.com", ttl: 1, priority: null, proxied: false },
  { label: "Railway", type: "CNAME", name: "@", content: "{subdomain}.up.railway.app", ttl: 1, priority: null, proxied: false },
  { label: "Cloudflare Pages", type: "CNAME", name: "@", content: "{subdomain}.pages.dev", ttl: 1, priority: null, proxied: false },
  { label: "Firebase Hosting", type: "CNAME", name: "@", content: "{subdomain}.web.app", ttl: 1, priority: null, proxied: false },
  { label: "Resend (SPF)", type: "TXT", name: "send", content: "v=spf1 include:amazonses.com ~all", ttl: 1, priority: null, proxied: false },
  { label: "Resend (MX)", type: "MX", name: "send", content: "feedback-smtp.us-east-1.amazonses.com", ttl: 3600, priority: 10, proxied: false },
  { label: "Fly.io", type: "CNAME", name: "@", content: "fly.io", ttl: 1, priority: null, proxied: false },
  { label: "Google Workspace", type: "MX", name: "@", content: "ASPMX.L.GOOGLE.COM", ttl: 3600, priority: 1, proxied: false },
  { label: "Zoho Mail", type: "MX", name: "@", content: "mx.zohomail.com", ttl: 3600, priority: 10, proxied: false },
  { label: "Cloudflare Email", type: "MX", name: "@", content: "route1.mx.cloudflare.net", ttl: 3600, priority: 10, proxied: false },
];
