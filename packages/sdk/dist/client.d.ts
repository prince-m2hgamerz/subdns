import type { AcmeAdvanceResult, AcmeCertificate, ActivityResponse, Agreement, AgreementType, ApiKey, CertificateVerificationResponse, CreateApiKeyParams, CreateCustomDomainParams, CreateDnsRecordParams, CreateSubdomainParams, CreateUptimeMonitorParams, CreateWebhookParams, CustomDomain, DdnsUpdateParams, DdnsUpdateResult, DnsPropagationResult, DnsRecord, DomainsResponse, KycInfo, NotificationPreferences, RequestAcmeCertificateParams, Subdomain, SubdnsOptions, SubmitKycParams, UpdateApiKeyParams, UpdateDnsRecordParams, UpdateProfileParams, UpdateSubdomainParams, UpdateUptimeMonitorParams, UpdateWebhookParams, UptimeMonitor, UserPlan, UserProfile, Webhook, WebhookDelivery, WebhookTestResult } from "./types.js";
/**
 * Verifies the `X-SubDNS-Signature-256` HMAC-SHA256 webhook signature header
 * in a runtime-agnostic way (Node 20+, Edge, Cloudflare Workers, Bun, Deno).
 */
export declare function verifyWebhookSignature(rawBody: string | Uint8Array, signatureHeader: string, secret: string): Promise<boolean>;
export declare class SubdnsClient {
    private readonly apiKey;
    private readonly baseUrl;
    private readonly fetchFn;
    private readonly timeoutMs;
    private readonly maxRetries;
    /** Resource namespace for managing subdomains. */
    readonly subdomains: {
        list: () => Promise<Subdomain[]>;
        get: (id: string) => Promise<Subdomain>;
        create: (params: CreateSubdomainParams) => Promise<Subdomain>;
        update: (id: string, params: UpdateSubdomainParams) => Promise<Subdomain>;
        delete: (id: string) => Promise<void>;
        bulkDelete: (ids: string[]) => Promise<{
            success: boolean;
            deleted: number;
        }>;
        ownershipCertificate: (id: string) => Promise<ArrayBuffer>;
    };
    /** Resource namespace for managing DNS records. */
    readonly dns: {
        list: (subdomainId: string) => Promise<DnsRecord[]>;
        create: (params: CreateDnsRecordParams) => Promise<DnsRecord>;
        update: (id: string, params: UpdateDnsRecordParams) => Promise<DnsRecord>;
        delete: (id: string) => Promise<void>;
        bulkDelete: (ids: string[]) => Promise<{
            success: boolean;
            deleted: number;
        }>;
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
        update: (id: string, params: UpdateApiKeyParams) => Promise<{
            success: boolean;
        }>;
        delete: (id: string) => Promise<void>;
    };
    /** Resource namespace for webhooks and delivery logs. */
    readonly webhooks: {
        list: () => Promise<{
            webhooks: Webhook[];
            total: number;
            limit: number;
        }>;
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
        update: (id: string, params: UpdateUptimeMonitorParams) => Promise<{
            success: boolean;
        }>;
        runCheck: (id: string) => Promise<unknown>;
        delete: (id: string) => Promise<void>;
    };
    /** Resource namespace for custom BYOD domains. */
    readonly customDomains: {
        list: () => Promise<CustomDomain[]>;
        add: (params: CreateCustomDomainParams) => Promise<CustomDomain>;
        verify: (id: string) => Promise<{
            success: boolean;
        }>;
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
        download: (id: string, format?: "fullchain" | "cert" | "chain" | "private_key") => Promise<string>;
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
        updateNotificationPreferences: (prefs: Partial<NotificationPreferences>) => Promise<NotificationPreferences>;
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
    constructor(options: SubdnsOptions);
    private request;
    listSubdomains(): Promise<Subdomain[]>;
    getSubdomain(id: string): Promise<Subdomain>;
    createSubdomain(params: CreateSubdomainParams): Promise<Subdomain>;
    updateSubdomain(id: string, params: UpdateSubdomainParams): Promise<Subdomain>;
    deleteSubdomain(id: string): Promise<void>;
    bulkDeleteSubdomains(ids: string[]): Promise<{
        success: boolean;
        deleted: number;
    }>;
    downloadOwnershipCertificate(id: string): Promise<ArrayBuffer>;
    verifyCertificate(certId: string): Promise<CertificateVerificationResponse>;
    listDnsRecords(subdomainId: string): Promise<DnsRecord[]>;
    createDnsRecord(params: CreateDnsRecordParams): Promise<DnsRecord>;
    updateDnsRecord(id: string, params: UpdateDnsRecordParams): Promise<DnsRecord>;
    deleteDnsRecord(id: string): Promise<void>;
    bulkDeleteDnsRecords(ids: string[]): Promise<{
        success: boolean;
        deleted: number;
    }>;
    checkDnsPropagation(id: string, domain: string): Promise<DnsPropagationResult>;
    listDomains(): Promise<DomainsResponse>;
    listApiKeys(): Promise<ApiKey[]>;
    createApiKey(params: CreateApiKeyParams): Promise<ApiKey>;
    updateApiKey(id: string, params: UpdateApiKeyParams): Promise<{
        success: boolean;
    }>;
    deleteApiKey(id: string): Promise<void>;
    listWebhooks(): Promise<Webhook[]>;
    listWebhooksWithMeta(): Promise<{
        webhooks: Webhook[];
        total: number;
        limit: number;
    }>;
    getWebhook(id: string): Promise<Webhook>;
    createWebhook(params: CreateWebhookParams): Promise<Webhook>;
    updateWebhook(id: string, params: UpdateWebhookParams): Promise<Webhook>;
    deleteWebhook(id: string): Promise<void>;
    testWebhook(id: string): Promise<WebhookTestResult>;
    listWebhookDeliveries(webhookId?: string): Promise<WebhookDelivery[]>;
    listUptimeMonitors(): Promise<UptimeMonitor[]>;
    createUptimeMonitor(params: CreateUptimeMonitorParams): Promise<UptimeMonitor>;
    updateUptimeMonitor(id: string, params: UpdateUptimeMonitorParams): Promise<{
        success: boolean;
    }>;
    runUptimeCheck(id: string): Promise<unknown>;
    deleteUptimeMonitor(id: string): Promise<void>;
    listCustomDomains(): Promise<CustomDomain[]>;
    addCustomDomain(params: CreateCustomDomainParams): Promise<CustomDomain>;
    verifyCustomDomain(id: string): Promise<{
        success: boolean;
    }>;
    deleteCustomDomain(id: string): Promise<void>;
    listAcmeCertificates(): Promise<{
        certificates: AcmeCertificate[];
        total: number;
        limit: number;
        allowed: boolean;
        environment: "staging" | "production";
    }>;
    getAcmeCertificate(id: string): Promise<AcmeCertificate>;
    requestAcmeCertificate(params: RequestAcmeCertificateParams): Promise<AcmeCertificate>;
    advanceAcmeCertificate(id: string): Promise<AcmeAdvanceResult>;
    retryAcmeCertificate(id: string): Promise<AcmeAdvanceResult>;
    renewAcmeCertificate(id: string): Promise<AcmeAdvanceResult>;
    downloadAcmeCertificate(id: string, format?: "fullchain" | "cert" | "chain" | "private_key"): Promise<string>;
    revokeAcmeCertificate(id: string): Promise<void>;
    updateDdns(params: DdnsUpdateParams): Promise<DdnsUpdateResult>;
    getDnsAnalytics(days?: number): Promise<Record<string, unknown>>;
    getPlan(): Promise<UserPlan>;
    updateProfile(params: UpdateProfileParams): Promise<UserProfile>;
    getNotificationPreferences(): Promise<NotificationPreferences>;
    updateNotificationPreferences(prefs: Partial<NotificationPreferences>): Promise<NotificationPreferences>;
    getKyc(): Promise<KycInfo | null>;
    submitKyc(params: SubmitKycParams): Promise<KycInfo>;
    listAgreements(): Promise<Agreement[]>;
    acceptAgreement(agreementType: AgreementType): Promise<Agreement>;
    deleteAccount(): Promise<void>;
    listActivity(page?: number, limit?: number): Promise<ActivityResponse>;
}
/** Convenient alias for `SubdnsClient`. */
export declare class SubDNS extends SubdnsClient {
}
//# sourceMappingURL=client.d.ts.map