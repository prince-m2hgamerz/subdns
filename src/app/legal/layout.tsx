import type { ReactNode } from "react";
import { Navbar } from "@/components/landing/navbar";
import { Footer } from "@/components/landing/footer";

export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Navbar />
      <main className="flex-1 pt-14">
        <section className="section-pad">
          <div className="container-marketing">
            <div className="mx-auto max-w-3xl">{children}</div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
