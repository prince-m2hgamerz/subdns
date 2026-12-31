import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDate(date: Date | string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(date));
}

export function formatRelativeTime(date: Date | string): string {
  const now = new Date();
  const d = new Date(date);
  const diff = now.getTime() - d.getTime();
  const mins = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days < 7) return `${days}d ago`;
  return formatDate(date);
}

export function generateApiKey(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  const prefix = "sdns_";
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  let key = prefix;
  for (let i = 0; i < bytes.length; i++) {
    key += chars.charAt(bytes[i] % chars.length);
  }
  return key;
}

export function sanitizeSearchTerm(value: string, maxLen = 80): string {
  return value
    .replace(/[,:()*%\\"'\n\r]/g, "")
    .trim()
    .slice(0, maxLen);
}

export function safeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function safeHref(href: string | undefined): string {
  if (!href) return "#";
  const trimmed = href.trim();
  if (trimmed.startsWith("/") || trimmed.startsWith("#")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "mailto:") {
      return trimmed;
    }
  } catch {
    // Disallow relative non-slash or malformed schemes
  }
  return "#";
}

export function isValidSubdomain(name: string): boolean {
  return /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(name);
}

const RESERVED_NAMES = [
  "admin", "mail", "ftp", "root", "localhost", "www",
  "support", "abuse", "api", "cloudflare", "vercel",
  "ns1", "ns2", "ns3", "ns4", "smtp", "imap", "pop3",
  "blog", "help", "status", "docs", "dev", "staging",
  "test", "demo", "app", "dashboard", "console", "cdn",
  "assets", "static", "media", "img", "css", "js", "fonts",
];

export function isReservedName(name: string): boolean {
  return RESERVED_NAMES.includes(name.toLowerCase());
}

export function getReservedNames(): string[] {
  return RESERVED_NAMES;
}

export function truncate(str: string, length: number): string {
  if (str.length <= length) return str;
  return str.slice(0, length) + "...";
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

export function parseUserAgent(ua: string): string {
  if (ua.includes("Chrome")) return "Chrome";
  if (ua.includes("Firefox")) return "Firefox";
  if (ua.includes("Safari")) return "Safari";
  if (ua.includes("Edge")) return "Edge";
  return "Unknown";
}
