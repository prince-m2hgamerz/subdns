# SubDNS — Product Marketing Context

## Product Overview
SubDNS is a free subdomain management platform. Claim subdomains under `m2hio.in` with full DNS control, Cloudflare proxying, automatic SSL — no credit card required.

**URL:** https://subdns.m2hio.in  
**Tagline:** Your corner of the internet. Free forever.  
**Status:** Launched. Active development.

---

## Core Positioning

**One-liner:** *Free subdomains on m2hio.in with full DNS control, Cloudflare global edge, CLI & API access.*

**Elevator Pitch:** Every developer deserves a corner of the internet to call their own. SubDNS gives you free subdomains under m2hio.in — no credit card, no domain purchase, no Cloudflare access needed. Claim a subdomain, add it to your hosting provider (Vercel, Netlify, Railway, etc.), and you're live.

**Key Differentiators:**
- **Free forever** — no credit card, no time limit, no tricks
- **Developer-first** — CLI tool (`@subdns/cli`), TypeScript/Python/Go SDKs, and REST API + DDNS
- **Zero setup** — Cloudflare edge, automatic SSL, DDoS protection included
- **Multiple tiers** — Bronze (₹0) → Silver (₹49/mo) → Gold (₹149/mo)

---

## Ideal Customer Profile (ICP)

### Primary: Solo Developers & Indie Hackers
- Building side projects, MVPs, personal sites, or portfolio pages
- Don't want to pay for a domain until they know the project has traction
- Comfortable with CLI/API
- Deploy to Vercel, Netlify, Railway, GitHub Pages, Fly.io, etc.

### Secondary: Small Teams & Startups
- Need subdomains for staging/preview environments (e.g., `staging.project.m2hio.in`)
- Multiple devs needing quick, throwaway subdomains
- Need activity logs, webhooks, uptime monitoring, and custom domains

### Tertiary: Self-Hosters & Homelabs
- Dynamic DNS (`/api/ddns/update` and RFC `/api/nic/update`) for routers and cron jobs
- Isolated Cloudflare-backed DNS management without sharing root zone tokens

---

## Pricing

| Tier | Price | Subdomains | DNS Records | Key Features |
|------|-------|------------|-------------|--------------|
| Bronze | ₹0 | 5 | 50 | Cloudflare proxy, 3 API keys, REST API, 7-day logs |
| Silver | ₹49/mo | 25 | 250 | 10 API keys, Webhooks, Custom Domains (BYOD), Uptime Monitors, Delegated NS, PDF Ownership Certs |
| Gold | ₹149/mo | 100 | 1,000 | 50 API keys, 25 webhooks, 20 custom domains, 50 uptime monitors, Priority Support, 365-day logs |

---

## Current Marketing Footprint

### Content
- **Blog:** 5 posts (launch, CLI guide, Cloudflare architecture, API automation, security)
- **Docs:** API reference, CLI guide, getting started, platform guide
- **Brand page:** Logos, color palette, typography guidelines
- **Changelog:** Available
- **Status page:** Available

### Pages
- Landing page (hero + features + terminal demo + stats)
- /pricing (Free / Pro / Team)
- /features (detailed feature breakdown)
- /enterprise (SSO, audit logs, white-label, dedicated infra)
- /docs (documentation with API reference)
- /blog (5 posts)
- /brand (brand assets)
- /changelog, /security, /about, /contact, /status
- /demo (interactive demo)

### Channels
- GitHub repo (open source)
- No active social media presence detected
- No email list/nurture detected
- No referral/viral loop detected
- No paid ads detected

---

## Competitive Landscape

**Direct Competitors:**
- **freedns.afraid.org** — Free DNS, older UI, no Cloudflare
- **nip.io / sslip.io** — Wildcard DNS, no management UI
- **xip.io** — Similar to nip.io, dead project
- **Cloudflare DNS** — Powerful but requires owning a domain
- **Namecheap FreeDNS** — Limited, ad-supported

**Indirect:**
- **Vercel / Netlify preview domains** — Temporary, platform-locked
- **ngrok** — Tunneling, different use case
- **Local development tools** — Don't solve the "public URL" problem

**SubDNS Advantage:** Free, instant, Cloudflare-powered, developer tools (CLI + API), no lock-in, no domain ownership required.

---

## Messaging Framework

### Headline
*Your corner of the internet. Free forever.*

### Sub-headlines
- *Free subdomains on m2hio.in for every developer*
- *No credit card. No catch. Just your corner of the web.*
- *Ship faster. Claim your subdomain in seconds.*
- *From personal projects to production — your home on the internet.*

### Key Messages
1. **Zero cost:** No credit card, no hidden fees, no time limits
2. **Instant setup:** Claim a subdomain in seconds, not days
3. **Developer tools:** CLI, API, and dashboard — manage from anywhere
4. **Enterprise-grade:** Cloudflare edge, SSL, DDoS protection included
5. **Grow with you:** Free → Pro → Team → Enterprise, no migration needed

### Tone
Developer-friendly, direct, no fluff. "Just works" energy. Minimal hype, maximum utility.

---

## Skills Available for Marketing Execution

The `.agents/skills/` directory contains 59 installed skills covering:

- **Ads:** Google, Meta, LinkedIn, TikTok paid ad creative
- **Social:** Twitter/X, LinkedIn, Instagram, YouTube automation
- **Email:** Cold email, email sequences, newsletter
- **SEO:** Full stack (technical, on-page, content, GEO/AI search)
- **CRO:** Signup flow, onboarding, paywalls, popups
- **Analytics:** PostHog, Amplitude, Google Analytics automation
- **Referral:** Viral loops, referral programs
- **Content:** Blog writing, content clusters, video, brandkit
- **Community:** Community marketing
- **CRM:** HubSpot, Intercom, Salesforce automation
- **Launch:** Product launch strategy
- **Video:** Video marketing/content creation
