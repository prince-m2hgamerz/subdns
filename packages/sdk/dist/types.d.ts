export type RecordType = "A" | "AAAA" | "CNAME" | "TXT" | "MX" | "NS" | "SRV" | "CAA" | "CERT" | "DNSKEY" | "DS" | "HTTPS" | "LOC" | "NAPTR" | "OPENPGPKEY" | "PTR" | "SMIMEA" | "SSHFP" | "SVCB" | "TLSA";
export type DnsMode = "STANDARD" | "DELEGATED";
export type AgreementType = "terms_of_service" | "privacy_policy" | "aup" | "dmca" | "refunds" | "cookies" | "disclaimer";
export interface SubdnsOptions {
    /** Your SubDNS API key (`subdns_...`). */
    apiKey: string;
    /** Base origin for the SubDNS instance. Defaults to `https://subdns.m2hio.in`. */
    baseUrl?: string;
    /** Custom Fetch API implementation (e.g. for testing or edge runtimes). */
    fetch?: typeof globalThis.fetch;
    /** Per-request timeout in milliseconds. Defaults to `15000`. */
    timeoutMs?: number;
    /** Number of automatic retries on HTTP 429 and 502/503/504 responses. Defaults to `2`. */
    maxRetries?: number;
}
export interface DnsRecord {
    id: string;
    subdomainId: string;
    type: RecordType;
    name: string;
    content: string;
    ttl: number;
    priority: number | null;
    proxied: boolean;
    comment?: string | null;
    data?: Record<string, unknown> | null;
    cloudflareId: string | null;
    createdAt: string;
    updatedAt?: string;
}
export interface Subdomain {
    id: string;
    userId: string;
    name: string;
    domain: string;
    target: string;
    type: string;
    proxied: boolean;
    dnsMode: DnsMode;
    nameservers?: string[] | null;
    status: string;
    cloudflareId: string | null;
    dnsRecords?: DnsRecord[];
    createdAt: string;
    updatedAt: string;
}
export interface CreateSubdomainParams {
    /** Label of the subdomain (e.g. `app` for `app.m2hio.in`). */
    name: string;
    /** Root domain returned by `listDomains()` (e.g. `m2hio.in`). */
    domain: string;
    /** Target IP or hostname (required when `dnsMode` is `STANDARD`). */
    target?: string;
    /** Primary record type (`A`, `AAAA`, or `CNAME`). Defaults to `CNAME`. */
    type?: string;
    /** Proxy through Cloudflare CDN edge. Defaults to `false`. */
    proxied?: boolean;
    /** DNS hosting mode (`STANDARD` or `DELEGATED`). Defaults to `STANDARD`. */
    dnsMode?: DnsMode;
    /** Nameservers when `dnsMode` is `DELEGATED` (2-4 hosts). */
    nameservers?: string[];
}
export interface UpdateSubdomainParams {
    target?: string;
    proxied?: boolean;
    type?: string;
    dnsMode?: DnsMode;
    nameservers?: string[];
}
export interface CreateDnsRecordParams {
    subdomainId: string;
    type: RecordType;
    /** Record host label (defaults to subdomain root). */
    name?: string;
    /** Record value / content (e.g. IPv4 address, hostname, TXT string). */
    content?: string;
    /** Deprecated alias for `content`. */
    value?: string;
    /** Structured record data (e.g. `{ priority, weight, port, target }` for SRV or `{ flags, tag, value }` for CAA). */
    data?: Record<string, unknown>;
    /** Optional reference comment (max 100 chars). */
    comment?: string;
    ttl?: number;
    priority?: number;
    proxied?: boolean;
    dryRun?: boolean;
    adopt?: boolean;
    leaseHours?: number;
    leaseDays?: number;
    staleWarnDays?: number;
    autoDeleteStale?: boolean;
}
export interface UpdateDnsRecordParams {
    name?: string;
    content?: string;
    /** Deprecated alias for `content`. */
    value?: string;
    data?: Record<string, unknown>;
    comment?: string | null;
    ttl?: number;
    priority?: number;
    proxied?: boolean;
    dryRun?: boolean;
    leaseHours?: number;
    leaseDays?: number;
    staleWarnDays?: number;
    autoDeleteStale?: boolean;
    clearLease?: boolean;
}
export interface DnsPropagationResult {
    propagated: boolean;
    status?: string;
    records?: unknown[];
    resolvers?: Record<string, unknown>;
}
export interface DomainsResponse {
    domains: string[];
    defaultDomain: string | null;
}
export interface DnsTokenPolicy {
    allowedZones?: string[];
    allowedDomains?: string[];
    allowedHostnames?: string[];
    allowedPrefixes?: string[];
    lockedHostnames?: string[];
    lockSubdomainApex?: boolean;
    acmeChallengeOnly?: boolean;
    allowedRecordTypes?: string[];
    allowedOperations?: Array<"CREATE" | "READ" | "UPDATE" | "DELETE">;
    allowRootZoneAccess?: boolean;
    allowWildcardCerts?: boolean;
    allowPrivateKeyDownload?: boolean;
}
export interface ApiKey {
    id: string;
    name: string;
    /** Masked preview on list (`subdns_abcd...`) or full secret right after creation. */
    key: string;
    applicationName?: string | null;
    dnsPolicy?: DnsTokenPolicy | null;
    scopes: string[];
    description: string;
    expiresAt: string | null;
    revokedAt?: string | null;
    lastUsed: string | null;
    createdAt: string;
}
export interface CreateApiKeyParams {
    name: string;
    applicationName?: string;
    dnsPolicy?: DnsTokenPolicy;
    scopes?: string[];
    description?: string;
    expiresAt?: string;
}
export interface UpdateApiKeyParams {
    name?: string;
    applicationName?: string | null;
    dnsPolicy?: DnsTokenPolicy | null;
    scopes?: string[];
    description?: string;
    expiresAt?: string | null;
    revoked?: boolean;
}
export interface AcmeCertificate {
    id: string;
    subdomainId: string | null;
    domain: string;
    zoneId: string | null;
    commonName: string;
    sanDomains: string[];
    environment: "staging" | "production";
    status: "PENDING_CHALLENGE" | "VERIFYING" | "ISSUED" | "RENEWING" | "EXPIRED" | "FAILED" | "REVOKED";
    hasCertificate: boolean;
    hasPrivateKey: boolean;
    serialNumber: string | null;
    fingerprintSha256: string | null;
    issuedAt: string | null;
    expiresAt: string | null;
    lastError: string | null;
    retryCount: number;
    createdAt: string;
    updatedAt: string;
}
export interface RequestAcmeCertificateParams {
    subdomainId?: string;
    commonName?: string;
    sanDomains?: string[];
}
export interface AcmeAdvanceResult {
    certificate: AcmeCertificate;
    propagated?: boolean;
    message: string;
}
export interface Webhook {
    id: string;
    user_id: string;
    url: string;
    events: string[];
    secret?: string | null;
    is_active: boolean;
    max_retries: number;
    last_sent_at: string | null;
    last_status: number | null;
    created_at: string;
}
export interface CreateWebhookParams {
    url: string;
    events: string[];
    secret?: string;
    max_retries?: number;
}
export interface UpdateWebhookParams {
    url?: string;
    events?: string[];
    secret?: string;
    is_active?: boolean;
    max_retries?: number;
}
export interface WebhookDelivery {
    id: string;
    webhook_id: string;
    event: string;
    url: string;
    status: number;
    duration_ms: number;
    response_body?: string | null;
    created_at: string;
}
export interface WebhookTestResult {
    success?: boolean;
    ok?: boolean;
    status: number;
    durationMs?: number;
    responseBody?: string;
}
export interface UptimeMonitor {
    id: string;
    userId: string;
    subdomainId: string;
    label: string;
    url: string;
    checkInterval: number;
    timeout: number;
    isActive: boolean;
    lastStatus: string | null;
    lastCheckedAt: string | null;
    uptimePercentage: number | null;
    subdomainName: string | null;
    createdAt: string;
    updatedAt: string;
}
export interface CreateUptimeMonitorParams {
    subdomainId: string;
    label: string;
    url: string;
    checkInterval?: number;
    timeout?: number;
}
export interface UpdateUptimeMonitorParams {
    label?: string;
    url?: string;
    check_interval?: number;
    timeout?: number;
    is_active?: boolean;
    toggle?: boolean;
}
export interface CustomDomain {
    id: string;
    userId: string;
    domain: string;
    subdomainId: string | null;
    verificationToken: string;
    verificationStatus: string;
    sslStatus: string;
    subdomainName: string | null;
    createdAt: string;
    updatedAt: string;
}
export interface CreateCustomDomainParams {
    domain: string;
    subdomainId?: string | null;
}
export interface DdnsUpdateParams {
    hostname: string;
    /** Target IPv4/IPv6 address, or `"AUTO"` / omitted to use caller IP. */
    ip?: string;
    dryRun?: boolean;
    adopt?: boolean;
    leaseHours?: number;
    leaseDays?: number;
    staleWarnDays?: number;
    autoDeleteStale?: boolean;
}
export interface DdnsUpdateResult {
    code: string;
    ip: string | null;
    raw: string;
}
export interface CertificateVerificationResponse {
    valid: boolean;
    certificate: {
        certId: string;
        ownerName: string | null;
        ownerEmail: string | null;
        subdomain: string;
        domain: string;
        fullDomain: string;
        target: string;
        status: string;
        dnsMode: string;
        issuedAt: string;
    };
}
export interface UserProfile {
    success?: boolean;
    name?: string;
    email?: string;
    phone?: string;
}
export interface UpdateProfileParams {
    name: string;
    email?: string;
    phone?: string;
}
export interface UserPlan {
    plan: string;
}
export interface NotificationPreferences {
    notify_by_sms: boolean;
    notify_on_login: boolean;
    notify_on_subdomain_created: boolean;
    notify_on_subdomain_updated: boolean;
    notify_on_subdomain_deleted: boolean;
    notify_on_dns_created: boolean;
    notify_on_dns_updated: boolean;
    notify_on_dns_deleted: boolean;
    notify_on_subdomain_down: boolean;
    notify_on_api_key_created: boolean;
    notify_on_api_key_deleted: boolean;
    notify_on_subscription_due: boolean;
    notify_on_plan_changed: boolean;
    notify_on_report_status: boolean;
    notify_on_account_banned: boolean;
}
export interface KycInfo {
    id: string;
    user_id: string;
    full_name: string;
    date_of_birth: string;
    address: string;
    phone: string;
    purpose: string;
    verification_status: string;
    rejection_reason?: string | null;
    created_at: string;
    updated_at: string;
}
export interface SubmitKycParams {
    fullName: string;
    dateOfBirth: string;
    address: string;
    phone: string;
    purpose: string;
}
export interface Agreement {
    id: string;
    user_id: string;
    agreement_type: AgreementType;
    accepted_at: string;
}
export interface ActivityEntry {
    id: string;
    userId?: string;
    event: string;
    metadata?: unknown;
    ip?: string | null;
    userAgent?: string | null;
    createdAt?: string;
    created_at?: string;
}
export interface ActivityResponse {
    activities: ActivityEntry[];
    pagination?: {
        page: number;
        limit: number;
        total: number;
        totalPages: number;
    };
}
//# sourceMappingURL=types.d.ts.map