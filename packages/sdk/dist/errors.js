export class SubdnsError extends Error {
    constructor(message, status, code = "SUBDNS_ERROR", details) {
        super(message);
        this.name = "SubdnsError";
        this.status = status;
        this.code = code;
        this.details = details;
    }
}
export class AuthenticationError extends SubdnsError {
    constructor(message = "Invalid or missing API key", details) {
        super(message, 401, "AUTHENTICATION_ERROR", details);
        this.name = "AuthenticationError";
    }
}
export class ForbiddenError extends SubdnsError {
    constructor(message = "You do not have permission for this action", details) {
        super(message, 403, "FORBIDDEN_ERROR", details);
        this.name = "ForbiddenError";
    }
}
export class NotFoundError extends SubdnsError {
    constructor(message = "Requested resource was not found", details) {
        super(message, 404, "NOT_FOUND_ERROR", details);
        this.name = "NotFoundError";
    }
}
export class ConflictError extends SubdnsError {
    constructor(message = "Resource already exists or conflicts with current state", details) {
        super(message, 409, "CONFLICT_ERROR", details);
        this.name = "ConflictError";
    }
}
export class ValidationError extends SubdnsError {
    constructor(message = "Request validation failed", details) {
        super(message, 400, "VALIDATION_ERROR", details);
        this.name = "ValidationError";
    }
}
export class RateLimitError extends SubdnsError {
    constructor(message = "Rate limit exceeded", retryAfterSeconds, resetAt, details) {
        super(message, 429, "RATE_LIMIT_ERROR", details);
        this.name = "RateLimitError";
        this.retryAfterSeconds = retryAfterSeconds;
        this.resetAt = resetAt;
    }
}
export function createErrorFromResponse(status, body, headers) {
    const payload = body && typeof body === "object" ? body : {};
    const message = typeof payload.error === "string"
        ? payload.error
        : typeof payload.message === "string"
            ? payload.message
            : `Request failed with status ${status}`;
    if (status === 401)
        return new AuthenticationError(message, body);
    if (status === 403)
        return new ForbiddenError(message, body);
    if (status === 404)
        return new NotFoundError(message, body);
    if (status === 409)
        return new ConflictError(message, body);
    if (status === 400 || status === 422)
        return new ValidationError(message, body);
    if (status === 429) {
        const retryHeader = headers?.get("retry-after");
        const retryAfterSeconds = retryHeader ? Number(retryHeader) || undefined : undefined;
        const resetAt = headers?.get("x-ratelimit-reset") ?? undefined;
        return new RateLimitError(message, retryAfterSeconds, resetAt, body);
    }
    return new SubdnsError(message, status, "API_ERROR", body);
}
//# sourceMappingURL=errors.js.map