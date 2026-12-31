import { getApiKey, getBaseUrl } from "./config.js";

export class CliApiError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = "CliApiError";
    this.status = status;
    this.details = details;
  }
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  opts: { allowUnauth?: boolean; timeoutMs?: number } = {},
): Promise<T> {
  const apiKey = getApiKey();
  if (!apiKey && !opts.allowUnauth) {
    throw new CliApiError(
      "Not logged in. Run `subdns login --key <subdns_...>` or set SUBDNS_API_KEY.",
      401,
    );
  }

  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${getBaseUrl()}${normalizedPath}`;
  const headers: Record<string, string> = {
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
    return undefined as T;
  }

  const contentType = res.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await res.json().catch(() => ({}))
    : await res.text().catch(() => "");

  if (!res.ok) {
    const errMsg =
      typeof data === "object" && data !== null && "error" in data
        ? String((data as { error: unknown }).error)
        : typeof data === "object" && data !== null && "message" in data
          ? String((data as { message: unknown }).message)
          : typeof data === "string" && data.trim()
            ? data.trim()
            : `HTTP ${res.status} (${res.statusText})`;
    throw new CliApiError(errMsg, res.status, data);
  }

  return data as T;
}

export const api = {
  get: <T>(path: string, opts?: { allowUnauth?: boolean }) =>
    request<T>("GET", path, undefined, opts),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
  patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, body),
  put: <T>(path: string, body?: unknown) => request<T>("PUT", path, body),
  delete: <T = { success?: boolean }>(path: string) =>
    request<T>("DELETE", path),
};
