import Conf from "conf";
const config = new Conf({
    projectName: "subdns",
});
const DEFAULT_BASE_URL = "https://subdns.m2hio.in";
export function normalizeBaseUrl(raw) {
    const cleaned = (raw || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
    return cleaned.endsWith("/api") ? cleaned.slice(0, -4) : cleaned;
}
export function getApiKey() {
    const envKey = process.env.SUBDNS_API_KEY?.trim();
    if (envKey)
        return envKey;
    return config.get("apiKey");
}
export function setApiKey(key) {
    config.set("apiKey", key.trim());
}
export function clearApiKey() {
    config.delete("apiKey");
}
export function getBaseUrl() {
    const envUrl = process.env.SUBDNS_API_URL?.trim();
    if (envUrl)
        return normalizeBaseUrl(envUrl);
    return normalizeBaseUrl(config.get("baseUrl") || DEFAULT_BASE_URL);
}
export function setBaseUrl(url) {
    config.set("baseUrl", normalizeBaseUrl(url));
}
export function getDefaultDomain() {
    return config.get("defaultDomain");
}
export function setDefaultDomain(domain) {
    config.set("defaultDomain", domain.trim());
}
export function getConfigPath() {
    return config.path;
}
export function getAllConfig() {
    return {
        apiKey: getApiKey(),
        baseUrl: getBaseUrl(),
        defaultDomain: getDefaultDomain(),
    };
}
//# sourceMappingURL=config.js.map