import { createErrorFromResponse, SubdnsError } from "./errors.js";
import type {
  AcmeAdvanceResult,
  AcmeCertificate,
  ActivityResponse,
  Agreement,
  AgreementType,
  ApiKey,
  CertificateVerificationResponse,
  CreateApiKeyParams,
  CreateCustomDomainParams,
  CreateDnsRecordParams,
  CreateSubdomainParams,
  CreateUptimeMonitorParams,
  CreateWebhookParams,
  CustomDomain,
  DdnsUpdateParams,
  DdnsUpdateResult,
  DnsPropagationResult,
  DnsRecord,
  DomainsResponse,
  KycInfo,
  NotificationPreferences,
  RequestAcmeCertificateParams,
  Subdomain,
  SubdnsOptions,
  SubmitKycParams,
  UpdateApiKeyParams,
  UpdateDnsRecordParams,
  UpdateProfileParams,
  UpdateSubdomainParams,
  UpdateUptimeMonitorParams,
  UpdateWebhookParams,
  UptimeMonitor,
  UserPlan,
  UserProfile,
  Webhook,
  WebhookDelivery,
  WebhookTestResult,
} from "./types.js";

const DEFAULT_BASE_URL = "https://subdns.m2hio.in";
const RETRY_STATUS_CODES = new Set([429, 502, 503, 504]);

function normalizeBaseUrl(raw?: string): string {
  const trimmed = (raw || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  return trimmed.endsWith("/api") ? trimmed.slice(0, -4) : trimmed;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

/**
 * Verifies the `X-SubDNS-Signature-256` HMAC-SHA256 webhook signature header
 * in a runtime-agnostic way (Node 20+, Edge, Cloudflare Workers, Bun, Deno).
 */
export async function verifyWebhookSignature(
  rawBody: string | Uint8Array,
  signatureHeader: string,
  secret: string,
): Promise<boolean> {
  if (!signatureHeader || !secret || !globalThis.crypto?.subtle) {
    return false;
  }

  const normalizedSig = signatureHeader
    .trim()
    .replace(/^sha256=/i, "")
    .toLowerCase();

  const encoder = new TextEncoder();
  const payloadBytes =
    typeof rawBody === "string" ? encoder.encode(rawBody) : rawBody;

  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const macBuffer = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    payloadBytes as BufferSource,
  );
  const expectedHex = Array.from(new Uint8Array(macBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return constantTimeEqual(expectedHex, normalizedSig);
}

export class SubdnsClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof globalThis.fetch;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;

  /** Resource namespace for managing subdomains. */
  readonly subdomains: {
    list: () => Promise<Subdomain[]>;
    get: (id: string) => Promise<Subdomain>;
    create: (params: CreateSubdomainParams) => Promise<Subdomain>;
    update: (id: string, params: UpdateSubdomainParams) => Promise<Subdomain>;
    delete: (id: string) => Promise<void>;
    bulkDelete: (ids: string[]) => Promise<{ success: boolean; deleted: number }>;
    ownershipCertificate: (id: string) => Promise<ArrayBuffer>;
  };

  /** Resource namespace for managing DNS records. */
  readonly dns: {
    list: (subdomainId: string) => Promise<DnsRecord[]>;
    create: (params: CreateDnsRecordParams) => Promise<DnsRecord>;
    update: (id: string, params: UpdateDnsRecordParams) => Promise<DnsRecord>;
    delete: (id: string) => Promise<void>;
    bulkDelete: (ids: string[]) => Promise<{ success: boolean; deleted: number }>;
    checkPropagation: (id: string, domain: string) => Promise<DnsPropagationResult>;
  };

  /** Resource namespace for available root domains. */
  readonly domains: {
    list: () => Promise<DomainsResponse>;
  };

  /** Resource namespace for API keys. */
  readonly apiKeys: {
    list: () => Promise<ApiKey[]>;
    create: (params: CreateApiKeyParams) => Promise<ApiKey>;
    update: (id: string, params: UpdateApiKeyParams) => Promise<{ success: boolean }>;
    delete: (id: string) => Promise<void>;
  };

  /** Resource namespace for webhooks and delivery logs. */
  readonly webhooks: {
    list: () => Promise<{ webhooks: Webhook[]; total: number; limit: number }>;
    get: (id: string) => Promise<Webhook>;
    create: (params: CreateWebhookParams) => Promise<Webhook>;
    update: (id: string, params: UpdateWebhookParams) => Promise<Webhook>;
    delete: (id: string) => Promise<void>;
    test: (id: string) => Promise<WebhookTestResult>;
    deliveries: (webhookId?: string) => Promise<WebhookDelivery[]>;
  };

  /** Resource namespace for uptime monitors. */
  readonly uptime: {
    list: () => Promise<UptimeMonitor[]>;
    create: (params: CreateUptimeMonitorParams) => Promise<UptimeMonitor>;
    update: (id: string, params: UpdateUptimeMonitorParams) => Promise<{ success: boolean }>;
    runCheck: (id: string) => Promise<unknown>;
    delete: (id: string) => Promise<void>;
  };

  /** Resource namespace for custom BYOD domains. */
  readonly customDomains: {
    list: () => Promise<CustomDomain[]>;
    add: (params: CreateCustomDomainParams) => Promise<CustomDomain>;
    verify: (id: string) => Promise<{ success: boolean }>;
    delete: (id: string) => Promise<void>;
  };

  /** Resource namespace for automated ACME DNS-01 TLS certificates. */
  readonly certificates: {
    list: () => Promise<{
      certificates: AcmeCertificate[];
      total: number;
      limit: number;
      allowed: boolean;
      environment: "staging" | "production";
    }>;
    get: (id: string) => Promise<AcmeCertificate>;
    issue: (params: RequestAcmeCertificateParams) => Promise<AcmeCertificate>;
    advance: (id: string) => Promise<AcmeAdvanceResult>;
    retry: (id: string) => Promise<AcmeAdvanceResult>;
    renew: (id: string) => Promise<AcmeAdvanceResult>;
    download: (
      id: string,
      format?: "fullchain" | "cert" | "chain" | "private_key",
    ) => Promise<string>;
    revoke: (id: string) => Promise<void>;
  };

  /** Dynamic DNS updater helper. */
  readonly ddns: {
    update: (params: DdnsUpdateParams) => Promise<DdnsUpdateResult>;
  };

  /** DNS analytics helper. */
  readonly analytics: {
    dns: (days?: number) => Promise<Record<string, unknown>>;
  };

  /** Account profile, plan, notifications, KYC, and legal agreements. */
  readonly user: {
    getPlan: () => Promise<UserPlan>;
    updateProfile: (params: UpdateProfileParams) => Promise<UserProfile>;
    getNotificationPreferences: () => Promise<NotificationPreferences>;
    updateNotificationPreferences: (
      prefs: Partial<NotificationPreferences>,
    ) => Promise<NotificationPreferences>;
    getKyc: () => Promise<KycInfo | null>;
    submitKyc: (params: SubmitKycParams) => Promise<KycInfo>;
    listAgreements: () => Promise<Agreement[]>;
    acceptAgreement: (type: AgreementType) => Promise<Agreement>;
    deleteAccount: () => Promise<void>;
  };

  /** Account audit logs. */
  readonly activity: {
    list: (page?: number, limit?: number) => Promise<ActivityResponse>;
  };

  constructor(options: SubdnsOptions) {
    if (!options?.apiKey || !options.apiKey.trim()) {
      throw new SubdnsError("An apiKey is required to initialize SubdnsClient", 400, "INVALID_CONFIG");
    }

    this.apiKey = options.apiKey.trim();
    this.baseUrl = normalizeBaseUrl(options.baseUrl);
    this.fetchFn = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.maxRetries = Math.max(0, options.maxRetries ?? 2);

    this.subdomains = {
      list: () => this.listSubdomains(),
      get: (id) => this.getSubdomain(id),
      create: (params) => this.createSubdomain(params),
      update: (id, params) => this.updateSubdomain(id, params),
      delete: (id) => this.deleteSubdomain(id),
      bulkDelete: (ids) => this.bulkDeleteSubdomains(ids),
      ownershipCertificate: (id) => this.downloadOwnershipCertificate(id),
    };

    this.dns = {
      list: (subdomainId) => this.listDnsRecords(subdomainId),
      create: (params) => this.createDnsRecord(params),
      update: (id, params) => this.updateDnsRecord(id, params),
      delete: (id) => this.deleteDnsRecord(id),
      bulkDelete: (ids) => this.bulkDeleteDnsRecords(ids),
      checkPropagation: (id, domain) => this.checkDnsPropagation(id, domain),
    };

    this.domains = {
      list: () => this.listDomains(),
    };

    this.apiKeys = {
      list: () => this.listApiKeys(),
      create: (params) => this.createApiKey(params),
      update: (id, params) => this.updateApiKey(id, params),
      delete: (id) => this.deleteApiKey(id),
    };

    this.webhooks = {
      list: () => this.listWebhooksWithMeta(),
      get: (id) => this.getWebhook(id),
      create: (params) => this.createWebhook(params),
      update: (id, params) => this.updateWebhook(id, params),
      delete: (id) => this.deleteWebhook(id),
      test: (id) => this.testWebhook(id),
      deliveries: (webhookId) => this.listWebhookDeliveries(webhookId),
    };

    this.uptime = {
      list: () => this.listUptimeMonitors(),
      create: (params) => this.createUptimeMonitor(params),
      update: (id, params) => this.updateUptimeMonitor(id, params),
      runCheck: (id) => this.runUptimeCheck(id),
      delete: (id) => this.deleteUptimeMonitor(id),
    };

    this.customDomains = {
      list: () => this.listCustomDomains(),
      add: (params) => this.addCustomDomain(params),
      verify: (id) => this.verifyCustomDomain(id),
      delete: (id) => this.deleteCustomDomain(id),
    };

    this.ddns = {
      update: (params) => this.updateDdns(params),
    };

    this.analytics = {
      dns: (days) => this.getDnsAnalytics(days),
    };

    this.certificates = {
      list: () => this.listAcmeCertificates(),
      get: (id) => this.getAcmeCertificate(id),
      issue: (params) => this.requestAcmeCertificate(params),
      advance: (id) => this.advanceAcmeCertificate(id),
      retry: (id) => this.retryAcmeCertificate(id),
      renew: (id) => this.renewAcmeCertificate(id),
      download: (id, format) => this.downloadAcmeCertificate(id, format),
      revoke: (id) => this.revokeAcmeCertificate(id),
    };

    this.user = {
      getPlan: () => this.getPlan(),
      updateProfile: (params) => this.updateProfile(params),
      getNotificationPreferences: () => this.getNotificationPreferences(),
      updateNotificationPreferences: (prefs) => this.updateNotificationPreferences(prefs),
      getKyc: () => this.getKyc(),
      submitKyc: (params) => this.submitKyc(params),
      listAgreements: () => this.listAgreements(),
      acceptAgreement: (type) => this.acceptAgreement(type),
      deleteAccount: () => this.deleteAccount(),
    };

    this.activity = {
      list: (page, limit) => this.listActivity(page, limit),
    };
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    responseType: "json" | "text" | "arrayBuffer" = "json",
  ): Promise<T> {
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    const url = `${this.baseUrl}${normalizedPath}`;

    let lastError: unknown;

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      try {
        const headers: Record<string, string> = {
          Authorization: `Bearer ${this.apiKey}`,
          Accept: responseType === "json" ? "application/json" : "*/*",
        };
        if (body !== undefined) {
          headers["Content-Type"] = "application/json";
        }

        const res = await this.fetchFn(url, {
          method,
          headers,
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal:
            typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
              ? AbortSignal.timeout(this.timeoutMs)
              : undefined,
        });

        if (!res.ok) {
          let errPayload: unknown;
          const contentType = res.headers.get("content-type") || "";
          if (contentType.includes("application/json")) {
            errPayload = await res.json().catch(() => ({}));
          } else {
            const text = await res.text().catch(() => "");
            errPayload = text ? { error: text } : {};
          }

          if (RETRY_STATUS_CODES.has(res.status) && attempt < this.maxRetries) {
            const retryAfter = Number(res.headers.get("retry-after") || "0");
            const delayMs =
              retryAfter > 0
                ? Math.min(retryAfter * 1000, 10_000)
                : Math.min(500 * Math.pow(2, attempt), 5_000);
            await sleep(delayMs);
            continue;
          }

          throw createErrorFromResponse(res.status, errPayload, res.headers);
        }

        if (res.status === 204) {
          return undefined as T;
        }
        if (responseType === "arrayBuffer") {
          return (await res.arrayBuffer()) as T;
        }
        if (responseType === "text") {
          return (await res.text()) as T;
        }
        return (await res.json()) as T;
      } catch (err) {
        lastError = err;
        if (err instanceof SubdnsError) {
          throw err;
        }
        if (attempt < this.maxRetries) {
          await sleep(Math.min(500 * Math.pow(2, attempt), 5_000));
          continue;
        }
      }
    }

    if (lastError instanceof SubdnsError) throw lastError;
    throw new SubdnsError(
      lastError instanceof Error ? lastError.message : "Network request failed",
      0,
      "NETWORK_ERROR",
      lastError,
    );
  }

  // ---- Subdomains ----

  async listSubdomains(): Promise<Subdomain[]> {
    const res = await this.request<{ subdomains?: Subdomain[] }>("GET", "/api/subdomains");
    return res.subdomains ?? [];
  }

  async getSubdomain(id: string): Promise<Subdomain> {
    const res = await this.request<{ subdomain?: Subdomain }>(
      "GET",
      `/api/subdomains/${encodeURIComponent(id)}`,
    );
    return (res.subdomain ?? (res as unknown as Subdomain));
  }

  async createSubdomain(params: CreateSubdomainParams): Promise<Subdomain> {
    const res = await this.request<{ subdomain?: Subdomain }>("POST", "/api/subdomains", params);
    return (res.subdomain ?? (res as unknown as Subdomain));
  }

  async updateSubdomain(id: string, params: UpdateSubdomainParams): Promise<Subdomain> {
    const res = await this.request<{ subdomain?: Subdomain }>(
      "PATCH",
      `/api/subdomains/${encodeURIComponent(id)}`,
      params,
    );
    return (res.subdomain ?? (res as unknown as Subdomain));
  }

  async deleteSubdomain(id: string): Promise<void> {
    await this.request<void>("DELETE", `/api/subdomains/${encodeURIComponent(id)}`);
  }

  async bulkDeleteSubdomains(ids: string[]): Promise<{ success: boolean; deleted: number }> {
    return this.request("POST", "/api/subdomains/bulk-delete", { ids });
  }

  async downloadOwnershipCertificate(id: string): Promise<ArrayBuffer> {
    return this.request<ArrayBuffer>(
      "GET",
      `/api/subdomains/${encodeURIComponent(id)}/ownership-certificate`,
      undefined,
      "arrayBuffer",
    );
  }

  async verifyCertificate(certId: string): Promise<CertificateVerificationResponse> {
    return this.request<CertificateVerificationResponse>(
      "GET",
      `/api/verify?cert=${encodeURIComponent(certId)}`,
    );
  }

  // ---- DNS Records ----

  async listDnsRecords(subdomainId: string): Promise<DnsRecord[]> {
    const sub = await this.getSubdomain(subdomainId);
    return sub.dnsRecords ?? [];
  }

  async createDnsRecord(params: CreateDnsRecordParams): Promise<DnsRecord> {
    const content = params.content ?? params.value;
    if (!content && !params.data) {
      throw new SubdnsError("Either content, value, or data is required", 400, "VALIDATION_ERROR");
    }
    const payload: Record<string, unknown> = {
      subdomainId: params.subdomainId,
      type: params.type,
      name: params.name,
      ...(content !== undefined ? { content } : {}),
      ...(params.data !== undefined ? { data: params.data } : {}),
      ...(params.comment !== undefined ? { comment: params.comment } : {}),
      ttl: params.ttl,
      priority: params.priority,
      proxied: params.proxied,
      ...(params.dryRun !== undefined ? { dryRun: params.dryRun } : {}),
      ...(params.adopt !== undefined ? { adopt: params.adopt } : {}),
      ...(params.leaseHours !== undefined ? { leaseHours: params.leaseHours } : {}),
      ...(params.leaseDays !== undefined ? { leaseDays: params.leaseDays } : {}),
      ...(params.staleWarnDays !== undefined ? { staleWarnDays: params.staleWarnDays } : {}),
      ...(params.autoDeleteStale !== undefined ? { autoDeleteStale: params.autoDeleteStale } : {}),
    };
    const res = await this.request<{ record?: DnsRecord }>("POST", "/api/dns", payload);
    return (res.record ?? (res as unknown as DnsRecord));
  }

  async updateDnsRecord(id: string, params: UpdateDnsRecordParams): Promise<DnsRecord> {
    const content = params.content ?? params.value;
    const payload: Record<string, unknown> = {
      ...(params.name !== undefined ? { name: params.name } : {}),
      ...(content !== undefined ? { content } : {}),
      ...(params.data !== undefined ? { data: params.data } : {}),
      ...(params.comment !== undefined ? { comment: params.comment } : {}),
      ...(params.ttl !== undefined ? { ttl: params.ttl } : {}),
      ...(params.priority !== undefined ? { priority: params.priority } : {}),
      ...(params.proxied !== undefined ? { proxied: params.proxied } : {}),
      ...(params.dryRun !== undefined ? { dryRun: params.dryRun } : {}),
      ...(params.leaseHours !== undefined ? { leaseHours: params.leaseHours } : {}),
      ...(params.leaseDays !== undefined ? { leaseDays: params.leaseDays } : {}),
      ...(params.staleWarnDays !== undefined ? { staleWarnDays: params.staleWarnDays } : {}),
      ...(params.autoDeleteStale !== undefined ? { autoDeleteStale: params.autoDeleteStale } : {}),
      ...(params.clearLease !== undefined ? { clearLease: params.clearLease } : {}),
    };
    const res = await this.request<{ record?: DnsRecord }>(
      "PATCH",
      `/api/dns/${encodeURIComponent(id)}`,
      payload,
    );
    return (res.record ?? (res as unknown as DnsRecord));
  }

  async deleteDnsRecord(id: string): Promise<void> {
    await this.request<void>("DELETE", `/api/dns/${encodeURIComponent(id)}`);
  }

  async bulkDeleteDnsRecords(ids: string[]): Promise<{ success: boolean; deleted: number }> {
    return this.request("POST", "/api/dns/bulk-delete", { ids });
  }

  async checkDnsPropagation(id: string, domain: string): Promise<DnsPropagationResult> {
    return this.request<DnsPropagationResult>(
      "GET",
      `/api/dns/${encodeURIComponent(id)}/propagation?domain=${encodeURIComponent(domain)}`,
    );
  }

  // ---- Root Domains ----

  async listDomains(): Promise<DomainsResponse> {
    return this.request<DomainsResponse>("GET", "/api/domains");
  }

  // ---- API Keys ----

  async listApiKeys(): Promise<ApiKey[]> {
    const res = await this.request<{ keys?: ApiKey[] }>("GET", "/api/api-keys");
    return res.keys ?? [];
  }

  async createApiKey(params: CreateApiKeyParams): Promise<ApiKey> {
    const res = await this.request<{ apiKey?: ApiKey; key?: ApiKey | string }>(
      "POST",
      "/api/api-keys",
      params,
    );
    if (res.apiKey) return res.apiKey;
    if (res.key && typeof res.key === "object") return res.key;
    return res as unknown as ApiKey;
  }

  async updateApiKey(id: string, params: UpdateApiKeyParams): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(
      "PUT",
      `/api/api-keys/${encodeURIComponent(id)}`,
      params,
    );
  }

  async deleteApiKey(id: string): Promise<void> {
    await this.request<void>("DELETE", `/api/api-keys/${encodeURIComponent(id)}`);
  }

  // ---- Webhooks ----

  async listWebhooks(): Promise<Webhook[]> {
    const res = await this.listWebhooksWithMeta();
    return res.webhooks;
  }

  async listWebhooksWithMeta(): Promise<{ webhooks: Webhook[]; total: number; limit: number }> {
    const res = await this.request<
      Webhook[] | { webhooks?: Webhook[]; total?: number; limit?: number }
    >("GET", "/api/webhooks");
    if (Array.isArray(res)) {
      return { webhooks: res, total: res.length, limit: res.length };
    }
    const list = res.webhooks ?? [];
    return {
      webhooks: list,
      total: res.total ?? list.length,
      limit: res.limit ?? 0,
    };
  }

  async getWebhook(id: string): Promise<Webhook> {
    return this.request<Webhook>("GET", `/api/webhooks/${encodeURIComponent(id)}`);
  }

  async createWebhook(params: CreateWebhookParams): Promise<Webhook> {
    return this.request<Webhook>("POST", "/api/webhooks", params);
  }

  async updateWebhook(id: string, params: UpdateWebhookParams): Promise<Webhook> {
    return this.request<Webhook>(
      "PATCH",
      `/api/webhooks/${encodeURIComponent(id)}`,
      params,
    );
  }

  async deleteWebhook(id: string): Promise<void> {
    await this.request<void>("DELETE", `/api/webhooks/${encodeURIComponent(id)}`);
  }

  async testWebhook(id: string): Promise<WebhookTestResult> {
    return this.request<WebhookTestResult>(
      "POST",
      `/api/webhooks/${encodeURIComponent(id)}/test`,
    );
  }

  async listWebhookDeliveries(webhookId?: string): Promise<WebhookDelivery[]> {
    if (webhookId) {
      return this.request<WebhookDelivery[]>(
        "GET",
        `/api/webhooks/${encodeURIComponent(webhookId)}/deliveries`,
      );
    }
    return this.request<WebhookDelivery[]>("GET", "/api/webhooks/deliveries");
  }

  // ---- Uptime Monitors ----

  async listUptimeMonitors(): Promise<UptimeMonitor[]> {
    const res = await this.request<{ data?: UptimeMonitor[] }>("GET", "/api/uptime");
    return res.data ?? [];
  }

  async createUptimeMonitor(params: CreateUptimeMonitorParams): Promise<UptimeMonitor> {
    const res = await this.request<{ data?: UptimeMonitor }>("POST", "/api/uptime", params);
    return (res.data ?? (res as unknown as UptimeMonitor));
  }

  async updateUptimeMonitor(
    id: string,
    params: UpdateUptimeMonitorParams,
  ): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(
      "PATCH",
      `/api/uptime/${encodeURIComponent(id)}`,
      params,
    );
  }

  async runUptimeCheck(id: string): Promise<unknown> {
    return this.request("POST", `/api/uptime/${encodeURIComponent(id)}`);
  }

  async deleteUptimeMonitor(id: string): Promise<void> {
    await this.request<void>("DELETE", `/api/uptime/${encodeURIComponent(id)}`);
  }

  // ---- Custom Domains ----

  async listCustomDomains(): Promise<CustomDomain[]> {
    const res = await this.request<{ data?: CustomDomain[] }>("GET", "/api/custom-domains");
    return res.data ?? [];
  }

  async addCustomDomain(params: CreateCustomDomainParams): Promise<CustomDomain> {
    const res = await this.request<{ data?: CustomDomain }>(
      "POST",
      "/api/custom-domains",
      params,
    );
    return (res.data ?? (res as unknown as CustomDomain));
  }

  async verifyCustomDomain(id: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(
      "POST",
      `/api/custom-domains/${encodeURIComponent(id)}/verify`,
    );
  }

  async deleteCustomDomain(id: string): Promise<void> {
    await this.request<void>("DELETE", `/api/custom-domains/${encodeURIComponent(id)}`);
  }

  // ---- ACME DNS-01 Certificates ----

  async listAcmeCertificates(): Promise<{
    certificates: AcmeCertificate[];
    total: number;
    limit: number;
    allowed: boolean;
    environment: "staging" | "production";
  }> {
    const res = await this.request<{
      certificates?: AcmeCertificate[];
      total?: number;
      limit?: number;
      allowed?: boolean;
      environment?: "staging" | "production";
    }>("GET", "/api/certificates/acme");
    const certificates = res.certificates ?? [];
    return {
      certificates,
      total: res.total ?? certificates.length,
      limit: res.limit ?? 0,
      allowed: Boolean(res.allowed),
      environment: res.environment === "production" ? "production" : "staging",
    };
  }

  async getAcmeCertificate(id: string): Promise<AcmeCertificate> {
    const res = await this.request<{ certificate: AcmeCertificate }>(
      "GET",
      `/api/certificates/acme/${encodeURIComponent(id)}`,
    );
    return res.certificate;
  }

  async requestAcmeCertificate(params: RequestAcmeCertificateParams): Promise<AcmeCertificate> {
    const res = await this.request<{ certificate: AcmeCertificate }>(
      "POST",
      "/api/certificates/acme",
      params,
    );
    return res.certificate;
  }

  async advanceAcmeCertificate(id: string): Promise<AcmeAdvanceResult> {
    return this.request<AcmeAdvanceResult>(
      "POST",
      `/api/certificates/acme/${encodeURIComponent(id)}`,
      { action: "advance" },
    );
  }

  async retryAcmeCertificate(id: string): Promise<AcmeAdvanceResult> {
    return this.request<AcmeAdvanceResult>(
      "POST",
      `/api/certificates/acme/${encodeURIComponent(id)}`,
      { action: "retry" },
    );
  }

  async renewAcmeCertificate(id: string): Promise<AcmeAdvanceResult> {
    return this.request<AcmeAdvanceResult>(
      "POST",
      `/api/certificates/acme/${encodeURIComponent(id)}`,
      { action: "renew" },
    );
  }

  async downloadAcmeCertificate(
    id: string,
    format: "fullchain" | "cert" | "chain" | "private_key" = "fullchain",
  ): Promise<string> {
    return this.request<string>(
      "GET",
      `/api/certificates/acme/${encodeURIComponent(id)}/download?format=${encodeURIComponent(format)}`,
      undefined,
      "text",
    );
  }

  async revokeAcmeCertificate(id: string): Promise<void> {
    await this.request<void>("DELETE", `/api/certificates/acme/${encodeURIComponent(id)}`);
  }

  // ---- DDNS & Analytics ----

  async updateDdns(params: DdnsUpdateParams): Promise<DdnsUpdateResult> {
    const qs = new URLSearchParams({ hostname: params.hostname });
    if (params.ip) qs.set("myip", params.ip);
    const raw = await this.request<string>(
      "GET",
      `/api/ddns/update?${qs.toString()}`,
      undefined,
      "text",
    );
    const trimmed = raw.trim();
    const parts = trimmed.split(/\s+/);
    return {
      code: parts[0] || trimmed,
      ip: parts[1] || null,
      raw: trimmed,
    };
  }

  async getDnsAnalytics(days = 7): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(
      "GET",
      `/api/analytics/dns?days=${encodeURIComponent(String(days))}`,
    );
  }

  // ---- User, KYC & Activity ----

  async getPlan(): Promise<UserPlan> {
    return this.request<UserPlan>("GET", "/api/user/plan");
  }

  async updateProfile(params: UpdateProfileParams): Promise<UserProfile> {
    return this.request<UserProfile>("PATCH", "/api/user/profile", params);
  }

  async getNotificationPreferences(): Promise<NotificationPreferences> {
    return this.request<NotificationPreferences>("GET", "/api/user/notification-preferences");
  }

  async updateNotificationPreferences(
    prefs: Partial<NotificationPreferences>,
  ): Promise<NotificationPreferences> {
    return this.request<NotificationPreferences>(
      "PUT",
      "/api/user/notification-preferences",
      prefs,
    );
  }

  async getKyc(): Promise<KycInfo | null> {
    const res = await this.request<{ verification?: KycInfo | null }>("GET", "/api/user/kyc");
    return res.verification ?? null;
  }

  async submitKyc(params: SubmitKycParams): Promise<KycInfo> {
    const res = await this.request<{ verification?: KycInfo }>("POST", "/api/user/kyc", params);
    return (res.verification ?? (res as unknown as KycInfo));
  }

  async listAgreements(): Promise<Agreement[]> {
    const res = await this.request<{ agreements?: Agreement[] }>("GET", "/api/user/agreements");
    return res.agreements ?? [];
  }

  async acceptAgreement(agreementType: AgreementType): Promise<Agreement> {
    const res = await this.request<{ agreement?: Agreement }>("POST", "/api/user/agreements", {
      agreementType,
    });
    return (res.agreement ?? (res as unknown as Agreement));
  }

  async deleteAccount(): Promise<void> {
    await this.request<void>("DELETE", "/api/user/account");
  }

  async listActivity(page = 1, limit = 25): Promise<ActivityResponse> {
    const qs = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    return this.request<ActivityResponse>("GET", `/api/activity?${qs.toString()}`);
  }
}

/** Convenient alias for `SubdnsClient`. */
export class SubDNS extends SubdnsClient {}
