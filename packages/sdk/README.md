# @subdns/sdk

Official TypeScript / JavaScript SDK for the [SubDNS API](https://subdns.m2hio.in). Zero runtime dependencies, native `fetch`, automatic retries on `429`/5xx, resource namespaces, and HMAC-SHA256 webhook verification.

## Install

```bash
npm install @subdns/sdk
```

## Quick Start

```ts
import { SubDNS } from "@subdns/sdk";

const subdns = new SubDNS({
  apiKey: process.env.SUBDNS_API_KEY!, // begins with subdns_
});

// List available root domains
const { domains, defaultDomain } = await subdns.domains.list();

// Claim a subdomain
const sub = await subdns.subdomains.create({
  name: "my-app",
  domain: defaultDomain ?? domains[0],
  type: "CNAME",
  target: "cname.vercel-dns.com",
  proxied: false,
});

// Add a TXT verification record
const record = await subdns.dns.create({
  subdomainId: sub.id,
  type: "TXT",
  name: "_verify",
  content: "subdns-verification=ready",
  ttl: 300,
});

console.log(sub.id, record.id);
```

## Namespaces & Flat Methods

Both `subdns.subdomains.create(...)` and `subdns.createSubdomain(...)` are supported:

- `subdns.domains`: `list()`
- `subdns.subdomains`: `list()`, `get(id)`, `create(params)`, `update(id, params)`, `delete(id)`, `bulkDelete(ids)`, `ownershipCertificate(id)`
- `subdns.dns`: `list(subdomainId)`, `create(params)`, `update(id, params)`, `delete(id)`, `bulkDelete(ids)`, `checkPropagation(id, domain)`
- `subdns.apiKeys`: `list()`, `create(params)`, `update(id, params)`, `delete(id)`
- `subdns.webhooks`: `list()`, `get(id)`, `create(params)`, `update(id, params)`, `delete(id)`, `test(id)`, `deliveries(webhookId?)`
- `subdns.uptime`: `list()`, `create(params)`, `update(id, params)`, `runCheck(id)`, `delete(id)`
- `subdns.customDomains`: `list()`, `add(params)`, `verify(id)`, `delete(id)`
- `subdns.ddns`: `update({ hostname, ip? })`
- `subdns.analytics`: `dns(days?)`
- `subdns.user`: `getPlan()`, `updateProfile(params)`, `getNotificationPreferences()`, `updateNotificationPreferences(prefs)`, `getKyc()`, `submitKyc(params)`, `listAgreements()`, `acceptAgreement(type)`, `deleteAccount()`
- `subdns.activity`: `list(page?, limit?)`

## Webhook Signature Verification

```ts
import { verifyWebhookSignature } from "@subdns/sdk";

const ok = await verifyWebhookSignature(
  rawBody,
  request.headers.get("x-subdns-signature-256") ?? "",
  process.env.WEBHOOK_SECRET!,
);
```

## Typed Error Handling

```ts
import {
  SubdnsError,
  AuthenticationError,
  RateLimitError,
  ValidationError,
} from "@subdns/sdk";
```

- `AuthenticationError` (`401`)
- `ForbiddenError` (`403`)
- `NotFoundError` (`404`)
- `ConflictError` (`409`)
- `ValidationError` (`400` / `422`)
- `RateLimitError` (`429`, includes `retryAfterSeconds` / `resetAt`)
- `SubdnsError` (base error for any HTTP or network failure)

## License

MIT
