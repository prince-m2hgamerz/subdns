import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/landing/navbar";
import { Footer } from "@/components/landing/footer";
import { EmailCapture } from "@/components/landing/email-capture";
import { AdUnit } from "@/components/ad-unit";
import { Calendar, ArrowRight } from "lucide-react";
import { posts } from "@/lib/blog";
import { Reveal } from "@/components/motion/reveal";

export const metadata: Metadata = {
  title: "Blog — SubDNS",
  description:
    "News, guides, and updates from the SubDNS team. Learn about DNS management, Cloudflare edge, CLI tips, and more.",
};

export default function BlogPage() {
  const sorted = [...posts].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navbar />
      <main className="pt-14">
        <section className="section-pad">
          <div className="container-marketing">
            <Reveal className="mx-auto max-w-2xl text-center">
              <h1 className="display-xl text-foreground">Blog</h1>
              <p className="mt-4 text-base text-muted-foreground sm:text-lg">
                News, guides, and engineering updates from the SubDNS team.
              </p>
            </Reveal>
          </div>
        </section>

        <section className="section-pad border-t border-border">
          <div className="container-marketing">
            <div className="mx-auto max-w-3xl space-y-6">
              <AdUnit slot="1234567890" />
              {sorted.map((post) => (
                <article
                  key={post.slug}
                  className="agy-frosted-card rounded-3xl p-6 transition-all duration-200 hover:-translate-y-0.5 sm:p-8"
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5 font-mono text-subtle-foreground">
                      <Calendar className="h-3.5 w-3.5" />
                      <time dateTime={post.date}>{post.date}</time>
                    </span>
                    {post.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] font-medium text-foreground"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                  <h2 className="mt-3 text-xl font-medium tracking-tight text-foreground sm:text-2xl">
                    <Link href={`/blog/${post.slug}`} className="hover:opacity-80">
                      {post.title}
                    </Link>
                  </h2>
                  <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground sm:text-base">
                    {post.excerpt}
                  </p>
                  <Link
                    href={`/blog/${post.slug}`}
                    className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-foreground transition-opacity hover:opacity-75"
                  >
                    Read article <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </article>
              ))}
            </div>
          </div>
        </section>

        <EmailCapture />
      </main>
      <Footer />
    </div>
  );
}
