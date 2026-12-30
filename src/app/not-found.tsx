import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/landing/navbar";
import { Footer } from "@/components/landing/footer";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "404 — Page Not Found",
  description: "The page you are looking for does not exist or has been moved.",
};

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="flex flex-1 items-center justify-center px-4 py-24">
        <div className="mx-auto max-w-md text-center">
          <p className="font-mono text-sm font-medium text-muted-foreground">404</p>
          <h1 className="display-md mt-3 text-foreground">Page not found</h1>
          <p className="mt-3 text-base text-muted-foreground">
            The page you are looking for does not exist or has been moved.
          </p>
          <div className="mt-8 flex items-center justify-center gap-3">
            <Link href="/">
              <Button variant="primary" size="lg">Back to Home</Button>
            </Link>
            <Link href="/docs">
              <Button variant="secondary" size="lg">Read the Docs</Button>
            </Link>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
