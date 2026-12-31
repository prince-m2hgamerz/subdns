"""Official Python SDK for SubDNS."""

from .client import SubDNS, SubdnsClient, verify_webhook_signature
from .errors import (
    AuthenticationError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
    RateLimitError,
    SubdnsError,
    ValidationError,
)

__version__ = "1.2.0"

__all__ = [
    "SubDNS",
    "SubdnsClient",
    "verify_webhook_signature",
    "SubdnsError",
    "AuthenticationError",
    "ForbiddenError",
    "NotFoundError",
    "ConflictError",
    "ValidationError",
    "RateLimitError",
]
