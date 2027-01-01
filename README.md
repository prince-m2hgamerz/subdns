<div align="center">
  <img src="public/brand/subdns-logo.png" alt="SubDNS Logo" width="64" />
  <h1>SubDNS</h1>
  <p>
    <strong>Cloudflare-powered subdomain, DNS, and Dynamic DNS platform — Dashboard, CLI, and TypeScript/Python/Go SDKs</strong>
  </p>
  <p>
    <a href="https://subdns.m2hio.in">Live App</a> ·
    <a href="https://subdns.m2hio.in/docs">Docs</a> ·
    <a href="docs/tutorials/getting-started.md">Getting Started</a> ·
    <a href="CONTRIBUTING.md">Contributing</a>
  </p>
  <p>
    <img src="https://img.shields.io/github/license/prince-m2hgamerz/subdns" alt="License" />
    <img src="https://img.shields.io/github/stars/prince-m2hgamerz/subdns" alt="Stars" />
    <img src="https://img.shields.io/github/issues/prince-m2hgamerz/subdns" alt="Issues" />
    <img src="https://img.shields.io/badge/PRs-welcome-brightgreen" alt="PRs Welcome" />
  </p>
  <br />
  <img src="public/images/dashboard-preview.png" alt="SubDNS Dashboard" width="880" />
</div>

---

## Why SubDNS?

Developers shipping side projects, staging previews, or homelab services shouldn't need to buy a domain or share root Cloudflare API keys just to wire a subdomain. **SubDNS** lets users claim subdomains under your shared root domains (like `m2hio.in`) with multi-zone Cloudflare DNS, automatic edge SSL, Dynamic DNS (`/api/nic/update`), signed webhooks, and strict per-account isolation.

```mermaid
sequenceDiagram
    actor U as Developer
    participant S as SubDNS (Dashboard / CLI / SDK)
    participant CF as Cloudflare Multi-Zone API
    participant H as Host (Vercel / Railway / Fly.io)

    U->>S: Claim "myapp" on m2hio.in
    S->>CF: Provision DNS record in target zone
    CF-->>S: Record active + proxy/SSL ready
    S-->>U: myapp.m2hio.in live
    U->>H: Attach custom hostname myapp.m2hio.in
```

---

## 30-Second Quick Start

### Via CLI (`@subdns/cli`)

```bash
npm install -g @subdns/cli
subdns login --key subdns_your_api_key
subdns create myapp --type CNAME --target myapp.vercel.app --domain m2hio.in
```

### Via TypeScript SDK (`@subdns/sdk`)

```ts
import { SubDNS } from "@subdns/sdk";

const subdns = new SubDNS({ apiKey: process.env.SUBDNS_API_KEY! });

const { subdomain } = await subdns.subdomains.create({
  name: "myapp",
  domain: "m2hio.in",
  type: "CNAME",
  target: "myapp.vercel.app",
  proxied: true,
});
```

### Via Dynamic DNS (`curl` / Routers)

```bash
curl -u "user:YOUR_API_KEY" \
  "https://subdns.m2hio.in/api/nic/update?hostname=home.m2hio.in&myip=203.0.113.10"
```

---

## Core Capabilities

- **Multi-Zone Cloudflare DNS**: Manage `A`, `AAAA`, `CNAME`, `TXT`, `MX`, `SRV`, `CAA`, and delegated `NS` records across multiple root domains, plus live DNS propagation checks.
- **Developer Tooling**: Official CLI ([`@subdns/cli`](cli/README.md)), TypeScript SDK ([`packages/sdk`](packages/sdk/README.md)), Python SDK ([`packages/sdk-python`](packages/sdk-python/README.md)), Go SDK ([`packages/sdk-go`](packages/sdk-go/README.md)), and REST API (`/docs/api`).
- **Dynamic DNS (DDNS)**: Both REST (`/api/ddns/update`) and standard `/api/nic/update` protocols for homelabs, NAS boxes, and routers.
- **Webhooks & Uptime Monitors**: HMAC-SHA256 signed event webhooks and automated HTTP uptime checks with SSRF-pinned IP validation and redirect blocking.
- **Abuse & Security Controls**: Heuristic + AI subdomain screening, NextAuth JWT + live account status validation, per-plan quota enforcement (Bronze `₹0` / Silver `₹49` / Gold `₹149`), and strict CSP/rate-limit middleware.

---

## Supported Hosting Targets

| Platform | Configuration |
|----------|---------------|
| **Vercel / Netlify / Render** | Create `CNAME` → provider target, attach `your-app.<domain>` in host domain settings |
| **GitHub Pages** | Create `CNAME` → `<user>.github.io` and set custom domain in repository Pages settings |
| **Fly.io / Railway / VPS** | Point `A`/`AAAA` or `CNAME` records and issue TLS via host CLI or Cloudflare proxy |

More examples in [Platform Guide](docs/tutorials/platform-guide.md) and [CLI Reference](docs/tutorials/cli-guide.md).

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| **Framework** | Next.js 16 (App Router) + React 19 + TypeScript |
| **Styling** | Tailwind CSS v4 |
| **Auth** | NextAuth.js (Credentials, Google/GitHub OAuth, Phone OTP) + Scoped API Keys |
| **Database** | PostgreSQL + Supabase (`data/migrations/` & `supabase/migrations/`) |
| **DNS** | Cloudflare v4 Multi-Zone API |
| **Rate Limit & Cache** | Upstash Redis (with automatic in-memory fallback for local dev) |
| **Payments** | Cashfree PG (subscriptions & signed webhooks) |

---

## Local Development

```bash
# Prerequisites: Node.js 20+, PostgreSQL 16+ (or Supabase project), Cloudflare account
git clone https://github.com/prince-m2hgamerz/subdns.git
cd subdns
npm install
cp .env.example .env.local
# Apply SQL migrations in supabase/migrations/ and data/migrations/ (001-020)
npm run dev
```

Verify everything locally:

```bash
npm run lint
npm run typecheck
npm run build
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the full project layout and PR guidelines.

---

## Repository Layout

```
subdns/
├── cli/                 # @subdns/cli
├── packages/
│   ├── sdk/             # @subdns/sdk (TypeScript)
│   ├── sdk-python/      # Python SDK
│   └── sdk-go/          # Go SDK
├── data/migrations/     # PostgreSQL migrations (001-020)
├── supabase/            # Supabase migrations & config
├── docs/tutorials/      # Guides & tutorials
├── scripts/             # E2E, billing, notification & security regression tests
└── src/
    ├── app/             # Pages & REST API route handlers
    ├── components/      # UI, dashboard, docs & admin components
    └── lib/             # Cloudflare, auth, billing, SSRF & limit helpers
```

---

## Contributing & License

Contributions, bug reports, and feature ideas are welcome — check [open issues](https://github.com/prince-m2hgamerz/subdns/issues) (including [`good first issue`](https://github.com/prince-m2hgamerz/subdns/labels/good%20first%20issue)) and [CONTRIBUTING.md](CONTRIBUTING.md).

[MIT](LICENSE) © 2026 [m2hio](https://github.com/prince-m2hgamerz)
