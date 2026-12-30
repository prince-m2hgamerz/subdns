import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Cookie Policy — SubDNS",
  description: "How SubDNS uses cookies and similar tracking technologies.",
};

export default function CookiesPage() {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="display-lg text-foreground">Cookie Policy</h1>
        <p className="mt-2 text-sm text-subtle-foreground">Last updated: July 4, 2026</p>
      </div>

      <section className="space-y-4">
        <h2 className="text-xl font-medium text-foreground">1. What Are Cookies</h2>
        <p className="leading-relaxed text-muted-foreground">
          Cookies are small text files stored on your device by your web browser. They help websites remember your preferences, authenticate your session, and improve your overall experience. Cookies can be &ldquo;session&rdquo; cookies (deleted when you close your browser) or &ldquo;persistent&rdquo; cookies (remain until they expire or are deleted). We also use local storage and similar client-side storage technologies for certain functionality.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-medium text-foreground">2. Cookies We Use</h2>
        <p className="leading-relaxed text-muted-foreground">
          We use only essential cookies required for authentication, security, and basic functionality. No tracking, advertising, or analytics cookies are used unless you explicitly consent.
        </p>
        <div className="overflow-x-auto rounded-2xl border border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-surface">
                <th className="px-4 py-3 text-left font-medium text-foreground">Cookie</th>
                <th className="px-4 py-3 text-left font-medium text-foreground">Purpose</th>
                <th className="px-4 py-3 text-left font-medium text-foreground">Duration</th>
              </tr>
            </thead>
            <tbody className="bg-card">
              <tr className="border-b border-border">
                <td className="px-4 py-3 font-mono text-xs text-foreground">next-auth.session-token</td>
                <td className="px-4 py-3 text-muted-foreground">Authentication session</td>
                <td className="px-4 py-3 text-muted-foreground">Session</td>
              </tr>
              <tr className="border-b border-border">
                <td className="px-4 py-3 font-mono text-xs text-foreground">next-auth.callback-url</td>
                <td className="px-4 py-3 text-muted-foreground">Redirect after login</td>
                <td className="px-4 py-3 text-muted-foreground">Session</td>
              </tr>
              <tr className="border-b border-border">
                <td className="px-4 py-3 font-mono text-xs text-foreground">next-auth.csrf-token</td>
                <td className="px-4 py-3 text-muted-foreground">CSRF protection</td>
                <td className="px-4 py-3 text-muted-foreground">Session</td>
              </tr>
              <tr className="border-b border-border">
                <td className="px-4 py-3 font-mono text-xs text-foreground">__Secure-next-auth.callback-url</td>
                <td className="px-4 py-3 text-muted-foreground">Secure redirect after login</td>
                <td className="px-4 py-3 text-muted-foreground">Session</td>
              </tr>
              <tr className="border-b border-border">
                <td className="px-4 py-3 font-mono text-xs text-foreground">__Host-next-auth.csrf-token</td>
                <td className="px-4 py-3 text-muted-foreground">CSRF protection (secure)</td>
                <td className="px-4 py-3 text-muted-foreground">Session</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-mono text-xs text-foreground">theme</td>
                <td className="px-4 py-3 text-muted-foreground">Dark/light mode preference</td>
                <td className="px-4 py-3 text-muted-foreground">1 year</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-medium text-foreground">3. Consent</h2>
        <p className="leading-relaxed text-muted-foreground">
          For strictly essential cookies (such as authentication tokens and CSRF tokens), consent is not required as they are necessary for the Service to function. For any non-essential cookies, we will request your consent through a cookie consent banner before placing them on your device. You can change your cookie preferences at any time through your browser settings.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-medium text-foreground">4. Managing Cookies</h2>
        <p className="leading-relaxed text-muted-foreground">
          Most browsers allow you to control cookies through their settings. You can typically find these settings in the &ldquo;Privacy&rdquo; or &ldquo;Security&rdquo; section of your browser. Blocking all cookies may prevent you from logging into the Service or using certain features. You can also delete existing cookies through your browser settings.
        </p>
        <p className="leading-relaxed text-muted-foreground">
          To manage cookies in your browser, refer to the help documentation for your specific browser. Most browsers support the following controls: viewing cookies stored on your device, deleting individual or all cookies, blocking cookies from specific sites, and blocking all third-party cookies. Blocking essential cookies will impact the functionality of the Service.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-medium text-foreground">5. Third-Party Cookies</h2>
        <p className="leading-relaxed text-muted-foreground">
          We do not use third-party tracking cookies or advertising cookies. Only essential cookies required for authentication and basic functionality are used, along with a single preference cookie for theme selection. We do not use analytics services that set cookies, social media pixels, or any other tracking technologies. Our payment processor may set their own cookies when you visit our billing pages. Please refer to their privacy policies for more information.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-medium text-foreground">6. Local Storage</h2>
        <p className="leading-relaxed text-muted-foreground">
          In addition to cookies, we may use browser local storage to cache certain preferences and reduce server requests. Local storage data is not automatically transmitted to us and is used primarily for client-side functionality. You can clear local storage through your browser settings without affecting cookie settings.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-medium text-foreground">7. Policy Updates</h2>
        <p className="leading-relaxed text-muted-foreground">
          We may update this Cookie Policy from time to time to reflect changes in the cookies we use or applicable regulations. If we make material changes, we will notify you by updating the &ldquo;Last updated&rdquo; date at the top of this page and may provide additional notice through the Service. We encourage you to review this policy periodically.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-medium text-foreground">8. Contact</h2>
        <p className="leading-relaxed text-muted-foreground">
          For questions about our cookie usage or this policy, contact us at{" "}
          <a href="mailto:support@m2hio.in" className="font-medium text-foreground underline underline-offset-4 hover:opacity-80">support@m2hio.in</a>.
        </p>
      </section>
    </div>
  );
}
