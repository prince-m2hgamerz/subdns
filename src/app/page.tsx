import { Navbar } from "@/components/landing/navbar";
import { Hero } from "@/components/landing/hero";
import { CapabilityWave } from "@/components/landing/capability-wave";
import { ProductShowcase } from "@/components/landing/product-showcase";
import { PlansSection } from "@/components/landing/plans-section";
import { LatestBlogs } from "@/components/landing/latest-blogs";
import { EmailCapture } from "@/components/landing/email-capture";
import { Footer } from "@/components/landing/footer";

export default function Home() {
  return (
    <div className="min-h-screen bg-transparent text-foreground">
      <Navbar />
      <main>
        <Hero />
        <CapabilityWave />
        <ProductShowcase />
        <PlansSection />
        <LatestBlogs />
        <EmailCapture />
      </main>
      <Footer />
    </div>
  );
}
