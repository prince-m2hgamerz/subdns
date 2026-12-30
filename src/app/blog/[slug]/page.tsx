import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Navbar } from "@/components/landing/navbar";
import { Footer } from "@/components/landing/footer";
import { EmailCapture } from "@/components/landing/email-capture";
import { AdUnit } from "@/components/ad-unit";
import { posts, siteUrl } from "@/lib/blog";
import { safeJsonLd } from "@/lib/utils";
import { Calendar, ArrowLeft } from "lucide-react";

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  return posts.map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const post = posts.find((p) => p.slug === slug);
  if (!post) return {};

  return {
    title: `${post.title} — SubDNS`,
    description: post.excerpt,
    openGraph: {
      title: post.title,
      description: post.excerpt,
      type: "article",
      publishedTime: post.date,
      tags: post.tags,
      url: `${siteUrl}/blog/${post.slug}`,
    },
    twitter: {
      card: "summary_large_image",
      title: post.title,
      description: post.excerpt,
    },
  };
}

export default async function BlogPostPage({ params }: Props) {
  const { slug } = await params;
  const post = posts.find((p) => p.slug === slug);
  if (!post) notFound();

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.excerpt,
    datePublished: post.date,
    author: { "@type": "Person", name: post.author },
    publisher: { "@type": "Organization", name: "SubDNS" },
    url: `${siteUrl}/blog/${post.slug}`,
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <Navbar />
      <main className="pt-14">
        <article className="section-pad">
          <div className="container-marketing">
            <div className="mx-auto max-w-3xl">
              <Link
                href="/blog"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to blog
              </Link>

              <div className="mt-6 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 font-mono text-subtle-foreground">
                  <Calendar className="h-3.5 w-3.5" />
                  <time dateTime={post.date}>{post.date}</time>
                </span>
                {post.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-[11px] font-medium text-foreground"
                  >
                    {tag}
                  </span>
                ))}
              </div>

              <h1 className="display-md mt-4 text-foreground">{post.title}</h1>
              <p className="mt-3 text-base text-muted-foreground">{post.excerpt}</p>

              <div className="prose prose-neutral mt-10 max-w-none prose-headings:font-medium prose-headings:tracking-tight prose-pre:rounded-2xl prose-pre:border prose-pre:border-border prose-pre:bg-surface prose-pre:text-foreground prose-code:font-mono">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{post.content}</ReactMarkdown>
              </div>
            </div>
          </div>
        </article>

        <section className="section-pad border-t border-border">
          <div className="container-marketing">
            <div className="mx-auto max-w-3xl">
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
