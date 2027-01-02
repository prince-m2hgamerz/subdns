"""Zero-dependency Python client for the SubDNS API."""

from __future__ import annotations

import hashlib
import hmac
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional, Union

from .errors import SubdnsError, build_api_error

DEFAULT_BASE_URL = "https://subdns.m2hio.in"
_RETRYABLE_STATUSES = {429, 502, 503, 504}


def _normalize_base_url(base_url: Optional[str]) -> str:
    trimmed = (base_url or DEFAULT_BASE_URL).strip().rstrip("/")
    if trimmed.endswith("/api"):
        return trimmed[:-4]
    return trimmed


def verify_webhook_signature(
    raw_body: Union[str, bytes],
    signature_header: str,
    secret: str,
) -> bool:
    """Verify the X-SubDNS-Signature-256 HMAC-SHA256 webhook signature."""
    if not signature_header or not secret:
        return False
    normalized = signature_header.strip()
    if normalized.lower().startswith("sha256="):
        normalized = normalized[7:]
    payload = raw_body.encode("utf-8") if isinstance(raw_body, str) else raw_body
    expected = hmac.new(secret.encode("utf-8"), payload, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected.lower(), normalized.lower())


class _SubdomainsResource:
    def __init__(self, client: "SubdnsClient") -> None:
        self._client = client

    def list(self) -> List[Dict[str, Any]]:
        res = self._client._request("GET", "/api/subdomains")
        return list(res.get("subdomains", []))

    def get(self, subdomain_id: str) -> Dict[str, Any]:
        res = self._client._request(
            "GET", f"/api/subdomains/{urllib.parse.quote(subdomain_id, safe='')}"
        )
        return dict(res.get("subdomain", res))

    def create(
        self,
        *,
        name: str,
        domain: str,
        target: Optional[str] = None,
        record_type: str = "CNAME",
        proxied: bool = False,
        dns_mode: str = "STANDARD",
        nameservers: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "name": name,
            "domain": domain,
            "type": record_type,
            "proxied": proxied,
            "dnsMode": dns_mode,
        }
        if target is not None:
            payload["target"] = target
        if nameservers is not None:
            payload["nameservers"] = nameservers
        res = self._client._request("POST", "/api/subdomains", body=payload)
        return dict(res.get("subdomain", res))

    def update(self, subdomain_id: str, **fields: Any) -> Dict[str, Any]:
        res = self._client._request(
            "PATCH",
            f"/api/subdomains/{urllib.parse.quote(subdomain_id, safe='')}",
            body=fields,
        )
        return dict(res.get("subdomain", res))

    def delete(self, subdomain_id: str) -> None:
        self._client._request(
            "DELETE", f"/api/subdomains/{urllib.parse.quote(subdomain_id, safe='')}"
        )

    def bulk_delete(self, ids: List[str]) -> Dict[str, Any]:
        return dict(
            self._client._request("POST", "/api/subdomains/bulk-delete", body={"ids": ids})
        )


class _DnsResource:
    def __init__(self, client: "SubdnsClient") -> None:
        self._client = client

    def list(self, subdomain_id: str) -> List[Dict[str, Any]]:
        sub = self._client.subdomains.get(subdomain_id)
        return list(sub.get("dnsRecords") or [])

    def create(
        self,
        *,
        subdomain_id: str,
        record_type: str,
        content: Optional[str] = None,
        name: Optional[str] = None,
        ttl: int = 1,
        priority: Optional[int] = None,
        proxied: bool = False,
        data: Optional[Dict[str, Any]] = None,
        comment: Optional[str] = None,
    ) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "subdomainId": subdomain_id,
            "type": record_type,
            "ttl": ttl,
            "proxied": proxied,
        }
        if content is not None:
            payload["content"] = content
        if data is not None:
            payload["data"] = data
        if comment is not None:
            payload["comment"] = comment
        if name is not None:
            payload["name"] = name
        if priority is not None:
            payload["priority"] = priority
        res = self._client._request("POST", "/api/dns", body=payload)
        return dict(res.get("record", res))

    def update(self, record_id: str, **fields: Any) -> Dict[str, Any]:
        res = self._client._request(
            "PATCH",
            f"/api/dns/{urllib.parse.quote(record_id, safe='')}",
            body=fields,
        )
        return dict(res.get("record", res))

    def delete(self, record_id: str) -> None:
        self._client._request(
            "DELETE", f"/api/dns/{urllib.parse.quote(record_id, safe='')}"
        )

    def bulk_delete(self, ids: List[str]) -> Dict[str, Any]:
        return dict(
            self._client._request("POST", "/api/dns/bulk-delete", body={"ids": ids})
        )

    def check_propagation(self, record_id: str, domain: str) -> Dict[str, Any]:
        qs = urllib.parse.urlencode({"domain": domain})
        return dict(
            self._client._request(
                "GET",
                f"/api/dns/{urllib.parse.quote(record_id, safe='')}/propagation?{qs}",
            )
        )


class _DomainsResource:
    def __init__(self, client: "SubdnsClient") -> None:
        self._client = client

    def list(self) -> Dict[str, Any]:
        return dict(self._client._request("GET", "/api/domains"))


class _ApiKeysResource:
    def __init__(self, client: "SubdnsClient") -> None:
        self._client = client

    def list(self) -> List[Dict[str, Any]]:
        res = self._client._request("GET", "/api/api-keys")
        return list(res.get("keys", []))

    def create(
        self,
        *,
        name: str,
        application_name: Optional[str] = None,
        dns_policy: Optional[Dict[str, Any]] = None,
        scopes: Optional[List[str]] = None,
        description: str = "",
        expires_at: Optional[str] = None,
    ) -> Dict[str, Any]:
        payload: Dict[str, Any] = {"name": name, "description": description}
        if application_name is not None:
            payload["applicationName"] = application_name
        if dns_policy is not None:
            payload["dnsPolicy"] = dns_policy
        if scopes is not None:
            payload["scopes"] = scopes
        if expires_at is not None:
            payload["expiresAt"] = expires_at
        res = self._client._request("POST", "/api/api-keys", body=payload)
        if isinstance(res.get("apiKey"), dict):
            return dict(res["apiKey"])
        if isinstance(res.get("key"), dict):
            return dict(res["key"])
        return dict(res)

    def delete(self, key_id: str) -> None:
        self._client._request(
            "DELETE", f"/api/api-keys/{urllib.parse.quote(key_id, safe='')}"
        )


class _WebhooksResource:
    def __init__(self, client: "SubdnsClient") -> None:
        self._client = client

    def list(self) -> Dict[str, Any]:
        res = self._client._request("GET", "/api/webhooks")
        if isinstance(res, list):
            return {"webhooks": res, "total": len(res), "limit": len(res)}
        return dict(res)

    def create(
        self,
        *,
        url: str,
        events: List[str],
        secret: Optional[str] = None,
        max_retries: int = 3,
    ) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "url": url,
            "events": events,
            "max_retries": max_retries,
        }
        if secret is not None:
            payload["secret"] = secret
        return dict(self._client._request("POST", "/api/webhooks", body=payload))

    def delete(self, webhook_id: str) -> None:
        self._client._request(
            "DELETE", f"/api/webhooks/{urllib.parse.quote(webhook_id, safe='')}"
        )

    def test(self, webhook_id: str) -> Dict[str, Any]:
        return dict(
            self._client._request(
                "POST", f"/api/webhooks/{urllib.parse.quote(webhook_id, safe='')}/test"
            )
        )

    def deliveries(self, webhook_id: Optional[str] = None) -> List[Dict[str, Any]]:
        if webhook_id:
            res = self._client._request(
                "GET",
                f"/api/webhooks/{urllib.parse.quote(webhook_id, safe='')}/deliveries",
            )
        else:
            res = self._client._request("GET", "/api/webhooks/deliveries")
        return list(res) if isinstance(res, list) else []


class _UptimeResource:
    def __init__(self, client: "SubdnsClient") -> None:
        self._client = client

    def list(self) -> List[Dict[str, Any]]:
        res = self._client._request("GET", "/api/uptime")
        return list(res.get("data", []))

    def create(
        self,
        *,
        subdomain_id: str,
        label: str,
        url: str,
        check_interval: int = 300,
        timeout: int = 5000,
    ) -> Dict[str, Any]:
        res = self._client._request(
            "POST",
            "/api/uptime",
            body={
                "subdomainId": subdomain_id,
                "label": label,
                "url": url,
                "checkInterval": check_interval,
                "timeout": timeout,
            },
        )
        return dict(res.get("data", res))

    def run_check(self, monitor_id: str) -> Dict[str, Any]:
        return dict(
            self._client._request(
                "POST", f"/api/uptime/{urllib.parse.quote(monitor_id, safe='')}"
            )
        )

    def delete(self, monitor_id: str) -> None:
        self._client._request(
            "DELETE", f"/api/uptime/{urllib.parse.quote(monitor_id, safe='')}"
        )


class _CustomDomainsResource:
    def __init__(self, client: "SubdnsClient") -> None:
        self._client = client

    def list(self) -> List[Dict[str, Any]]:
        res = self._client._request("GET", "/api/custom-domains")
        return list(res.get("data", []))

    def add(self, domain: str, subdomain_id: Optional[str] = None) -> Dict[str, Any]:
        payload: Dict[str, Any] = {"domain": domain}
        if subdomain_id is not None:
            payload["subdomainId"] = subdomain_id
        res = self._client._request("POST", "/api/custom-domains", body=payload)
        return dict(res.get("data", res))

    def verify(self, domain_id: str) -> Dict[str, Any]:
        return dict(
            self._client._request(
                "POST",
                f"/api/custom-domains/{urllib.parse.quote(domain_id, safe='')}/verify",
            )
        )

    def delete(self, domain_id: str) -> None:
        self._client._request(
            "DELETE", f"/api/custom-domains/{urllib.parse.quote(domain_id, safe='')}"
        )


class _DdnsResource:
    def __init__(self, client: "SubdnsClient") -> None:
        self._client = client

    def update(self, hostname: str, ip: Optional[str] = None) -> Dict[str, Any]:
        params = {"hostname": hostname}
        if ip:
            params["myip"] = ip
        qs = urllib.parse.urlencode(params)
        raw = str(self._client._request("GET", f"/api/ddns/update?{qs}", expect_json=False)).strip()
        parts = raw.split()
        return {
            "code": parts[0] if parts else raw,
            "ip": parts[1] if len(parts) > 1 else None,
            "raw": raw,
        }


class _UserResource:
    def __init__(self, client: "SubdnsClient") -> None:
        self._client = client

    def get_plan(self) -> Dict[str, Any]:
        return dict(self._client._request("GET", "/api/user/plan"))

    def update_profile(
        self, name: str, email: Optional[str] = None, phone: Optional[str] = None
    ) -> Dict[str, Any]:
        payload: Dict[str, Any] = {"name": name}
        if email is not None:
            payload["email"] = email
        if phone is not None:
            payload["phone"] = phone
        return dict(self._client._request("PATCH", "/api/user/profile", body=payload))

    def get_notification_preferences(self) -> Dict[str, Any]:
        return dict(self._client._request("GET", "/api/user/notification-preferences"))

    def update_notification_preferences(self, prefs: Dict[str, bool]) -> Dict[str, Any]:
        return dict(
            self._client._request("PUT", "/api/user/notification-preferences", body=prefs)
        )


class _CertificatesResource:
    def __init__(self, client: "SubdnsClient") -> None:
        self._client = client

    def list(self) -> Dict[str, Any]:
        return dict(self._client._request("GET", "/api/certificates/acme"))

    def get(self, cert_id: str) -> Dict[str, Any]:
        res = self._client._request(
            "GET", f"/api/certificates/acme/{urllib.parse.quote(cert_id, safe='')}"
        )
        return dict(res.get("certificate", res))

    def issue(
        self,
        *,
        subdomain_id: Optional[str] = None,
        common_name: Optional[str] = None,
        san_domains: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        payload: Dict[str, Any] = {}
        if subdomain_id is not None:
            payload["subdomainId"] = subdomain_id
        if common_name is not None:
            payload["commonName"] = common_name
        if san_domains is not None:
            payload["sanDomains"] = san_domains
        res = self._client._request("POST", "/api/certificates/acme", body=payload)
        return dict(res.get("certificate", res))

    def advance(self, cert_id: str) -> Dict[str, Any]:
        return dict(
            self._client._request(
                "POST",
                f"/api/certificates/acme/{urllib.parse.quote(cert_id, safe='')}",
                body={"action": "advance"},
            )
        )

    def retry(self, cert_id: str) -> Dict[str, Any]:
        return dict(
            self._client._request(
                "POST",
                f"/api/certificates/acme/{urllib.parse.quote(cert_id, safe='')}",
                body={"action": "retry"},
            )
        )

    def renew(self, cert_id: str) -> Dict[str, Any]:
        return dict(
            self._client._request(
                "POST",
                f"/api/certificates/acme/{urllib.parse.quote(cert_id, safe='')}",
                body={"action": "renew"},
            )
        )

    def download(self, cert_id: str, fmt: str = "fullchain") -> str:
        qs = urllib.parse.urlencode({"format": fmt})
        return str(
            self._client._request(
                "GET",
                f"/api/certificates/acme/{urllib.parse.quote(cert_id, safe='')}/download?{qs}",
                expect_json=False,
            )
        )

    def revoke(self, cert_id: str) -> None:
        self._client._request(
            "DELETE", f"/api/certificates/acme/{urllib.parse.quote(cert_id, safe='')}"
        )


class _ActivityResource:
    def __init__(self, client: "SubdnsClient") -> None:
        self._client = client

    def list(self, page: int = 1, limit: int = 25) -> Dict[str, Any]:
        qs = urllib.parse.urlencode({"page": page, "limit": limit})
        return dict(self._client._request("GET", f"/api/activity?{qs}"))


class SubdnsClient:
    """Official synchronous Python client for the SubDNS REST API."""

    def __init__(
        self,
        api_key: str,
        base_url: str = DEFAULT_BASE_URL,
        timeout: float = 15.0,
        max_retries: int = 2,
    ) -> None:
        if not api_key or not api_key.strip():
            raise SubdnsError("api_key must not be empty", status=400, code="INVALID_CONFIG")
        self.api_key = api_key.strip()
        self.base_url = _normalize_base_url(base_url)
        self.timeout = timeout
        self.max_retries = max(0, max_retries)

        self.subdomains = _SubdomainsResource(self)
        self.dns = _DnsResource(self)
        self.domains = _DomainsResource(self)
        self.api_keys = _ApiKeysResource(self)
        self.webhooks = _WebhooksResource(self)
        self.uptime = _UptimeResource(self)
        self.custom_domains = _CustomDomainsResource(self)
        self.ddns = _DdnsResource(self)
        self.user = _UserResource(self)
        self.certificates = _CertificatesResource(self)
        self.activity = _ActivityResource(self)

    def _request(
        self,
        method: str,
        path: str,
        body: Optional[Dict[str, Any]] = None,
        expect_json: bool = True,
    ) -> Any:
        normalized_path = path if path.startswith("/") else f"/{path}"
        url = f"{self.base_url}{normalized_path}"
        data = json.dumps(body).encode("utf-8") if body is not None else None

        last_err: Optional[Exception] = None
        for attempt in range(self.max_retries + 1):
            headers = {
                "Authorization": f"Bearer {self.api_key}",
                "Accept": "application/json" if expect_json else "text/plain,*/*",
                "User-Agent": "subdns-python/1.2.0",
            }
            if data is not None:
                headers["Content-Type"] = "application/json"

            req = urllib.request.Request(url, data=data, headers=headers, method=method)
            try:
                with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                    if resp.status == 204:
                        return None
                    raw = resp.read().decode("utf-8")
                    if not expect_json:
                        return raw
                    return json.loads(raw) if raw else {}
            except urllib.error.HTTPError as exc:
                raw_err = exc.read().decode("utf-8", errors="replace")
                try:
                    parsed: Any = json.loads(raw_err)
                except ValueError:
                    parsed = raw_err

                retry_hdr = exc.headers.get("Retry-After") if exc.headers else None
                retry_after = float(retry_hdr) if retry_hdr and retry_hdr.isdigit() else None

                if exc.code in _RETRYABLE_STATUSES and attempt < self.max_retries:
                    delay = min(retry_after or (0.5 * (2**attempt)), 5.0)
                    time.sleep(delay)
                    continue

                raise build_api_error(exc.code, parsed, retry_after=retry_after) from exc
            except urllib.error.URLError as exc:
                last_err = exc
                if attempt < self.max_retries:
                    time.sleep(min(0.5 * (2**attempt), 5.0))
                    continue

        raise SubdnsError(f"Network request failed: {last_err}", status=0, code="NETWORK_ERROR")


class SubDNS(SubdnsClient):
    """Convenient alias for SubdnsClient."""
