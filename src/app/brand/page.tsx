import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/landing/navbar";
import { Footer } from "@/components/landing/footer";
import { Logo } from "@/components/logo";
import { Palette, Type, Shapes } from "lucide-react";

export const metadata: Metadata = {
  title: "Brand Assets — SubDNS",
  description:
    "Download SubDNS brand assets including logos, icons, color palette, and typography guidelines for use in your projects and presentations.",
};

const logos = [
  { name: "SubDNS Logo — Light Canvas", desc: "Primary mark on light surfaces", darkBox: false },
  { name: "SubDNS Logo — Dark Canvas", desc: "Primary mark on dark surfaces", darkBox: true },
];

const colorTokens = [
  { name: "Canvas", value: "Light #FFFFFF / Dark #0B0D12", usage: "Primary page background", swatchClass: "bg-background" },
  { name: "Surface", value: "Light #F8F9FC / Dark #141824", usage: "Cards and content blocks", swatchClass: "bg-surface" },
  { name: "Primary Ink", value: "Light #121317 / Dark #F4F6FB", usage: "Headlines and primary pill CTAs", swatchClass: "bg-primary" },
  { name: "Accent", value: "Light #2563EB / Dark #5CC6FC", usage: "Interactive links and focus rings", swatchClass: "bg-accent" },
];

export default function BrandPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navbar />
      <main className="pt-14">
        <section className="section-pad">
          <div className="container-marketing">
            <div className="mx-auto max-w-2xl text-center">
              <h1 className="display-xl text-foreground">Brand Assets</h1>
              <p className="mt-5 text-base leading-relaxed text-muted-foreground sm:text-lg">
                Logos, color tokens, and typography guidelines for referencing SubDNS in your projects and integrations.
              </p>
            </div>
          </div>
        </section>

        <section className="section-pad border-t border-border">
          <div className="container-marketing">
            <div className="mx-auto max-w-3xl">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-surface text-foreground">
                  <Shapes className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-xl font-medium text-foreground">Marks &amp; Wordmark</h2>
                  <p className="text-sm text-muted-foreground">Official SubDNS lockups for light and dark surfaces.</p>
                </div>
              </div>

              <div className="mt-8 grid gap-5 sm:grid-cols-2">
                {logos.map((logo) => (
                  <div key={logo.name} className="rounded-3xl border border-border bg-surface p-6">
                    <div
                      className={`mb-4 flex h-24 items-center justify-center rounded-2xl border border-border ${
                        logo.darkBox ? "dark bg-background text-foreground" : "bg-card text-foreground"
                      }`}
                    >
                      <Logo className="pointer-events-none scale-125" />
                    </div>
                    <h3 className="text-sm font-medium text-foreground">{logo.name}</h3>
                    <p className="mt-1 text-xs text-muted-foreground">{logo.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="section-pad border-t border-border">
          <div className="container-marketing">
            <div className="mx-auto max-w-3xl">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-surface text-foreground">
                  <Palette className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-xl font-medium text-foreground">Color System</h2>
                  <p className="text-sm text-muted-foreground">Core semantic tokens used across light and dark modes.</p>
                </div>
              </div>

              <div className="mt-8 grid gap-5 sm:grid-cols-2">
                {colorTokens.map((c) => (
                  <div key={c.name} className="rounded-3xl border border-border bg-surface p-6">
                    <div className={`mb-4 h-12 rounded-2xl border border-border ${c.swatchClass}`} />
                    <h3 className="text-sm font-medium text-foreground">{c.name}</h3>
                    <p className="mt-0.5 font-mono text-xs text-muted-foreground">{c.value}</p>
                    <p className="mt-1 text-xs text-subtle-foreground">{c.usage}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="section-pad border-t border-border">
          <div className="container-marketing">
            <div className="mx-auto max-w-3xl">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-surface text-foreground">
                  <Type className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-xl font-medium text-foreground">Typography</h2>
                  <p className="text-sm text-muted-foreground">
                    SubDNS pairs DM Sans for editorial display and UI text with JetBrains Mono for technical labels and CLI examples.
                  </p>
                </div>
              </div>

              <div className="mt-8 rounded-3xl border border-border bg-surface p-7">
                <div className="space-y-6">
                  <div>
                    <p className="text-xs text-subtle-foreground">Display (DM Sans, 500)</p>
                    <p className="mt-1 text-5xl font-medium tracking-tight text-foreground">Aa</p>
                  </div>
                  <div>
                    <p className="text-xs text-subtle-foreground">Heading (DM Sans, 500)</p>
                    <p className="mt-1 text-2xl font-medium tracking-tight text-foreground">
                      Your home on the internet
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-subtle-foreground">Body (DM Sans, 400)</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Every developer deserves a free corner of the internet with full DNS control.
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-subtle-foreground">Mono (JetBrains Mono, 400)</p>
                    <p className="mt-1 font-mono text-sm text-foreground">
                      npx subdns claim my-project --cname app.vercel.app
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="section-pad border-t border-border">
          <div className="container-marketing">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="display-md text-foreground">Usage Guidelines</h2>
              <p className="mt-4 text-base leading-relaxed text-muted-foreground">
                You may use SubDNS brand assets to refer to our service in your own projects, articles, or integrations. Do not modify our marks, use them in a way that implies endorsement, or place them in misleading contexts.
              </p>
              <p className="mt-4 text-sm text-muted-foreground">
                Questions about brand usage?{" "}
                <Link href="/contact" className="font-medium text-foreground underline underline-offset-4 hover:opacity-80">
                  Contact us
                </Link>
                .
              </p>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
