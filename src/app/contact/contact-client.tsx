"use client";

import { useState } from "react";
import Link from "next/link";
import { Navbar } from "@/components/landing/navbar";
import { Footer } from "@/components/landing/footer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Send, CheckCircle, Mail, BookOpen, Clock, Ticket, ArrowRight } from "lucide-react";
import { FaqBrowser } from "@/components/support/faq-browser";
import { SUPPORT_CATEGORY_LABELS, type SupportCategory } from "@/lib/support";

export function ContactPage() {
  const [form, setForm] = useState({
    name: "",
    email: "",
    category: "GENERAL" as SupportCategory,
    subject: "",
    message: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [ticketResult, setTicketResult] = useState<{
    ticketId?: string | null;
    ticketNumber?: string | null;
  } | null>(null);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError("");

    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to send message");
      }

      setTicketResult({
        ticketId: data.ticketId || null,
        ticketNumber: data.ticketNumber || null,
      });
      setDone(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to send message");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Navbar />
      <main className="flex-1 pt-14">
        <section className="section-pad">
          <div className="container-marketing">
            {done ? (
              <div className="mx-auto max-w-md rounded-3xl border border-border bg-surface p-8 text-center">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-success-muted text-success">
                  <CheckCircle className="h-6 w-6" />
                </div>
                <h1 className="text-2xl font-medium tracking-tight text-foreground">Message sent</h1>
                {ticketResult?.ticketNumber && (
                  <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1 font-mono text-xs font-medium text-foreground">
                    <Ticket className="h-3.5 w-3.5 text-accent" />
                    {ticketResult.ticketNumber}
                  </div>
                )}
                <p className="mt-2 text-sm text-muted-foreground">
                  {ticketResult?.ticketNumber
                    ? "Your support ticket has been logged and a confirmation was emailed to you."
                    : "We'll get back to you as soon as possible."}
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  {ticketResult?.ticketId && (
                    <Link href={`/dashboard/support/${ticketResult.ticketId}`}>
                      <Button variant="primary" size="lg">
                        Track Ticket
                        <ArrowRight className="h-4 w-4" />
                      </Button>
                    </Link>
                  )}
                  <Link href="/">
                    <Button variant={ticketResult?.ticketId ? "outline" : "primary"} size="lg">
                      Back to Home
                    </Button>
                  </Link>
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-2xl">
                <div className="text-center">
                  <h1 className="display-xl text-foreground">Get in touch</h1>
                  <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
                    Need help configuring DNS records, reporting abuse, or evaluating Enterprise? We respond within one business day.
                  </p>
                </div>

                <div className="mt-10 grid gap-4 sm:grid-cols-3">
                  <div className="rounded-2xl border border-border bg-surface p-5 text-center">
                    <Mail className="mx-auto mb-2 h-5 w-5 text-muted-foreground" />
                    <span className="text-xs font-medium text-subtle-foreground">Email Support</span>
                    <p className="mt-1 text-sm font-medium text-foreground">subdns@m2hio.in</p>
                  </div>
                  <div className="rounded-2xl border border-border bg-surface p-5 text-center">
                    <BookOpen className="mx-auto mb-2 h-5 w-5 text-muted-foreground" />
                    <span className="text-xs font-medium text-subtle-foreground">Documentation</span>
                    <p className="mt-1 text-sm font-medium text-foreground">subdns.m2hio.in/docs</p>
                  </div>
                  <div className="rounded-2xl border border-border bg-surface p-5 text-center">
                    <Clock className="mx-auto mb-2 h-5 w-5 text-muted-foreground" />
                    <span className="text-xs font-medium text-subtle-foreground">Response Time</span>
                    <p className="mt-1 text-sm font-medium text-foreground">&lt; 24 hours</p>
                  </div>
                </div>

                <div className="mt-8 rounded-3xl border border-border bg-card p-6 sm:p-8 shadow-sm">
                  <h2 className="text-xl font-medium text-foreground">Send us a message</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Fill out the form below and our team will reply to your email.
                  </p>

                  <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="contact-name">Name</Label>
                        <Input
                          id="contact-name"
                          required
                          placeholder="Your name"
                          value={form.name}
                          onChange={(e) => setForm({ ...form, name: e.target.value })}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="contact-email">Email</Label>
                        <Input
                          id="contact-email"
                          required
                          type="email"
                          placeholder="you@example.com"
                          value={form.email}
                          onChange={(e) => setForm({ ...form, email: e.target.value })}
                        />
                      </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="contact-category">Topic</Label>
                        <select
                          id="contact-category"
                          value={form.category}
                          onChange={(e) =>
                            setForm({ ...form, category: e.target.value as SupportCategory })
                          }
                          className="flex h-10 w-full rounded-xl border border-border-strong bg-input px-3.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {(
                            Object.entries(SUPPORT_CATEGORY_LABELS) as [SupportCategory, string][]
                          ).map(([key, label]) => (
                            <option key={key} value={key}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="contact-subject">Subject</Label>
                        <Input
                          id="contact-subject"
                          required
                          placeholder="How can we help?"
                          value={form.subject}
                          onChange={(e) => setForm({ ...form, subject: e.target.value })}
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="contact-message">Message</Label>
                      <textarea
                        id="contact-message"
                        required
                        rows={5}
                        placeholder="Describe your question or issue..."
                        className="flex w-full rounded-xl border border-border-strong bg-input px-3.5 py-2.5 text-sm text-foreground placeholder:text-subtle-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50"
                        value={form.message}
                        onChange={(e) => setForm({ ...form, message: e.target.value })}
                      />
                    </div>

                    {error && (
                      <p className="rounded-xl bg-danger-muted px-3.5 py-2 text-sm text-danger">
                        {error}
                      </p>
                    )}

                    <Button type="submit" variant="primary" size="lg" className="w-full" disabled={submitting}>
                      <Send className="h-4 w-4" />
                      {submitting ? "Sending..." : "Send message"}
                    </Button>
                  </form>
                </div>
              </div>
            )}

            <div className="mx-auto mt-16 max-w-4xl border-t border-border pt-12">
              <FaqBrowser
                actionHref="/dashboard/support"
                actionLabel="Open Support Portal"
                onSelectCategory={(cat) => {
                  setForm((prev) => ({ ...prev, category: cat }));
                }}
              />
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
