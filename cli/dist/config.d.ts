interface SubdnsCliSchema {
    apiKey?: string;
    baseUrl?: string;
    defaultDomain?: string;
}
export declare function normalizeBaseUrl(raw?: string): string;
export declare function getApiKey(): string | undefined;
export declare function setApiKey(key: string): void;
export declare function clearApiKey(): void;
export declare function getBaseUrl(): string;
export declare function setBaseUrl(url: string): void;
export declare function getDefaultDomain(): string | undefined;
export declare function setDefaultDomain(domain: string): void;
export declare function getConfigPath(): string;
export declare function getAllConfig(): SubdnsCliSchema;
export {};
