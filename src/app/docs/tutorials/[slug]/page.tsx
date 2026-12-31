import { notFound } from "next/navigation";
import fs from "fs";
import path from "path";
import type { Metadata } from "next";
import type React from "react";
import ReactMarkdown from "react-markdown";
import type { Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import Link from "next/link";
import { ArrowLeft, Clock, Terminal } from "lucide-react";
import { CodeBlock } from "@/components/docs/code-block";
import { safeHref } from "@/lib/utils";

const tutorialsDir = path.join(process.cwd(), "docs", "tutorials");

const TUTORIAL_META: Record<
  string,
  { title: string; description: string; category: string }
> = {
  "getting-started": {
    title: "Getting Started",
    description:
      "Get started with SubDNS in minutes. Claim your free corner of the internet.",
    category: "Getting Started",
  },
  "how-subdns-works": {
    title: "How SubDNS Works",
    description:
      "Learn how SubDNS powers free developer subdomains with Cloudflare DNS and automated SSL.",
    category: "Architecture",
  },
  "platform-guide": {
    title: "Platform Dashboard Guide",
    description:
      "Step-by-step walkthrough of the SubDNS dashboard, API keys, webhooks, and billing.",
    category: "Dashboard",
  },
  "cli-guide": {
    title: "CLI Guide",
    description:
      "Master the SubDNS CLI for terminal DNS management and CI/CD automation.",
    category: "CLI",
  },
  "dns-management": {
    title: "DNS Management",
    description:
      "Manage A, AAAA, CNAME, MX, TXT, NS, SRV, and CAA records cleanly.",
    category: "DNS",
  },
  "dns-record-types-deep-dive": {
    title: "DNS Record Types Deep Dive",
    description:
      "Detailed examples and best practices for every DNS record type.",
    category: "DNS",
  },
  "cloudflare-proxy-ssl-guide": {
    title: "Cloudflare Proxy & SSL",
    description:
      "Understand orange-cloud proxying, SSL termination, caching, and edge security.",
    category: "Edge & SSL",
  },
  "dns-propagation-ttl": {
    title: "DNS Propagation & TTL",
    description:
      "How TTL values control DNS cache lifetimes and propagation speed worldwide.",
    category: "DNS",
  },
  "dnssec-explained": {
    title: "DNSSEC Explained",
    description:
      "Cryptographic DNS integrity and protection against cache poisoning.",
    category: "Security",
  },
  "subdomain-use-cases": {
    title: "Subdomain Use Cases",
    description:
      "Practical setups for staging servers, portfolios, homelabs, and APIs.",
    category: "Guides",
  },
  "troubleshooting-dns-issues": {
    title: "Troubleshooting DNS Issues",
    description:
      "Diagnose NXDOMAIN, propagation delays, SSL mismatches, and CNAME flattening.",
    category: "Troubleshooting",
  },
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const meta = TUTORIAL_META[slug];
  if (!meta) return { title: "Tutorial Not Found" };
  return {
    title: `${meta.title} — SubDNS Tutorials`,
    description: meta.description,
    alternates: {
      canonical: `https://subdns.m2hio.in/docs/tutorials/${slug}`,
    },
  };
}

export function generateStaticParams() {
  if (!fs.existsSync(tutorialsDir)) return [];
  return fs.readdirSync(tutorialsDir).map((file) => ({
    slug: file.replace(/\.md$/, ""),
  }));
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

function Heading({
  level,
  children,
  getUniqueId,
}: {
  level: number;
  children?: React.ReactNode;
  getUniqueId: (rawText: string) => string;
}) {
  const rawText = Array.isArray(children)
    ? children.map((c) => (typeof c === "string" ? c : "")).join("")
    : typeof children === "string"
      ? children
      : "";
  const id = getUniqueId(rawText);

  if (level === 1) {
    return (
      <h1
        id={id || undefined}
        className="mt-2 scroll-mt-24 text-3xl font-medium tracking-[-0.03em] text-foreground sm:text-4xl"
      >
        {children}
      </h1>
    );
  }
  if (level === 2) {
    return (
      <h2
        id={id || undefined}
        className="group mt-10 scroll-mt-24 border-b border-border/70 pb-2 text-xl font-medium tracking-tight text-foreground sm:text-2xl"
      >
        {id ? (
          <a href={`#${id}`} className="inline-flex items-center gap-2 hover:text-[#3186ff]">
            <span>{children}</span>
            <span className="text-sm font-normal text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">
              #
            </span>
          </a>
        ) : (
          children
        )}
      </h2>
    );
  }
  if (level === 3) {
    return (
      <h3
        id={id || undefined}
        className="group mt-7 scroll-mt-24 text-base font-medium tracking-tight text-foreground sm:text-lg"
      >
        {id ? (
          <a href={`#${id}`} className="inline-flex items-center gap-1.5 hover:text-[#3186ff]">
            <span>{children}</span>
            <span className="text-xs font-normal text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">
              #
            </span>
          </a>
        ) : (
          children
        )}
      </h3>
    );
  }
  return (
    <h4 className="mt-5 text-sm font-semibold text-foreground">{children}</h4>
  );
}

function createMarkdownComponents(): Components {
  const headingCounts = new Map<string, number>();
  const getUniqueId = (rawText: string) => {
    const base = slugifyHeading(rawText);
    if (!base) return "";
    const count = (headingCounts.get(base) ?? 0) + 1;
    headingCounts.set(base, count);
    return count === 1 ? base : `${base}-${count}`;
  };

  return {
    h1: ({ children }) => <Heading level={1} getUniqueId={getUniqueId}>{children}</Heading>,
    h2: ({ children }) => <Heading level={2} getUniqueId={getUniqueId}>{children}</Heading>,
    h3: ({ children }) => <Heading level={3} getUniqueId={getUniqueId}>{children}</Heading>,
    h4: ({ children }) => <Heading level={4} getUniqueId={getUniqueId}>{children}</Heading>,
  p: ({ children }) => (
    <p className="mt-4 text-[15px] leading-7 text-foreground/85">{children}</p>
  ),
  ul: ({ children }) => (
    <ul className="mt-4 list-disc space-y-2 pl-6 text-[15px] leading-7 text-foreground/85">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="mt-4 list-decimal space-y-2 pl-6 text-[15px] leading-7 text-foreground/85">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="pl-1">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-5 rounded-r-2xl border-l-2 border-[#3186ff] bg-surface/80 px-4 py-3 text-sm text-muted-foreground">
      {children}
    </blockquote>
  ),
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }) => {
    const match = /language-(\w+)/.exec(className || "");
    const raw = String(children).replace(/\n$/, "");
    if (match || raw.includes("\n")) {
      return <CodeBlock code={raw} language={match?.[1] || "text"} />;
    }
    return (
      <code className="rounded-md bg-secondary px-1.5 py-0.5 font-mono text-[0.875em] text-foreground">
        {children}
      </code>
    );
  },
  a: ({ href, children }) => {
    let url = href || "#";
    if (!/^https?:\/\//i.test(url) && !url.startsWith("#")) {
      url = url.replace(/\.md(#.*)?$/i, "$1");
      if (url.startsWith("./")) {
        url = `/docs/tutorials/${url.slice(2)}`;
      }
    }
    url = safeHref(url);
    const isInternal = url.startsWith("/") || url.startsWith("#");
    if (isInternal) {
      return (
        <Link href={url} className="font-medium text-[#3186ff] hover:underline">
          {children}
        </Link>
      );
    }
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-[#3186ff] hover:underline"
      >
        {children}
      </a>
    );
  },
  table: ({ children }) => (
    <div className="my-5 overflow-hidden rounded-2xl border border-border">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[460px] text-left text-sm">
          {children}
        </table>
      </div>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="border-b border-border bg-surface text-xs uppercase text-muted-foreground">
      {children}
    </thead>
  ),
  th: ({ children }) => <th className="px-4 py-3 font-medium">{children}</th>,
  td: ({ children }) => (
    <td className="border-t border-border/70 px-4 py-3 text-foreground/85">
      {children}
    </td>
  ),
  hr: () => <hr className="my-8 border-border" />,
};
}

export default async function TutorialPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const safeSlug = path.basename(slug);
  const filePath = path.join(tutorialsDir, `${safeSlug}.md`);

  if (!fs.existsSync(filePath)) {
    notFound();
  }

  const content = fs.readFileSync(filePath, "utf-8");
  const meta = TUTORIAL_META[safeSlug] ?? {
    title: safeSlug.replace(/-/g, " "),
    description: "",
    category: "Tutorial",
  };
  const wordCount = content.split(/\s+/).filter(Boolean).length;
  const readMinutes = Math.max(2, Math.ceil(wordCount / 200));

  return (
    <article className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/docs"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Documentation
        </Link>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1 rounded-full bg-[#bbe2ff]/55 px-2.5 py-0.5 font-medium text-[#1b4999]">
            <Terminal className="h-3 w-3" />
            {meta.category}
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3 w-3" />
            {readMinutes} min read
          </span>
        </div>
      </div>

      <div className="min-w-0">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={createMarkdownComponents()}
        >
          {content}
        </ReactMarkdown>
      </div>
    </article>
  );
}
