import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Navbar } from "@/components/landing/navbar";
import { Footer } from "@/components/landing/footer";
import { EmailCapture } from "@/components/landing/email-capture";
import { AdUnit } from "@/components/ad-unit";
import { getBlogCover, getReadMinutes, posts, siteUrl } from "@/lib/blog";
import { safeJsonLd } from "@/lib/utils";
import { ArrowLeft, ArrowRight, Calendar, Clock, List, User } from "lucide-react";

interface Props {
  params: Promise<{ slug: string }>;
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

function extractHeadings(markdown: string): Array<{ id: string; text: string }> {
  const headings: Array<{ id: string; text: string }> = [];
  for (const line of markdown.split("\n")) {
    const match = /^##\s+(.+)$/.exec(line.trim());
    if (match) {
      const text = match[1].trim();
      headings.push({ id: slugifyHeading(text), text });
    }
  }
  return headings;
}

export async function generateStaticParams() {
  return posts.map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const post = posts.find((p) => p.slug === slug);
  if (!post) return {};

  const coverUrl = `${siteUrl}${post.image ?? getBlogCover(post.slug)}`;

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
      images: [{ url: coverUrl, width: 1200, height: 675, alt: post.title }],
    },
    twitter: {
      card: "summary_large_image",
      title: post.title,
      description: post.excerpt,
      images: [coverUrl],
    },
  };
}

export default async function BlogPostPage({ params }: Props) {
  const { slug } = await params;
  const sorted = [...posts].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  );
  const currentIndex = sorted.findIndex((p) => p.slug === slug);
  if (currentIndex === -1) notFound();

  const post = sorted[currentIndex];
  const prevPost = sorted[currentIndex + 1] ?? null;
  const nextPost = sorted[currentIndex - 1] ?? null;
  const related = sorted
    .filter((p) => p.slug !== post.slug && p.tags.some((t) => post.tags.includes(t)))
    .slice(0, 3);

  const coverPath = post.image ?? getBlogCover(post.slug);
  const readMinutes = getReadMinutes(post.content);
  const headings = extractHeadings(post.content);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.excerpt,
    image: `${siteUrl}${coverPath}`,
    datePublished: post.date,
    author: { "@type": "Person", name: post.author },
    publisher: { "@type": "Organization", name: "SubDNS" },
    url: `${siteUrl}/blog/${post.slug}`,
  };

  return (
    <div className="min-h-screen bg-transparent text-foreground">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <Navbar />
      <main>
        <article className="py-10 sm:py-14 lg:py-18">
          <div className="container-marketing">
            {/* Article Header & Hero Cover */}
            <header className="mx-auto max-w-4xl">
              <Link
                href="/blog"
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-white/85 px-3.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to blog
              </Link>

              <div className="mt-6 flex flex-wrap items-center gap-2.5 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 font-mono text-subtle-foreground">
                  <Calendar className="h-3.5 w-3.5" />
                  <time dateTime={post.date}>{post.date}</time>
                </span>
                <span aria-hidden="true">&middot;</span>
                <span className="inline-flex items-center gap-1 text-subtle-foreground">
                  <Clock className="h-3.5 w-3.5" />
                  {readMinutes} min read
                </span>
                <span aria-hidden="true">&middot;</span>
                <span className="inline-flex items-center gap-1 text-subtle-foreground">
                  <User className="h-3.5 w-3.5" />
                  {post.author}
                </span>
              </div>

              <h1 className="display-md mt-4 text-balance text-foreground">
                {post.title}
              </h1>
              <p className="mt-3 text-base leading-relaxed text-muted-foreground sm:text-lg">
                {post.excerpt}
              </p>

              <div className="mt-4 flex flex-wrap gap-2">
                {post.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-border bg-white/85 px-3 py-1 text-xs font-medium text-foreground"
                  >
                    {tag}
                  </span>
                ))}
              </div>

              {/* Hero 16:9 Cover Image */}
              <div className="mt-8 overflow-hidden rounded-[20px] border border-border/80 bg-surface shadow-[0_24px_60px_-24px_rgba(15,23,58,0.2)] sm:rounded-[26px]">
                <div className="relative aspect-video w-full">
                  <Image
                    src={coverPath}
                    alt={post.title}
                    fill
                    priority
                    sizes="(max-width: 768px) 100vw, 896px"
                    className="object-cover"
                  />
                </div>
              </div>
            </header>

            {/* Body + Desktop Table of Contents */}
            <div className="mx-auto mt-10 grid max-w-5xl grid-cols-1 gap-10 xl:grid-cols-[minmax(0,1fr)_240px]">
              <div className="min-w-0">
                {headings.length > 0 && (
                  <nav
                    aria-label="Article sections"
                    className="agy-frosted-card mb-8 rounded-2xl p-4 xl:hidden"
                  >
                    <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      <List className="h-3.5 w-3.5 text-[#3186ff]" />
                      In this article
                    </p>
                    <ul className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {headings.map((h) => (
                        <li key={h.id}>
                          <a
                            href={`#${h.id}`}
                            className="block truncate rounded-lg px-2 py-1 text-xs text-muted-foreground hover:bg-surface hover:text-foreground"
                          >
                            {h.text}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </nav>
                )}

                <div className="agy-frosted-card rounded-[24px] p-6 sm:p-8 lg:p-10">
                  <div className="prose prose-neutral max-w-none prose-headings:scroll-mt-24 prose-headings:font-medium prose-headings:tracking-tight prose-a:text-[#3186ff] prose-a:no-underline hover:prose-a:underline prose-pre:overflow-x-auto prose-pre:rounded-2xl prose-pre:border prose-pre:border-border prose-pre:bg-[#0f173a] prose-pre:text-[#f4f6fb] prose-code:font-mono prose-code:text-[0.875em] prose-table:block prose-table:w-full prose-table:overflow-x-auto">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        h2: ({ children, ...props }) => {
                          const text = String(children);
                          return (
                            <h2 id={slugifyHeading(text)} {...props}>
                              {children}
                            </h2>
                          );
                        },
                        table: ({ children, ...props }) => (
                          <div className="my-5 overflow-x-auto rounded-xl border border-border">
                            <table className="my-0 w-full min-w-[440px] text-sm" {...props}>
                              {children}
                            </table>
                          </div>
                        ),
                      }}
                    >
                      {post.content}
                    </ReactMarkdown>
                  </div>
                </div>

                {/* Prev / Next Navigation */}
                {(prevPost || nextPost) && (
                  <nav
                    aria-label="Adjacent articles"
                    className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2"
                  >
                    {prevPost ? (
                      <Link
                        href={`/blog/${prevPost.slug}`}
                        className="agy-secondary-tile group rounded-2xl p-5"
                      >
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                          <ArrowLeft className="h-3.5 w-3.5" />
                          Older article
                        </span>
                        <p className="mt-1.5 line-clamp-2 text-sm font-medium text-foreground group-hover:text-[#3186ff]">
                          {prevPost.title}
                        </p>
                      </Link>
                    ) : (
                      <div className="hidden sm:block" />
                    )}

                    {nextPost && (
                      <Link
                        href={`/blog/${nextPost.slug}`}
                        className="agy-secondary-tile group rounded-2xl p-5 text-left sm:text-right"
                      >
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                          Newer article
                          <ArrowRight className="h-3.5 w-3.5" />
                        </span>
                        <p className="mt-1.5 line-clamp-2 text-sm font-medium text-foreground group-hover:text-[#3186ff]">
                          {nextPost.title}
                        </p>
                      </Link>
                    )}
                  </nav>
                )}
              </div>

              {/* Sticky Desktop Table of Contents */}
              {headings.length > 0 && (
                <aside className="hidden xl:block">
                  <div className="agy-frosted-card sticky top-24 rounded-2xl p-5">
                    <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      <List className="h-3.5 w-3.5 text-[#3186ff]" />
                      On this page
                    </p>
                    <ul className="mt-3 space-y-2 border-l border-border pl-3">
                      {headings.map((h) => (
                        <li key={h.id}>
                          <a
                            href={`#${h.id}`}
                            className="block text-xs leading-snug text-muted-foreground transition-colors hover:text-foreground"
                          >
                            {h.text}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                </aside>
              )}
            </div>
          </div>
        </article>

        {/* Related Articles */}
        {related.length > 0 && (
          <section
            aria-labelledby="related-articles-heading"
            className="border-t border-border/80 py-12 sm:py-16"
          >
            <div className="container-marketing">
              <div className="mx-auto max-w-5xl">
                <h2
                  id="related-articles-heading"
                  className="text-2xl font-medium tracking-tight text-foreground"
                >
                  Related articles
                </h2>
                <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  {related.map((item) => (
                    <article
                      key={item.slug}
                      className="agy-frosted-card group flex flex-col overflow-hidden rounded-2xl transition-transform hover:-translate-y-0.5"
                    >
                      <Link
                        href={`/blog/${item.slug}`}
                        className="relative block aspect-video w-full overflow-hidden border-b border-border/70 bg-surface"
                      >
                        <Image
                          src={item.image ?? getBlogCover(item.slug)}
                          alt={item.title}
                          fill
                          sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 320px"
                          className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                        />
                      </Link>
                      <div className="flex flex-1 flex-col justify-between p-4 sm:p-5">
                        <div>
                          <p className="text-[11px] font-mono text-subtle-foreground">
                            {item.date} &middot; {getReadMinutes(item.content)} min read
                          </p>
                          <h3 className="mt-1.5 text-base font-medium leading-snug text-foreground group-hover:text-[#3186ff]">
                            <Link href={`/blog/${item.slug}`}>{item.title}</Link>
                          </h3>
                        </div>
                        <Link
                          href={`/blog/${item.slug}`}
                          className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-foreground group-hover:text-[#3186ff]"
                        >
                          Read article
                          <ArrowRight className="h-3 w-3" />
                        </Link>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        <section className="border-t border-border/80 py-10">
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
