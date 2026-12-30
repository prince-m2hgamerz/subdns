import type { ReactNode } from "react";
import { Navbar } from "@/components/landing/navbar";
import { Footer } from "@/components/landing/footer";
import { DocsSidebar, DocsMobileNav } from "@/components/docs/sidebar";
import { DocsToc, DocsMobileToc } from "@/components/docs/toc";
import { DocsPager } from "@/components/docs/pager";

export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navbar />
      <DocsMobileNav />
      <div className="mx-auto flex max-w-[1440px] gap-6 px-4 py-8 sm:px-6 lg:gap-10 lg:px-10 lg:py-12">
        <DocsSidebar />
        <main className="min-w-0 flex-1">
          <div
            id="docs-article-content"
            className="mx-auto min-w-0 max-w-3xl"
          >
            <DocsMobileToc />
            {children}
            <DocsPager />
          </div>
        </main>
        <DocsToc />
      </div>
      <Footer />
    </div>
  );
}
