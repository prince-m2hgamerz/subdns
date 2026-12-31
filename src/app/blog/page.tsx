import type { Metadata } from "next";
import { Navbar } from "@/components/landing/navbar";
import { Footer } from "@/components/landing/footer";
import { EmailCapture } from "@/components/landing/email-capture";
import { AdUnit } from "@/components/ad-unit";
import { posts } from "@/lib/blog";
import { Reveal } from "@/components/motion/reveal";
import { BlogIndexClient } from "@/components/blog/blog-index-client";

export const metadata: Metadata = {
  title: "Blog — SubDNS",
  description:
    "News, guides, and engineering updates from the SubDNS team. Learn about DNS management, Cloudflare edge, CLI automation, and security.",
};

export default function BlogPage() {
  const sorted = [...posts].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  );

  return (
    <div className="min-h-screen bg-transparent text-foreground">
      <Navbar />
      <main>
        <section className="section-pad pb-8 sm:pb-12">
          <div className="container-marketing">
            <Reveal className="mx-auto max-w-2xl text-center">
              <span className="inline-flex items-center rounded-full border border-[#bbe2ff] bg-white/85 px-3 py-1 text-xs font-medium text-[#1b4999]">
                Engineering &amp; Guides
              </span>
              <h1 className="display-xl mt-4 text-foreground">SubDNS Blog</h1>
              <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
                Deep dives on DNS architecture, Cloudflare edge routing, CLI workflows,
                security hardening, and SubDNS product releases.
              </p>
            </Reveal>
          </div>
        </section>

        <section className="border-t border-border/80 py-10 sm:py-14 lg:py-16">
          <div className="container-marketing space-y-8">
            <BlogIndexClient posts={sorted} />
            <div className="mx-auto max-w-4xl pt-4">
              <AdUnit slot="1234567890" />
            </div>
          </div>
        </section>

        <EmailCapture />
      </main>
      <Footer />
    </div>
  );
}
