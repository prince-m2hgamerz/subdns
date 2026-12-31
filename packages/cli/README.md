# @subdns/cli

Official CLI for [SubDNS](https://subdns.m2hio.in) — claim subdomains, manage DNS records, test webhooks, and inspect audit logs directly from your terminal.

Run `npm install -g @subdns/cli` or build locally from `cli/`. See `cli/README.md` or `https://subdns.m2hio.in/docs/cli` for full documentation.

## Quick Start

```bash
subdns login --key subdns_your_api_key
subdns create my-app --type CNAME --target edge.vercel-dns.com
subdns dns add my-app --type TXT --name _verify --value subdns-ok --ttl 300
subdns ls
```

## License

MIT
