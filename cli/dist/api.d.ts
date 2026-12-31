export declare class CliApiError extends Error {
    status: number;
    details?: unknown;
    constructor(message: string, status: number, details?: unknown);
}
export declare const api: {
    get: <T>(path: string, opts?: {
        allowUnauth?: boolean;
    }) => Promise<T>;
    post: <T>(path: string, body?: unknown) => Promise<T>;
    patch: <T>(path: string, body?: unknown) => Promise<T>;
    put: <T>(path: string, body?: unknown) => Promise<T>;
    delete: <T = {
        success?: boolean;
    }>(path: string) => Promise<T>;
};
