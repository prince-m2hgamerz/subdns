import { isIP } from "node:net";
import { supabase } from "./supabase";

export interface AbuseResult {
  score: number;
  signals: AbuseSignal[];
  verdict: "allow" | "review_async" | "review_sync" | "block";
}

export interface AbuseSignal {
  name: string;
  points: number;
  detail: string;
}

const PHISHING_KEYWORDS = [
  "login", "signin", "verify", "account", "secure", "authenticate",
  "banking", "wallet", "password", "credential", "update-payment",
  "confirm-identity", "2fa", "two-factor", "recovery", "support-",
  "helpdesk", "admin-", "webmail", "outlook-", "office365",
  "dropbox", "google-", "apple-", "paypal", "amazon-", "netflix",
  "steam-", "discord-", "github-", "telegram-", "whatsapp-",
  "free-", "claim-", "win-", "prize", "reward", "bonus",
  "crypto-", "bitcoin", "eth-", "token-", "airdrop", "nft-",
  "metamask", "trust-", "defi-", "swap-", "bridge-",
];

const HOMOGLYPH_MAP: Record<string, string[]> = {
  "a": ["а", "à", "á", "â", "ã", "ä", "å", "ɑ"],
  "c": ["с", "ç", "č"],
  "e": ["е", "è", "é", "ê", "ë", "ě"],
  "i": ["і", "ì", "í", "î", "ï"],
  "o": ["о", "ò", "ó", "ô", "õ", "ö", "ø"],
  "u": ["и", "ù", "ú", "û", "ü"],
  "y": ["у", "ÿ"],
  "p": ["р"],
  "s": ["ѕ"],
  "x": ["х"],
  "b": ["ь", "ъ"],
  "k": ["к"],
  "m": ["м"],
  "t": ["т"],
  "h": ["н"],
};

const KNOWN_MALICIOUS_IPS = new Set<string>([]);

const SUSPICIOUS_TLDS = new Set([".tk", ".ml", ".ga", ".cf", ".gq"]);

function domainEntropy(name: string): number {
  const len = name.length;
  if (len === 0) return 0;
  const freq: Record<string, number> = {};
  for (const ch of name.toLowerCase()) {
    freq[ch] = (freq[ch] || 0) + 1;
  }
  let entropy = 0;
  for (const ch of Object.keys(freq)) {
    const p = freq[ch] / len;
    entropy -= p * (Math.log2(p));
  }
  return entropy;
}

function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

function hasHomoglyphs(name: string): boolean {
  for (const ch of name) {
    for (const latin of Object.keys(HOMOGLYPH_MAP)) {
      if (HOMOGLYPH_MAP[latin].includes(ch)) return true;
    }
  }
  return false;
}

function isMixedScript(name: string): boolean {
  const scripts = new Set<string>();
  for (const ch of name) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x0400 && code <= 0x04FF) scripts.add("cyrillic");
    else if (code >= 0x0370 && code <= 0x03FF) scripts.add("greek");
    else if (code >= 0x4E00 && code <= 0x9FFF) scripts.add("cjk");
    else if (code >= 0x0600 && code <= 0x06FF) scripts.add("arabic");
    else if (code >= 0xAC00 && code <= 0xD7AF) scripts.add("hangul");
    else if (code >= 0x0E00 && code <= 0x0E7F) scripts.add("thai");
    else if ((code >= 0x0020 && code <= 0x007E) || (code >= 0x00C0 && code <= 0x024F)) scripts.add("latin");
  }
  return scripts.size > 1;
}

export function scoreSubdomainName(
  name: string,
  targetDomain: string,
  targetIp?: string | null,
): AbuseSignal[] {
  const signals: AbuseSignal[] = [];
  const lower = name.toLowerCase();

  for (const kw of PHISHING_KEYWORDS) {
    if (lower.includes(kw)) {
      signals.push({ name: "phishing_keyword", points: 25, detail: `Contains phishing keyword: "${kw}"` });
      break;
    }
  }

  if (lower !== name) {
    signals.push({ name: "mixed_case", points: 5, detail: "Subdomain uses mixed case" });
  }

  if (hasHomoglyphs(lower) || isMixedScript(name)) {
    signals.push({ name: "homoglyph_mixed_script", points: 40, detail: "Contains homoglyph characters or mixed scripts" });
  }

  for (const domain of ["google", "facebook", "amazon", "apple", "microsoft", "netflix",
    "paypal", "instagram", "whatsapp", "twitter", "discord", "telegram",
    "github", "gitlab", "dropbox", "cloudflare", "wordpress", "shopify",
  ]) {
    const dist = levenshtein(lower, domain);
    if (dist <= 2 && dist > 0) {
      signals.push({ name: "typosquatting", points: 40, detail: `Typosquats "${domain}" (Levenshtein: ${dist})` });
      break;
    }
  }

  const entropy = domainEntropy(lower);
  if (entropy > 3.5) {
    signals.push({ name: "high_entropy", points: 20, detail: `High entropy (${entropy.toFixed(2)} bits/char)` });
  }

  if (targetIp && KNOWN_MALICIOUS_IPS.has(targetIp)) {
    signals.push({ name: "malicious_target", points: 25, detail: `DNS target IP is known malicious: ${targetIp}` });
  }

  for (const tld of SUSPICIOUS_TLDS) {
    if (targetDomain.toLowerCase().endsWith(tld)) {
      signals.push({ name: "suspicious_tld", points: 10, detail: `Target domain uses suspicious TLD: ${tld}` });
      break;
    }
  }

  return signals;
}

export async function checkAbuseVelocity(
  userId: string,
): Promise<AbuseSignal[]> {
  const signals: AbuseSignal[] = [];
  const windowStart = new Date(Date.now() - 3600_000).toISOString();

  const { count: recentCount, error: countError } = await supabase
    .from("subdomains")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", windowStart);

  if (!countError && (recentCount ?? 0) >= 10) {
    signals.push({
      name: "velocity_per_account",
      points: 30,
      detail: `${recentCount} subdomains created in last hour (per-account limit: 10)`,
    });
  }

  const { data: userData } = await supabase
    .from("users")
    .select("created_at")
    .eq("id", userId)
    .single();

  if (userData) {
    const accountAge = Date.now() - new Date(userData.created_at).getTime();
    const accountDays = accountAge / (1000 * 60 * 60 * 24);
    if (accountDays < 7) {
      signals.push({
        name: "new_account",
        points: 10,
        detail: `Account is ${accountDays.toFixed(1)} days old`,
      });
    }
  }

  return signals;
}

export function scoreTargetDomain(targetDomain: string): AbuseSignal[] {
  const signals: AbuseSignal[] = [];
  const lower = targetDomain.toLowerCase();

  const domainBrands = [
    "google", "facebook", "amazon", "apple", "microsoft",
    "netflix", "paypal", "instagram", "whatsapp", "twitter",
    "discord", "telegram", "github", "dropbox", "cloudflare",
  ];
  for (const brand of domainBrands) {
    if (lower.includes(brand)) {
      signals.push({
        name: "brand_in_target",
        points: 15,
        detail: `Target domain "${targetDomain}" contains brand "${brand}"`,
      });
      break;
    }
  }

  return signals;
}

export function computeVerdict(score: number): AbuseResult["verdict"] {
  if (score >= 85) return "block";
  if (score >= 60) return "review_sync";
  if (score >= 30) return "review_async";
  return "allow";
}

const SHORTENER_AND_ABUSE_FORWARDERS = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "ow.ly",
  "is.gd",
  "rebrand.ly",
  "cutt.ly",
  "rb.gy",
  "shorturl.at",
  "tiny.cc",
  "0x0.st",
  "transfer.sh",
  "iplogger.org",
  "grabify.link",
]);

const HIGH_RISK_FORWARDER_TLDS = [".tk", ".ml", ".ga", ".cf", ".gq", ".icu", ".buzz", ".top"];

/**
 * Checks whether an IP address belongs to loopback, private RFC1918,
 * link-local / cloud metadata (169.254.0.0/16), CGNAT (100.64.0.0/10),
 * or non-routable space. Documentation ranges (192.0.2/24, 198.51.100/24, 203.0.113/24)
 * remain permitted.
 */
export function isDisallowedPublicIp(rawIp: string): string | null {
  const ip = rawIp.trim().toLowerCase();
  const family = isIP(ip);
  if (family === 4) {
    const parts = ip.split(".").map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return "Malformed IPv4 target";
    }
    const [a, b] = parts;
    if (a === 0) return "Unspecified network 0.0.0.0/8 is not allowed";
    if (a === 10) return "Private RFC1918 IPv4 (10.0.0.0/8) is not allowed on public DNS";
    if (a === 100 && b >= 64 && b <= 127) {
      return "Shared CGNAT space (100.64.0.0/10) is not allowed on public DNS";
    }
    if (a === 127) return "Loopback IPv4 (127.0.0.0/8) is not allowed on public DNS";
    if (a === 169 && b === 254) {
      return "Link-local / cloud metadata IP (169.254.0.0/16) is blocked";
    }
    if (a === 172 && b >= 16 && b <= 31) {
      return "Private RFC1918 IPv4 (172.16.0.0/12) is not allowed on public DNS";
    }
    if (a === 192 && b === 168) {
      return "Private RFC1918 IPv4 (192.168.0.0/16) is not allowed on public DNS";
    }
    if (a >= 224) return "Multicast/reserved IPv4 space is not allowed";
    return null;
  }

  if (family === 6) {
    const compact = ip.replace(/^\[|\]$/g, "");
    if (compact === "::" || compact === "::1" || /^0*:0*:0*:0*:0*:0*:0*:[01]$/.test(compact)) {
      return "Loopback/unspecified IPv6 (:: / ::1) is not allowed on public DNS";
    }
    if (/^(fc|fd)[0-9a-f]{2}:/i.test(compact)) {
      return "Unique-local private IPv6 (fc00::/7) is not allowed on public DNS";
    }
    if (/^fe[89ab][0-9a-f]:/i.test(compact)) {
      return "Link-local IPv6 (fe80::/10) is not allowed on public DNS";
    }
    if (compact.startsWith("::ffff:")) {
      const mappedV4 = compact.slice("::ffff:".length);
      return isDisallowedPublicIp(mappedV4);
    }
    return null;
  }

  return null;
}

export interface DnsTargetSafetyResult {
  allowed: boolean;
  score: number;
  signals: AbuseSignal[];
  verdict: AbuseResult["verdict"];
  reason?: string;
}

export function inspectDnsTargetSafety(params: {
  type: string;
  name?: string;
  content: string;
  data?: Record<string, unknown> | null;
  targetDomain?: string;
  blockedIps?: string[];
  blockedDomains?: string[];
}): DnsTargetSafetyResult {
  const type = String(params.type || "").trim().toUpperCase();
  const content = String(params.content || "").trim();
  const structuredTarget =
    params.data && typeof params.data === "object"
      ? String(params.data.target ?? params.data.replacement ?? params.data.value ?? "").trim()
      : "";
  const effectiveTarget = structuredTarget || content;
  const cleanHost = effectiveTarget.toLowerCase().replace(/\.+$/, "");
  const signals: AbuseSignal[] = [];

  if (type === "A" || type === "AAAA") {
    const ipProblem = isDisallowedPublicIp(content);
    if (ipProblem) {
      signals.push({
        name: "disallowed_internal_ip",
        points: 95,
        detail: ipProblem,
      });
    }
    if (KNOWN_MALICIOUS_IPS.has(cleanHost) || params.blockedIps?.includes(cleanHost)) {
      signals.push({
        name: "blocklisted_target_ip",
        points: 100,
        detail: `Target IP "${content}" is blocklisted for abuse`,
      });
    }
  }

  // Check ipv4hint / ipv6hint embedded in HTTPS / SVCB parameter values
  if (type === "HTTPS" || type === "SVCB") {
    const rawParams =
      params.data && typeof params.data === "object"
        ? String(params.data.value ?? "")
        : content;
    const hintMatches = rawParams.matchAll(/\b(?:ipv4hint|ipv6hint)=["']?([^\s"']+)["']?/gi);
    for (const match of hintMatches) {
      const ips = match[1].split(",").map((s) => s.trim()).filter(Boolean);
      for (const ip of ips) {
        const ipProblem = isDisallowedPublicIp(ip);
        if (ipProblem) {
          signals.push({
            name: "disallowed_internal_ip_hint",
            points: 95,
            detail: `${type} IP hint "${ip}": ${ipProblem}`,
          });
        }
        if (KNOWN_MALICIOUS_IPS.has(ip.toLowerCase()) || params.blockedIps?.includes(ip.toLowerCase())) {
          signals.push({
            name: "blocklisted_ip_hint",
            points: 100,
            detail: `${type} IP hint "${ip}" is blocklisted for abuse`,
          });
        }
      }
    }
  }

  if (
    type === "CNAME" ||
    type === "MX" ||
    type === "NS" ||
    type === "SRV" ||
    type === "CAA" ||
    type === "PTR" ||
    type === "HTTPS" ||
    type === "SVCB" ||
    type === "NAPTR"
  ) {
    let hostPart =
      !structuredTarget && (type === "HTTPS" || type === "SVCB")
        ? (cleanHost.split(/\s+/)[1] || cleanHost)
        : (cleanHost.split(/\s+/).pop() || cleanHost);
    hostPart = hostPart.replace(/^"|"$/g, "");
    if (/^https?:\/\//i.test(hostPart)) {
      try {
        hostPart = new URL(hostPart).hostname.toLowerCase();
      } catch {}
    } else if (hostPart.startsWith("mailto:") && hostPart.includes("@")) {
      hostPart = hostPart.split("@").pop() || hostPart;
    }
    if (
      SHORTENER_AND_ABUSE_FORWARDERS.has(hostPart) ||
      Array.from(SHORTENER_AND_ABUSE_FORWARDERS).some((d) => hostPart.endsWith(`.${d}`))
    ) {
      signals.push({
        name: "malware_or_shortener_forwarder",
        points: 90,
        detail: `${type} target "${hostPart}" is a prohibited URL-shortener or abuse forwarder domain`,
      });
    }

    if (
      params.blockedDomains?.some(
        (d) => hostPart === d.toLowerCase() || hostPart.endsWith(`.${d.toLowerCase()}`),
      )
    ) {
      signals.push({
        name: "blocklisted_target_domain",
        points: 100,
        detail: `Target domain "${hostPart}" is on the platform abuse blocklist`,
      });
    }

    if (isIP(hostPart) && type !== "CAA" && type !== "HTTPS" && type !== "SVCB") {
      signals.push({
        name: "ip_literal_in_hostname_record",
        points: 45,
        detail: `${type} target "${hostPart}" should be a hostname rather than a raw IP literal`,
      });
    }

    const combined = `${params.name || ""} ${hostPart}`.toLowerCase();
    const hasHighRiskTld = HIGH_RISK_FORWARDER_TLDS.some((tld) => hostPart.endsWith(tld));
    const hasPhishKw = PHISHING_KEYWORDS.some((kw) => combined.includes(kw));
    if (hasHighRiskTld && hasPhishKw) {
      signals.push({
        name: "phishing_forwarder_combo",
        points: 90,
        detail: `High-risk TLD + phishing pattern detected in ${type} target "${hostPart}"`,
      });
    }
  }

  if (type === "TXT") {
    const lowerTxt = content.toLowerCase();
    if (
      /powershell\s+-(e|enc|encodedcommand)|curl\s+.*\|\s*(sh|bash)|wget\s+.*\|\s*(sh|bash)|mshta\s+http|<script[\s>]/i.test(
        lowerTxt,
      )
    ) {
      signals.push({
        name: "malicious_txt_payload",
        points: 95,
        detail: "TXT record contains executable stager / script delivery pattern",
      });
    }
  }

  const score = signals.reduce((s, x) => s + x.points, 0);
  const verdict = computeVerdict(score);
  const blocked = verdict === "block";

  return {
    allowed: !blocked,
    score,
    signals,
    verdict,
    ...(blocked
      ? {
          reason:
            signals[0]?.detail ||
            "DNS target blocked by SubDNS anti-malware and phishing protection.",
        }
      : {}),
  };
}

/**
 * Checks if a user has unresolved or rejected high-risk abuse flags,
 * preventing orange-cloud proxy usage on flagged accounts to protect Cloudflare zones.
 */
export async function hasUnresolvedAbuseFlags(userId: string): Promise<boolean> {
  try {
    const { data } = await supabase
      .from("abuse_flags")
      .select("id, review_status, score")
      .eq("user_id", userId)
      .in("review_status", ["pending", "rejected"]);

    const rows = Array.isArray(data) ? data : [];
    return rows.some(
      (r) => r.review_status === "rejected" || Number(r.score ?? 0) >= 30,
    );
  } catch {
    return false;
  }
}
