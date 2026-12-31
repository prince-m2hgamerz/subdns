import type { Metadata } from "next";
import { Navbar } from "@/components/landing/navbar";
import { Footer } from "@/components/landing/footer";

export const metadata: Metadata = {
  title: "Changelog — SubDNS",
  description:
    "Track every SubDNS release, including new features, AI improvements, DNS capabilities, security enhancements, and platform updates.",
};

const releases = [
  {
    version: "v2.6.0",
    date: "December 2026",
    changes: [
      {
        type: "feature",
        text: "Bespoke 16:9 editorial cover artwork added to all blog posts alongside mobile TOC jump links, tag filtering, and search.",
      },
      {
        type: "feature",
        text: "Full transactional notification coverage via email, webhooks, and SMS for sign-ins, subdomain updates/deletions, DNS deletions, API key revocations, and renewal reminders.",
      },
      {
        type: "feature",
        text: "Admin Email System launched with individual & segmented bulk campaigns, branded templates, and delivery audit logs.",
      },
      {
        type: "feature",
        text: "@subdns/sdk v1.2.0 plus zero-dependency Python (packages/sdk-python) and Go (packages/sdk-go) client libraries with HMAC-SHA256 webhook verification.",
      },
      {
        type: "improvement",
        text: "SubDNS CLI v0.3.0 adds whoami, domains, update, dns list/update/propagation, webhooks test, --value alias, and SUBDNS_API_KEY env auth.",
      },
      {
        type: "fix",
        text: "Fixed admin self-plan updates returning 400 Bad Request, SDK /api route resolution, and webhook settings array normalization.",
      },
    ],
  },
  {
    version: "v2.4.0",
    date: "July 19, 2026",
    changes: [
      {
        type: "feature",
        text: "AI-powered RAG architecture — introduced Retrieval-Augmented Generation (RAG) to provide accurate, context-aware responses using project knowledge.",
      },
      {
        type: "feature",
        text: "Knowledge indexing pipeline — automatically crawls documentation, chunks content, generates embeddings, and stores searchable knowledge in Supabase.",
      },
      {
        type: "feature",
        text: "Semantic search powered by pgvector — instantly retrieve the most relevant knowledge using vector similarity search.",
      },
      {
        type: "feature",
        text: "AI orchestration engine — intelligently manages conversations, context retrieval, tool execution, and response generation.",
      },
      {
        type: "feature",
        text: "Tool execution framework — securely execute internal tools to retrieve user-specific account and platform information.",
      },
      {
        type: "feature",
        text: "Embedding generation service — supports both single and batch embedding generation for efficient knowledge indexing.",
      },
      {
        type: "feature",
        text: "Persistent conversation memory — conversations are stored and reused to provide better contextual responses.",
      },
      {
        type: "feature",
        text: "Subdomain knowledge index — dedicated vector knowledge base for DNS, subdomains, documentation, and platform resources.",
      },
      {
        type: "feature",
        text: "NVIDIA AI model support — centralized AI configuration with support for NVIDIA inference models and future multi-provider expansion.",
      },
      {
        type: "feature",
        text: "Structured AI prompt system — introduced modular prompt blocks and tool schemas for more reliable and deterministic AI responses.",
      },
      {
        type: "improvement",
        text: "Database architecture expanded with pgvector-powered semantic search, knowledge chunks, conversations, and optimized indexing.",
      },
      {
        type: "improvement",
        text: "Improved retrieval accuracy through optimized document chunking, embedding generation, and context ranking.",
      },
      {
        type: "improvement",
        text: "Enhanced AI response formatting with intelligent tool detection and structured output generation.",
      },
      {
        type: "fix",
        text: "Improved knowledge retrieval consistency and reduced irrelevant AI responses through refined search algorithms.",
      },
    ],
  },
  {
    version: "v2.3.0",
    date: "July 13, 2026",
    changes: [
      {
        type: "feature",
        text: "KYC verification — securely verify your identity with built-in KYC support and status tracking.",
      },
      {
        type: "feature",
        text: "User agreements — accept and manage Terms of Service, Privacy Policy, and future agreements in one place.",
      },
      {
        type: "feature",
        text: "Ownership certificates — generate beautifully designed, cryptographically signed PDF certificates for every subdomain.",
      },
      {
        type: "feature",
        text: "Certificate verification portal — publicly verify the authenticity of ownership certificates with a unique verification code.",
      },
      {
        type: "feature",
        text: "Delegated DNS — use your own nameservers with full delegation support for advanced DNS management.",
      },
      {
        type: "improvement",
        text: "Automatic nameserver validation ensures delegated DNS configurations follow DNS standards before activation.",
      },
      {
        type: "improvement",
        text: "Database architecture expanded with dedicated systems for KYC, certificates, agreements, and delegated DNS.",
      },
    ],
  },
  {
    version: "v2.2.0",
    date: "July 9, 2026",
    changes: [
      {
        type: "feature",
        text: "Uptime monitoring — track every subdomain with real-time checks and public badges.",
      },
      {
        type: "feature",
        text: "Custom domains — bring your own domain, verified with TXT records.",
      },
      {
        type: "feature",
        text: "Subscription plans with Cashfree payments — free tier plus Silver and Gold for power users.",
      },
      {
        type: "feature",
        text: "DNS analytics — query volumes, top records, and traffic patterns at a glance.",
      },
      {
        type: "feature",
        text: "Abuse detection system — heuristic and AI-powered scanning to keep the platform clean.",
      },
      {
        type: "feature",
        text: "Admin panel — full oversight with reserved subdomains, reports, and system controls.",
      },
    ],
  },
  {
    version: "v2.1.0",
    date: "July 2, 2026",
    changes: [
      {
        type: "feature",
        text: "CLI — manage your corner of the internet directly from the terminal.",
      },
      {
        type: "feature",
        text: "Live status page with real-time service monitoring.",
      },
      {
        type: "improvement",
        text: "DNS propagation now under 30 seconds for significantly faster updates.",
      },
      {
        type: "fix",
        text: "Improved reliability of rate limiting on bulk DNS operations.",
      },
    ],
  },
  {
    version: "v2.0.0",
    date: "June 15, 2026",
    changes: [
      {
        type: "feature",
        text: "Cloudflare proxy toggle — enable orange-cloud protection for every subdomain.",
      },
      {
        type: "feature",
        text: "API key management with granular permissions for every key.",
      },
      {
        type: "feature",
        text: "Webhooks — receive instant notifications whenever DNS records change.",
      },
      {
        type: "improvement",
        text: "Completely redesigned dashboard with faster, real-time updates.",
      },
    ],
  },
  {
    version: "v1.5.0",
    date: "May 20, 2026",
    changes: [
      {
        type: "feature",
        text: "SRV and CAA record support for advanced DNS configurations.",
      },
      {
        type: "feature",
        text: "Bulk DNS import and export for managing records at scale.",
      },
      {
        type: "improvement",
        text: "Faster search and smarter filtering across the dashboard.",
      },
    ],
  },
  {
    version: "v1.4.0",
    date: "April 10, 2026",
    changes: [
      {
        type: "feature",
        text: "Activity log — complete audit trail for every DNS change.",
      },
      {
        type: "improvement",
        text: "Near-instant subdomain availability checks.",
      },
      {
        type: "fix",
        text: "Improved TXT record validation, including SPF entries.",
      },
    ],
  },
  {
    version: "v1.3.0",
    date: "March 1, 2026",
    changes: [
      {
        type: "feature",
        text: "MX record support for email routing.",
      },
      {
        type: "improvement",
        text: "Faster dashboard loading and smoother user experience.",
      },
      {
        type: "fix",
        text: "More accurate TTL handling for proxied DNS records.",
      },
    ],
  },
  {
    version: "v1.2.0",
    date: "February 5, 2026",
    changes: [
      {
        type: "feature",
        text: "CNAME flattening for cleaner and more reliable DNS.",
      },
      {
        type: "feature",
        text: "Rate limit headers added to every API response.",
      },
      {
        type: "fix",
        text: "Subdomain deletion now safely removes all associated DNS records.",
      },
    ],
  },
];

const typeStyles: Record<string, string> = {
  feature: "bg-success-muted text-success",
  improvement: "bg-info-muted text-info",
  fix: "bg-warning-muted text-warning",
};

export default function ChangelogPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navbar />
      <main className="pt-14">
        <section className="section-pad">
          <div className="container-marketing">
            <div className="mx-auto max-w-3xl space-y-12">
              <div className="space-y-4">
                <h1 className="display-xl text-foreground">Changelog</h1>
                <p className="text-base leading-relaxed text-muted-foreground sm:text-lg">
                  Every release makes SubDNS faster, smarter, and more capable. From DNS improvements and platform features to AI-powered enhancements, every meaningful change is documented here.
                </p>
              </div>

              <div className="relative space-y-10 before:absolute before:left-3 before:top-2 before:h-[calc(100%-1rem)] before:w-px before:bg-border">
                {releases.map((release) => (
                  <div key={release.version} className="relative pl-10">
                    <div className="absolute left-1.5 top-2 h-3 w-3 rounded-full border-2 border-border-strong bg-background" />

                    <div className="flex flex-wrap items-baseline gap-3">
                      <h2 className="font-mono text-xl font-medium text-foreground">
                        {release.version}
                      </h2>
                      <span className="text-sm text-subtle-foreground">{release.date}</span>
                    </div>

                    <ul className="mt-4 space-y-2.5 rounded-2xl border border-border bg-surface p-5">
                      {release.changes.map((change, index) => (
                        <li key={index} className="flex items-start gap-3 text-sm">
                          <span
                            className={`mt-0.5 shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium capitalize ${typeStyles[change.type]}`}
                          >
                            {change.type}
                          </span>
                          <span className="leading-relaxed text-muted-foreground">
                            {change.text}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
