import type { Metadata } from "next";
import localFont from "next/font/local";
import { Providers } from "@/components/providers";
import { SmoothScroll } from "@/components/smooth-scroll";
import { NavProgressBar } from "@/components/motion/reveal";
import { safeJsonLd } from "@/lib/utils";
import "./globals.css";

const dmSans = localFont({
  src: "./fonts/dm-sans-latin.woff2",
  weight: "100 1000",
  style: "normal",
  variable: "--font-dm-sans",
  display: "swap",
});

const jetbrainsMono = localFont({
  src: "./fonts/jetbrains-mono-latin.woff2",
  weight: "100 800",
  style: "normal",
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "SubDNS — Free Subdomains for Developers",
    template: "%s — SubDNS",
  },
  description:
    "Claim your free subdomain on m2hio.in instantly. Manage DNS records, enable Cloudflare proxy, and deploy your projects in seconds.",
  keywords: ["subdomain", "dns", "cloudflare", "free subdomain", "m2hio", "developer tools"],
  authors: [{ name: "SubDNS" }],
  metadataBase: new URL("https://subdns.m2hio.in"),
  alternates: {
    canonical: "https://subdns.m2hio.in",
  },
  openGraph: {
    title: "SubDNS — Free Subdomains for Developers",
    description: "Claim your free subdomain on m2hio.in instantly.",
    url: "https://subdns.m2hio.in",
    siteName: "SubDNS",
    type: "website",
    locale: "en_US",
    images: [
      {
        url: "/og-image.svg",
        width: 1200,
        height: 630,
        alt: "SubDNS — Free Subdomains for Developers",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "SubDNS — Free Subdomains for Developers",
    description: "Claim your free subdomain on m2hio.in instantly.",
    images: ["/og-image.svg"],
  },
  icons: {
    icon: "/icon",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        name: "SubDNS",
        url: "https://subdns.m2hio.in",
        description: "Free subdomains for developers on m2hio.in",
      },
      {
        "@type": "WebSite",
        name: "SubDNS",
        url: "https://subdns.m2hio.in",
        description: "Free subdomains for developers — instant DNS, Cloudflare proxy, and CLI automation.",
      },
      {
        "@type": "SoftwareApplication",
        name: "SubDNS CLI",
        url: "https://subdns.m2hio.in",
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Cross-platform",
        offers: { "@type": "Offer", price: "0" },
      },
    ],
  };

  return (
    <html lang="en">
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{document.documentElement.classList.remove("dark");localStorage.removeItem("subdns-theme");}catch(e){}})();`,
          }}
        />
      </head>
      <body className={`${dmSans.variable} ${jetbrainsMono.variable} font-sans antialiased`}>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
        />
        <Providers>
          <NavProgressBar />
          <SmoothScroll>
            {children}
          </SmoothScroll>
        </Providers>
      </body>
    </html>
  );
}
