"use client";

import { useState } from "react";
import Link from "next/link";
import { ShieldAlert, CheckCircle, ArrowRight } from "lucide-react";
import { Navbar } from "@/components/landing/navbar";
import { Footer } from "@/components/landing/footer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const CATEGORIES = [
  { value: "PHISHING", label: "Phishing / Credential Harvesting" },
  { value: "MALWARE", label: "Malware / Payload Forwarder" },
  { value: "SCAM", label: "Fraud / Impersonation" },
  { value: "SPAM", label: "Spam / Unsolicited Bulk Mail" },
  { value: "COPYRIGHT", label: "DMCA / Copyright Infringement" },
  { value: "OTHER", label: "Other AUP Violation" },
];

export default function PublicAbuseReportPage() {
  const [domain, setDomain] = useState("");
  const [category, setCategory] = useState("PHISHING");
  const [reporterEmail, setReporterEmail] = useState("");
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [reportId, setReportId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/abuse-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domain,
          category,
          reporterEmail: reporterEmail.trim() || undefined,
          details,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || `Submission failed (${res.status})`);
        return;
      }
      setReportId(data.reportId || "submitted");
    } catch {
      setError("Network error while submitting abuse report.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Navbar />
      <main className="flex-1 pt-14">
        <section className="section-pad">
          <div className="container-marketing">
            {reportId ? (
              <div className="mx-auto max-w-md rounded-3xl border border-border bg-surface p-8 text-center">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-success-muted text-success">
                  <CheckCircle className="h-6 w-6" />
                </div>
                <h1 className="text-2xl font-medium tracking-tight text-foreground">
                  Abuse Report Received
                </h1>
                <p className="mt-2 font-mono text-xs text-muted-foreground">
                  Reference ID: {reportId}
                </p>
                <p className="mt-3 text-sm text-muted-foreground">
                  Our Trust &amp; Safety team will review the reported domain promptly and take action where required.
                </p>
                <div className="mt-6 flex justify-center gap-3">
                  <Link href="/">
                    <Button variant="primary" size="lg">
                      Back to Home <ArrowRight className="h-4 w-4" />
                    </Button>
                  </Link>
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-xl space-y-6">
                <div className="space-y-3 text-center">
                  <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-border bg-surface-subtle px-3 py-1 text-xs font-medium text-muted-foreground">
                    <ShieldAlert className="h-3.5 w-3.5 text-danger" />
                    No Login Required
                  </div>
                  <h1 className="text-3xl font-medium tracking-tight text-foreground sm:text-4xl">
                    Report DNS &amp; Subdomain Abuse
                  </h1>
                  <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
                    Report phishing pages, malware forwarders, spam, or AUP violations hosted on any SubDNS subdomain.
                  </p>
                </div>

                <form
                  onSubmit={handleSubmit}
                  className="space-y-4 rounded-3xl border border-border bg-surface p-6 sm:p-8"
                >
                  {error && (
                    <div className="rounded-2xl bg-danger-muted px-4 py-3 text-sm text-danger">
                      {error}
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="abuse-domain">Suspicious Hostname or URL</Label>
                    <Input
                      id="abuse-domain"
                      placeholder="https://bad-site.m2hio.in or bad-site.m2hio.in"
                      value={domain}
                      onChange={(e) => setDomain(e.target.value)}
                      required
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="abuse-category">Abuse Category</Label>
                    <select
                      id="abuse-category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="flex h-10 w-full rounded-xl border border-border-strong bg-input px-3.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="abuse-details">Evidence &amp; Description</Label>
                    <textarea
                      id="abuse-details"
                      rows={4}
                      placeholder="Describe the phishing page, malware behavior, or include URL paths/headers..."
                      value={details}
                      onChange={(e) => setDetails(e.target.value)}
                      required
                      minLength={10}
                      className="flex w-full rounded-xl border border-border-strong bg-input px-3.5 py-2.5 text-sm text-foreground placeholder:text-subtle-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="abuse-email">Contact Email (optional)</Label>
                    <Input
                      id="abuse-email"
                      type="email"
                      placeholder="security-team@example.org"
                      value={reporterEmail}
                      onChange={(e) => setReporterEmail(e.target.value)}
                    />
                  </div>

                  <Button type="submit" variant="primary" size="lg" className="w-full" disabled={submitting}>
                    {submitting ? "Submitting Report..." : "Submit Abuse Report"}
                  </Button>
                </form>
              </div>
            )}
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
