import { createErrorFromResponse, SubdnsError } from "./errors.js";
const DEFAULT_BASE_URL = "https://subdns.m2hio.in";
const RETRY_STATUS_CODES = new Set([429, 502, 503, 504]);
function normalizeBaseUrl(raw) {
    const trimmed = (raw || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
    return trimmed.endsWith("/api") ? trimmed.slice(0, -4) : trimmed;
}
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
function constantTimeEqual(a, b) {
    if (a.length !== b.length)
        return false;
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
export async function verifyWebhookSignature(rawBody, signatureHeader, secret) {
    if (!signatureHeader || !secret || !globalThis.crypto?.subtle) {
        return false;
    }
    const normalizedSig = signatureHeader
        .trim()
        .replace(/^sha256=/i, "")
        .toLowerCase();
    const encoder = new TextEncoder();
    const payloadBytes = typeof rawBody === "string" ? encoder.encode(rawBody) : rawBody;
    const key = await globalThis.crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const macBuffer = await globalThis.crypto.subtle.sign("HMAC", key, payloadBytes);
    const expectedHex = Array.from(new Uint8Array(macBuffer))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    return constantTimeEqual(expectedHex, normalizedSig);
}
export class SubdnsClient {
    constructor(options) {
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
    async request(method, path, body, responseType = "json") {
        const normalizedPath = path.startsWith("/") ? path : `/${path}`;
        const url = `${this.baseUrl}${normalizedPath}`;
        let lastError;
        for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
            try {
                const headers = {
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
                    signal: typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
                        ? AbortSignal.timeout(this.timeoutMs)
                        : undefined,
                });
                if (!res.ok) {
                    let errPayload;
                    const contentType = res.headers.get("content-type") || "";
                    if (contentType.includes("application/json")) {
                        errPayload = await res.json().catch(() => ({}));
                    }
                    else {
                        const text = await res.text().catch(() => "");
                        errPayload = text ? { error: text } : {};
                    }
                    if (RETRY_STATUS_CODES.has(res.status) && attempt < this.maxRetries) {
                        const retryAfter = Number(res.headers.get("retry-after") || "0");
                        const delayMs = retryAfter > 0
                            ? Math.min(retryAfter * 1000, 10_000)
                            : Math.min(500 * Math.pow(2, attempt), 5_000);
                        await sleep(delayMs);
                        continue;
                    }
                    throw createErrorFromResponse(res.status, errPayload, res.headers);
                }
                if (res.status === 204) {
                    return undefined;
                }
                if (responseType === "arrayBuffer") {
                    return (await res.arrayBuffer());
                }
                if (responseType === "text") {
                    return (await res.text());
                }
                return (await res.json());
            }
            catch (err) {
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
        if (lastError instanceof SubdnsError)
            throw lastError;
        throw new SubdnsError(lastError instanceof Error ? lastError.message : "Network request failed", 0, "NETWORK_ERROR", lastError);
    }
    // ---- Subdomains ----
    async listSubdomains() {
        const res = await this.request("GET", "/api/subdomains");
        return res.subdomains ?? [];
    }
    async getSubdomain(id) {
        const res = await this.request("GET", `/api/subdomains/${encodeURIComponent(id)}`);
        return (res.subdomain ?? res);
    }
    async createSubdomain(params) {
        const res = await this.request("POST", "/api/subdomains", params);
        return (res.subdomain ?? res);
    }
    async updateSubdomain(id, params) {
        const res = await this.request("PATCH", `/api/subdomains/${encodeURIComponent(id)}`, params);
        return (res.subdomain ?? res);
    }
    async deleteSubdomain(id) {
        await this.request("DELETE", `/api/subdomains/${encodeURIComponent(id)}`);
    }
    async bulkDeleteSubdomains(ids) {
        return this.request("POST", "/api/subdomains/bulk-delete", { ids });
    }
    async downloadOwnershipCertificate(id) {
        return this.request("GET", `/api/subdomains/${encodeURIComponent(id)}/ownership-certificate`, undefined, "arrayBuffer");
    }
    async verifyCertificate(certId) {
        return this.request("GET", `/api/verify?cert=${encodeURIComponent(certId)}`);
    }
    // ---- DNS Records ----
    async listDnsRecords(subdomainId) {
        const sub = await this.getSubdomain(subdomainId);
        return sub.dnsRecords ?? [];
    }
    async createDnsRecord(params) {
        const content = params.content ?? params.value;
        if (!content && !params.data) {
            throw new SubdnsError("Either content, value, or data is required", 400, "VALIDATION_ERROR");
        }
        const payload = {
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
        const res = await this.request("POST", "/api/dns", payload);
        return (res.record ?? res);
    }
    async updateDnsRecord(id, params) {
        const content = params.content ?? params.value;
        const payload = {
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
        const res = await this.request("PATCH", `/api/dns/${encodeURIComponent(id)}`, payload);
        return (res.record ?? res);
    }
    async deleteDnsRecord(id) {
        await this.request("DELETE", `/api/dns/${encodeURIComponent(id)}`);
    }
    async bulkDeleteDnsRecords(ids) {
        return this.request("POST", "/api/dns/bulk-delete", { ids });
    }
    async checkDnsPropagation(id, domain) {
        return this.request("GET", `/api/dns/${encodeURIComponent(id)}/propagation?domain=${encodeURIComponent(domain)}`);
    }
    // ---- Root Domains ----
    async listDomains() {
        return this.request("GET", "/api/domains");
    }
    // ---- API Keys ----
    async listApiKeys() {
        const res = await this.request("GET", "/api/api-keys");
        return res.keys ?? [];
    }
    async createApiKey(params) {
        const res = await this.request("POST", "/api/api-keys", params);
        if (res.apiKey)
            return res.apiKey;
        if (res.key && typeof res.key === "object")
            return res.key;
        return res;
    }
    async updateApiKey(id, params) {
        return this.request("PUT", `/api/api-keys/${encodeURIComponent(id)}`, params);
    }
    async deleteApiKey(id) {
        await this.request("DELETE", `/api/api-keys/${encodeURIComponent(id)}`);
    }
    // ---- Webhooks ----
    async listWebhooks() {
        const res = await this.listWebhooksWithMeta();
        return res.webhooks;
    }
    async listWebhooksWithMeta() {
        const res = await this.request("GET", "/api/webhooks");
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
    async getWebhook(id) {
        return this.request("GET", `/api/webhooks/${encodeURIComponent(id)}`);
    }
    async createWebhook(params) {
        return this.request("POST", "/api/webhooks", params);
    }
    async updateWebhook(id, params) {
        return this.request("PATCH", `/api/webhooks/${encodeURIComponent(id)}`, params);
    }
    async deleteWebhook(id) {
        await this.request("DELETE", `/api/webhooks/${encodeURIComponent(id)}`);
    }
    async testWebhook(id) {
        return this.request("POST", `/api/webhooks/${encodeURIComponent(id)}/test`);
    }
    async listWebhookDeliveries(webhookId) {
        if (webhookId) {
            return this.request("GET", `/api/webhooks/${encodeURIComponent(webhookId)}/deliveries`);
        }
        return this.request("GET", "/api/webhooks/deliveries");
    }
    // ---- Uptime Monitors ----
    async listUptimeMonitors() {
        const res = await this.request("GET", "/api/uptime");
        return res.data ?? [];
    }
    async createUptimeMonitor(params) {
        const res = await this.request("POST", "/api/uptime", params);
        return (res.data ?? res);
    }
    async updateUptimeMonitor(id, params) {
        return this.request("PATCH", `/api/uptime/${encodeURIComponent(id)}`, params);
    }
    async runUptimeCheck(id) {
        return this.request("POST", `/api/uptime/${encodeURIComponent(id)}`);
    }
    async deleteUptimeMonitor(id) {
        await this.request("DELETE", `/api/uptime/${encodeURIComponent(id)}`);
    }
    // ---- Custom Domains ----
    async listCustomDomains() {
        const res = await this.request("GET", "/api/custom-domains");
        return res.data ?? [];
    }
    async addCustomDomain(params) {
        const res = await this.request("POST", "/api/custom-domains", params);
        return (res.data ?? res);
    }
    async verifyCustomDomain(id) {
        return this.request("POST", `/api/custom-domains/${encodeURIComponent(id)}/verify`);
    }
    async deleteCustomDomain(id) {
        await this.request("DELETE", `/api/custom-domains/${encodeURIComponent(id)}`);
    }
    // ---- ACME DNS-01 Certificates ----
    async listAcmeCertificates() {
        const res = await this.request("GET", "/api/certificates/acme");
        const certificates = res.certificates ?? [];
        return {
            certificates,
            total: res.total ?? certificates.length,
            limit: res.limit ?? 0,
            allowed: Boolean(res.allowed),
            environment: res.environment === "production" ? "production" : "staging",
        };
    }
    async getAcmeCertificate(id) {
        const res = await this.request("GET", `/api/certificates/acme/${encodeURIComponent(id)}`);
        return res.certificate;
    }
    async requestAcmeCertificate(params) {
        const res = await this.request("POST", "/api/certificates/acme", params);
        return res.certificate;
    }
    async advanceAcmeCertificate(id) {
        return this.request("POST", `/api/certificates/acme/${encodeURIComponent(id)}`, { action: "advance" });
    }
    async retryAcmeCertificate(id) {
        return this.request("POST", `/api/certificates/acme/${encodeURIComponent(id)}`, { action: "retry" });
    }
    async renewAcmeCertificate(id) {
        return this.request("POST", `/api/certificates/acme/${encodeURIComponent(id)}`, { action: "renew" });
    }
    async downloadAcmeCertificate(id, format = "fullchain") {
        return this.request("GET", `/api/certificates/acme/${encodeURIComponent(id)}/download?format=${encodeURIComponent(format)}`, undefined, "text");
    }
    async revokeAcmeCertificate(id) {
        await this.request("DELETE", `/api/certificates/acme/${encodeURIComponent(id)}`);
    }
    // ---- DDNS & Analytics ----
    async updateDdns(params) {
        const qs = new URLSearchParams({ hostname: params.hostname });
        if (params.ip)
            qs.set("myip", params.ip);
        const raw = await this.request("GET", `/api/ddns/update?${qs.toString()}`, undefined, "text");
        const trimmed = raw.trim();
        const parts = trimmed.split(/\s+/);
        return {
            code: parts[0] || trimmed,
            ip: parts[1] || null,
            raw: trimmed,
        };
    }
    async getDnsAnalytics(days = 7) {
        return this.request("GET", `/api/analytics/dns?days=${encodeURIComponent(String(days))}`);
    }
    // ---- User, KYC & Activity ----
    async getPlan() {
        return this.request("GET", "/api/user/plan");
    }
    async updateProfile(params) {
        return this.request("PATCH", "/api/user/profile", params);
    }
    async getNotificationPreferences() {
        return this.request("GET", "/api/user/notification-preferences");
    }
    async updateNotificationPreferences(prefs) {
        return this.request("PUT", "/api/user/notification-preferences", prefs);
    }
    async getKyc() {
        const res = await this.request("GET", "/api/user/kyc");
        return res.verification ?? null;
    }
    async submitKyc(params) {
        const res = await this.request("POST", "/api/user/kyc", params);
        return (res.verification ?? res);
    }
    async listAgreements() {
        const res = await this.request("GET", "/api/user/agreements");
        return res.agreements ?? [];
    }
    async acceptAgreement(agreementType) {
        const res = await this.request("POST", "/api/user/agreements", {
            agreementType,
        });
        return (res.agreement ?? res);
    }
    async deleteAccount() {
        await this.request("DELETE", "/api/user/account");
    }
    async listActivity(page = 1, limit = 25) {
        const qs = new URLSearchParams({
            page: String(page),
            limit: String(limit),
        });
        return this.request("GET", `/api/activity?${qs.toString()}`);
    }
}
/** Convenient alias for `SubdnsClient`. */
export class SubDNS extends SubdnsClient {
}
//# sourceMappingURL=client.js.map