# SubDNS Python SDK

Zero-dependency Python (`>=3.9`) SDK for the [SubDNS API](https://subdns.m2hio.in).

## Installation

Install directly from this directory or copy the `subdns` package:

```bash
pip install -e ./packages/sdk-python
```

## Quick Start

```python
import os
from subdns import SubDNS, verify_webhook_signature

client = SubDNS(api_key=os.environ["SUBDNS_API_KEY"])

domains = client.domains.list()
sub = client.subdomains.create(
    name="api-staging",
    domain=domains["defaultDomain"] or domains["domains"][0],
    record_type="CNAME",
    target="edge.example.com",
)

record = client.dns.create(
    subdomain_id=sub["id"],
    record_type="TXT",
    name="_verify",
    content="subdns=verified",
    ttl=300,
)

print("Provisioned:", sub["id"], record["id"])
```

## Webhook Verification

```python
is_valid = verify_webhook_signature(raw_body, request.headers["X-SubDNS-Signature-256"], webhook_secret)
```

## Starter example

`examples/quickstart.py` claims a subdomain, creates and updates a TXT record, and handles rate-limit, permission, and API errors without putting credentials in source:

```bash
SUBDNS_API_KEY=... python examples/quickstart.py
```
