import Conf from "conf";

interface SubdnsCliSchema {
  apiKey?: string;
  baseUrl?: string;
  defaultDomain?: string;
}

const config = new Conf<SubdnsCliSchema>({
  projectName: "subdns",
});

const DEFAULT_BASE_URL = "https://subdns.m2hio.in";

export function normalizeBaseUrl(raw?: string): string {
  const cleaned = (raw || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  return cleaned.endsWith("/api") ? cleaned.slice(0, -4) : cleaned;
}

export function getApiKey(): string | undefined {
  const envKey = process.env.SUBDNS_API_KEY?.trim();
  if (envKey) return envKey;
  return config.get("apiKey");
}

export function setApiKey(key: string): void {
  config.set("apiKey", key.trim());
}

export function clearApiKey(): void {
  config.delete("apiKey");
}

export function getBaseUrl(): string {
  const envUrl = process.env.SUBDNS_API_URL?.trim();
  if (envUrl) return normalizeBaseUrl(envUrl);
  return normalizeBaseUrl(config.get("baseUrl") || DEFAULT_BASE_URL);
}

export function setBaseUrl(url: string): void {
  config.set("baseUrl", normalizeBaseUrl(url));
}

export function getDefaultDomain(): string | undefined {
  return config.get("defaultDomain");
}

export function setDefaultDomain(domain: string): void {
  config.set("defaultDomain", domain.trim());
}

export function getConfigPath(): string {
  return config.path;
}

export function getAllConfig(): SubdnsCliSchema {
  return {
    apiKey: getApiKey(),
    baseUrl: getBaseUrl(),
    defaultDomain: getDefaultDomain(),
  };
}
