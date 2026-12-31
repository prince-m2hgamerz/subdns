export declare class SubdnsError extends Error {
    status: number;
    code: string;
    details?: unknown;
    constructor(message: string, status: number, code?: string, details?: unknown);
}
export declare class AuthenticationError extends SubdnsError {
    constructor(message?: string, details?: unknown);
}
export declare class ForbiddenError extends SubdnsError {
    constructor(message?: string, details?: unknown);
}
export declare class NotFoundError extends SubdnsError {
    constructor(message?: string, details?: unknown);
}
export declare class ConflictError extends SubdnsError {
    constructor(message?: string, details?: unknown);
}
export declare class ValidationError extends SubdnsError {
    constructor(message?: string, details?: unknown);
}
export declare class RateLimitError extends SubdnsError {
    retryAfterSeconds?: number;
    resetAt?: string;
    constructor(message?: string, retryAfterSeconds?: number, resetAt?: string, details?: unknown);
}
export declare function createErrorFromResponse(status: number, body: unknown, headers?: Headers): SubdnsError;
//# sourceMappingURL=errors.d.ts.map