import type { Metadata } from "next";
import { Navbar } from "@/components/landing/navbar";
import { Footer } from "@/components/landing/footer";

export const metadata: Metadata = {
  title: "Disclaimer — SubDNS",
  description: "Disclaimers and limitations of liability for SubDNS subdomain and DNS management services.",
};

export default function DisclaimerPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Navbar />
      <main className="flex-1 pt-14">
        <section className="section-pad">
          <div className="container-marketing">
            <div className="mx-auto max-w-3xl space-y-8">
              <div>
                <h1 className="display-lg text-foreground">Disclaimer</h1>
                <p className="mt-2 text-sm text-subtle-foreground">Last updated: July 7, 2026</p>
              </div>

              <section className="space-y-4">
                <h2 className="text-xl font-medium text-foreground">1. No Warranty</h2>
                <p className="leading-relaxed text-muted-foreground">
                  SubDNS is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo; without any warranty of any kind,
                  express or implied. We do not guarantee that the service will be uninterrupted, secure,
                  or error-free.
                </p>
              </section>

              <section className="space-y-4">
                <h2 className="text-xl font-medium text-foreground">2. DNS Propagation</h2>
                <p className="leading-relaxed text-muted-foreground">
                  Changes to DNS records may take time to propagate across the internet due to caching
                  by ISPs and recursive resolvers. SubDNS is not responsible for propagation delays or
                  the unavailability of subdomains during propagation.
                </p>
              </section>

              <section className="space-y-4">
                <h2 className="text-xl font-medium text-foreground">3. Third-Party Services</h2>
                <p className="leading-relaxed text-muted-foreground">
                  SubDNS integrates with Cloudflare for DNS resolution and edge routing. We are not
                  responsible for outages, data loss, or security incidents arising from third-party
                  infrastructure.
                </p>
              </section>

              <section className="space-y-4">
                <h2 className="text-xl font-medium text-foreground">4. User Content</h2>
                <p className="leading-relaxed text-muted-foreground">
                  Subdomains are managed by their respective owners. SubDNS does not monitor, endorse,
                  or assume liability for content hosted on user-registered subdomains.
                </p>
              </section>

              <section className="space-y-4">
                <h2 className="text-xl font-medium text-foreground">5. Limitation of Liability</h2>
                <p className="leading-relaxed text-muted-foreground">
                  To the maximum extent permitted by law, SubDNS shall not be liable for any indirect,
                  incidental, special, or consequential damages arising from your use of the service.
                </p>
              </section>

              <section className="space-y-4">
                <h2 className="text-xl font-medium text-foreground">6. Contact</h2>
                <p className="leading-relaxed text-muted-foreground">
                  For questions about this disclaimer, contact us at{" "}
                  <a href="mailto:support@m2hio.in" className="font-medium text-foreground underline underline-offset-4 hover:opacity-80">support@m2hio.in</a>.
                </p>
              </section>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
