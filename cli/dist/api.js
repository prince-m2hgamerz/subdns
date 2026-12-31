import { getApiKey, getBaseUrl } from "./config.js";
export class CliApiError extends Error {
    status;
    details;
    constructor(message, status, details) {
        super(message);
        this.name = "CliApiError";
        this.status = status;
        this.details = details;
    }
}
async function request(method, path, body, opts = {}) {
    const apiKey = getApiKey();
    if (!apiKey && !opts.allowUnauth) {
        throw new CliApiError("Not logged in. Run `subdns login --key <subdns_...>` or set SUBDNS_API_KEY.", 401);
    }
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    const url = `${getBaseUrl()}${normalizedPath}`;
    const headers = {
        Accept: "application/json",
        "User-Agent": "subdns-cli/0.3.0",
    };
    if (apiKey) {
        headers["Authorization"] = `Bearer ${apiKey}`;
    }
    if (body !== undefined) {
        headers["Content-Type"] = "application/json";
    }
    const res = await fetch(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
    });
    if (res.status === 204) {
        return undefined;
    }
    const contentType = res.headers.get("content-type") || "";
    const data = contentType.includes("application/json")
        ? await res.json().catch(() => ({}))
        : await res.text().catch(() => "");
    if (!res.ok) {
        const errMsg = typeof data === "object" && data !== null && "error" in data
            ? String(data.error)
            : typeof data === "object" && data !== null && "message" in data
                ? String(data.message)
                : typeof data === "string" && data.trim()
                    ? data.trim()
                    : `HTTP ${res.status} (${res.statusText})`;
        throw new CliApiError(errMsg, res.status, data);
    }
    return data;
}
export const api = {
    get: (path, opts) => request("GET", path, undefined, opts),
    post: (path, body) => request("POST", path, body),
    patch: (path, body) => request("PATCH", path, body),
    put: (path, body) => request("PUT", path, body),
    delete: (path) => request("DELETE", path),
};
//# sourceMappingURL=api.js.map