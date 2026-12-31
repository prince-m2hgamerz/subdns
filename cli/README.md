# @subdns/cli

Official CLI for [SubDNS](https://subdns.m2hio.in) — claim subdomains, manage DNS records, test webhooks, and inspect audit logs directly from your terminal.

## Install

```bash
npm install -g @subdns/cli
```

## Setup

```bash
subdns login --key subdns_your_api_key
subdns whoami
subdns domains
```

You can also authenticate in CI/CD via `SUBDNS_API_KEY` and override self-hosted endpoints with `SUBDNS_API_URL`.

Credentials are stored locally via `conf`.

## Commands

| Command | Description |
|---------|-------------|
| `login [--key] [--url]` | Authenticate with a `subdns_...` API key |
| `logout` | Remove saved API credentials |
| `whoami [--json]` | Show plan, default domain, and active session |
| `status [--json]` | Check auth status and platform health |
| `config [--set-url] [--set-domain]` | Inspect or update CLI configuration |
| `domains [--json]` | List active root domains |
| `create <name>` / `claim <name>` | Provision a subdomain |
| `list` / `ls [--json]` | List all claimed subdomains |
| `info <idOrName> [--json]` | Show subdomain and DNS records |
| `update <idOrName>` | Update target, type, proxy, or nameservers |
| `release <idOrName> [--yes]` | Delete a subdomain |
| `dns list <subIdOrName> [--json]` | List DNS records on a subdomain |
| `dns add <subIdOrName>` | Add an `A`, `AAAA`, `CNAME`, `TXT`, `MX`, `NS`, `SRV`, or `CAA` record |
| `dns update <recordId>` | Update record content, TTL, priority, or proxy |
| `dns rm <recordId> [--yes]` | Delete a DNS record |
| `dns propagation <recordId> --domain <fqdn>` | Check global DNS propagation |
| `webhooks list [--json]` | List webhooks |
| `webhooks test <webhookId>` | Send a signed `test.ping` webhook event |
| `logs [--limit] [--page] [--json]` | View account audit trail |

## Examples

```bash
subdns create my-app --type CNAME --target edge.vercel-dns.com
subdns ls --json
subdns dns add my-app --type TXT --name _verify --content subdns-ok --ttl 300
subdns dns update <recordId> --value updated-token --ttl 600
subdns logs --limit 10
```

## License

MIT
