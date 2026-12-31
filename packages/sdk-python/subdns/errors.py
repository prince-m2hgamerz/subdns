"""Exception hierarchy for the SubDNS Python SDK."""

from typing import Any, Optional


class SubdnsError(Exception):
    """Base error raised when a SubDNS API request fails."""

    def __init__(
        self,
        message: str,
        status: int = 0,
        code: str = "SUBDNS_ERROR",
        details: Any = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code
        self.details = details


class AuthenticationError(SubdnsError):
    """Raised on HTTP 401 responses."""


class ForbiddenError(SubdnsError):
    """Raised on HTTP 403 responses."""


class NotFoundError(SubdnsError):
    """Raised on HTTP 404 responses."""


class ConflictError(SubdnsError):
    """Raised on HTTP 409 responses."""


class ValidationError(SubdnsError):
    """Raised on HTTP 400 or 422 validation errors."""


class RateLimitError(SubdnsError):
    """Raised on HTTP 429 rate-limit responses."""

    def __init__(
        self,
        message: str,
        retry_after: Optional[float] = None,
        details: Any = None,
    ) -> None:
        super().__init__(message, status=429, code="RATE_LIMIT_ERROR", details=details)
        self.retry_after = retry_after


def build_api_error(
    status: int,
    payload: Any,
    retry_after: Optional[float] = None,
) -> SubdnsError:
    message = f"Request failed with status {status}"
    if isinstance(payload, dict):
        message = str(payload.get("error") or payload.get("message") or message)
    elif isinstance(payload, str) and payload.strip():
        message = payload.strip()

    if status == 401:
        return AuthenticationError(message, status, "AUTHENTICATION_ERROR", payload)
    if status == 403:
        return ForbiddenError(message, status, "FORBIDDEN_ERROR", payload)
    if status == 404:
        return NotFoundError(message, status, "NOT_FOUND_ERROR", payload)
    if status == 409:
        return ConflictError(message, status, "CONFLICT_ERROR", payload)
    if status in (400, 422):
        return ValidationError(message, status, "VALIDATION_ERROR", payload)
    if status == 429:
        return RateLimitError(message, retry_after=retry_after, details=payload)
    return SubdnsError(message, status, "API_ERROR", payload)
