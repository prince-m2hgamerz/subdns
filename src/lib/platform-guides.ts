import { isCanonicalHostWithinBoundary, isValidCanonicalFqdn, normalizeDnsName } from "./dns-validation";

export type PlatformGuideId =
  | "vercel"
  | "netlify"
  | "github-pages"
  | "render"
  | "railway"
  | "cloudflare-pages"
  | "firebase"
  | "resend";

export interface PlatformGuideMeta {
  id: PlatformGuideId;
  name: string;
  category: "Hosting" | "Email";
  summary: string;
  docsNote: string;
  proxyGuidance: string;
}

export const PLATFORM_GUIDES: readonly PlatformGuideMeta[] = [
  {
    id: "vercel",
    name: "Vercel",
    category: "Hosting",
    summary: "Point your subdomain with a CNAME (or A record) and verify ownership at _vercel if requested.",
    docsNote:
      "Vercel shows either a CNAME target (such as cname.vercel-dns.com or a project *.vercel-dns-*.com host) or an ownership TXT value starting with vc-domain-verify=.",
    proxyGuidance: "Proxy is OFF by default so Vercel can provision and renew TLS certificates directly.",
  },
  {
    id: "netlify",
    name: "Netlify",
    category: "Hosting",
    summary: "Point traffic via CNAME to <site>.netlify.app, or submit a parent verified-for-netlify token for admin review.",
    docsNote:
      "Parent-level verified-for-netlify TXT tokens apply at the root domain, so SubDNS sends them to an admin approval queue and never publishes them automatically.",
    proxyGuidance: "Proxy is OFF by default so Netlify can issue your TLS certificate cleanly.",
  },
  {
    id: "github-pages",
    name: "GitHub Pages",
    category: "Hosting",
    summary: "Create a CNAME to <username>.github.io and keep your _github-pages-challenge TXT record active.",
    docsNote:
      "GitHub Pages verifies ownership inside your own subdomain using _github-pages-challenge-<user> (keep this TXT record active even after verification).",
    proxyGuidance: "Proxy is OFF by default so GitHub Pages can validate your domain and enforce HTTPS.",
  },
  {
    id: "render",
    name: "Render",
    category: "Hosting",
    summary: "Point a CNAME record to <your-service>.onrender.com (or A record 216.24.57.1 when shown).",
    docsNote:
      "Render docs recommend avoiding extra AAAA records on custom domains and keeping DNS Only (Proxy OFF) until TLS is issued.",
    proxyGuidance: "Proxy is OFF by default so Render can complete automated Let's Encrypt verification.",
  },
  {
    id: "railway",
    name: "Railway",
    category: "Hosting",
    summary: "Add both the CNAME target (<service>.up.railway.app) and _railway-verify TXT verification record.",
    docsNote:
      "Railway asks for a CNAME for traffic plus a TXT record at _railway-verify.<your-subdomain> with the railway-verify=... token.",
    proxyGuidance: "Proxy is OFF by default so Railway can validate ownership and issue SSL cleanly.",
  },
  {
    id: "cloudflare-pages",
    name: "Cloudflare Pages",
    category: "Hosting",
    summary: "Point a CNAME record to <your-project>.pages.dev (and optional _cf-custom-hostname TXT if requested).",
    docsNote:
      "Paste your exact *.pages.dev hostname from Cloudflare Pages > Custom domains.",
    proxyGuidance: "Proxy starts OFF by default; you can enable proxying later in DNS Records if desired.",
  },
  {
    id: "firebase",
    name: "Firebase Hosting",
    category: "Hosting",
    summary: "Add the Firebase TXT verification token (hosting-site=... / firebase=...) and the A IP or CNAME target shown in Console.",
    docsNote:
      "Firebase Hosting shows a TXT record at your domain first, then one or more A IP addresses (or a *.web.app CNAME target).",
    proxyGuidance: "Proxy MUST stay OFF (DNS only) per Firebase Hosting docs for SSL provisioning.",
  },
  {
    id: "resend",
    name: "Resend",
    category: "Email",
    summary: "Add Resend DKIM (resend._domainkey), SPF (send TXT), Bounce (send MX), and optional DMARC TXT records.",
    docsNote:
      "Paste the exact host names shown by Resend (e.g. resend._domainkey, send, or _dmarc) — SubDNS resolves them inside your subdomain.",
    proxyGuidance: "Email records always use DNS Only (Proxy OFF).",
  },
];

export interface ParsedVercelToken {
  ok: true;
  hostname: string;
  token: string;
  normalizedValue: string;
}

export function parseVercelDomainVerifyValue(
  rawValue: string,
): ParsedVercelToken | { ok: false; error: string } {
  const unquoted = String(rawValue || "")
    .trim()
    .replace(/^["']+|["']+$/g, "")
    .trim();
  if (!unquoted) {
    return {
      ok: false,
      error: "Paste the full Vercel value: vc-domain-verify=<hostname>,<token>",
    };
  }

  const lowerPrefix = "vc-domain-verify=";
  if (!unquoted.toLowerCase().startsWith(lowerPrefix)) {
    return {
      ok: false,
      error: 'Vercel verification value must start with "vc-domain-verify=<hostname>,<token>".',
    };
  }

  const remainder = unquoted.slice(lowerPrefix.length);
  const parts = remainder.split(",");
  if (parts.length !== 2) {
    return {
      ok: false,
      error: 'Vercel verification value must follow "vc-domain-verify=<hostname>,<token>".',
    };
  }

  const rawHost = parts[0].trim();
  const token = parts[1].trim();
  const hostname = normalizeDnsName(rawHost);

  if (!isValidCanonicalFqdn(hostname)) {
    return {
      ok: false,
      error: `Invalid hostname "${rawHost}" inside vc-domain-verify token.`,
    };
  }

  if (!token || !/^[a-zA-Z0-9_-]{6,256}$/.test(token)) {
    return {
      ok: false,
      error: "Invalid Vercel verification token suffix (expected alphanumeric/hyphen/underscore token).",
    };
  }

  return {
    ok: true,
    hostname,
    token,
    normalizedValue: `vc-domain-verify=${hostname},${token}`,
  };
}

export function validateVercelHostnameOwnership(
  hostname: string,
  subdomainName: string,
  rootDomain: string,
): { ok: true; hostname: string } | { ok: false; error: string } {
  const cleanHost = normalizeDnsName(hostname);
  const sub = normalizeDnsName(subdomainName);
  const root = normalizeDnsName(rootDomain);
  const ownedBase = `${sub}.${root}`;

  if (cleanHost === root) {
    return {
      ok: false,
      error: `Root domain "${root}" cannot be verified through a user subdomain. "${cleanHost}" is not allowed.`,
    };
  }

  if (!isCanonicalHostWithinBoundary(cleanHost, ownedBase, { allowExact: true, allowChildren: true })) {
    return {
      ok: false,
      error: `Hostname "${cleanHost}" is outside your owned subdomain "${ownedBase}". Vercel _vercel verification only allows your subdomain or a child host under it.`,
    };
  }

  return { ok: true, hostname: cleanHost };
}

export function parseNetlifyVerificationToken(
  rawValue: string,
): { ok: true; normalizedValue: string } | { ok: false; error: string } {
  const cleaned = String(rawValue || "")
    .trim()
    .replace(/^["']+|["']+$/g, "")
    .trim();

  if (!cleaned) {
    return { ok: false, error: "Paste the verification token shown in your Netlify dashboard." };
  }
  if (cleaned.length < 6 || cleaned.length > 512) {
    return { ok: false, error: "Netlify verification token must be between 6 and 512 characters." };
  }
  if (/[\r\n\0]/.test(cleaned)) {
    return { ok: false, error: "Netlify verification token must be a single-line value." };
  }
  return { ok: true, normalizedValue: cleaned };
}
