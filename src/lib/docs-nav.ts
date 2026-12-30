export interface DocNavItem {
  title: string;
  href: string;
  badge?: string;
}

export interface DocNavGroup {
  title: string;
  items: DocNavItem[];
}

export const DOCS_NAV_GROUPS: DocNavGroup[] = [
  {
    title: "Overview",
    items: [
      { title: "Introduction", href: "/docs" },
      { title: "Getting Started", href: "/docs/tutorials/getting-started", badge: "Start" },
      { title: "How SubDNS Works", href: "/docs/tutorials/how-subdns-works" },
      { title: "Platform Dashboard Guide", href: "/docs/tutorials/platform-guide" },
    ],
  },
  {
    title: "Developer Reference",
    items: [
      { title: "REST API Reference", href: "/docs/api", badge: "v1" },
      { title: "SubDNS CLI", href: "/docs/cli" },
      { title: "TypeScript SDK", href: "/docs/sdk" },
      { title: "CLI Workflows Guide", href: "/docs/tutorials/cli-guide" },
    ],
  },
  {
    title: "DNS & Edge Guides",
    items: [
      { title: "DNS Management", href: "/docs/tutorials/dns-management" },
      { title: "Record Types Deep Dive", href: "/docs/tutorials/dns-record-types-deep-dive" },
      { title: "Cloudflare Proxy & SSL", href: "/docs/tutorials/cloudflare-proxy-ssl-guide" },
      { title: "Propagation & TTL", href: "/docs/tutorials/dns-propagation-ttl" },
      { title: "DNSSEC Explained", href: "/docs/tutorials/dnssec-explained" },
      { title: "Subdomain Use Cases", href: "/docs/tutorials/subdomain-use-cases" },
      { title: "Troubleshooting DNS", href: "/docs/tutorials/troubleshooting-dns-issues" },
    ],
  },
];

export const FLAT_DOCS_NAV: DocNavItem[] = DOCS_NAV_GROUPS.flatMap((g) => g.items);

export function getPrevNextDoc(pathname: string): {
  prev: DocNavItem | null;
  next: DocNavItem | null;
} {
  const clean = pathname.replace(/\/$/, "") || "/docs";
  const idx = FLAT_DOCS_NAV.findIndex((item) => item.href === clean);
  if (idx === -1) {
    return { prev: null, next: FLAT_DOCS_NAV[1] ?? null };
  }
  return {
    prev: idx > 0 ? FLAT_DOCS_NAV[idx - 1] : null,
    next: idx < FLAT_DOCS_NAV.length - 1 ? FLAT_DOCS_NAV[idx + 1] : null,
  };
}
