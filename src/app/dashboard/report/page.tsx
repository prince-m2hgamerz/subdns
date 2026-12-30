"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LoadingState } from "@/components/ui/state";
import { Bug, CheckCircle } from "lucide-react";

const reportTypes = [
  { value: "BUG", label: "Bug Report" },
  { value: "FEATURE_REQUEST", label: "Feature Request" },
  { value: "ISSUE", label: "Issue" },
  { value: "OTHER", label: "Other" },
];

export default function ReportPage() {
  const { status: authStatus } = useSession();

  const [form, setForm] = useState({ type: "ISSUE", subject: "", description: "" });
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  if (authStatus === "unauthenticated") redirect("/auth/login");

  if (authStatus === "loading") {
    return <LoadingState label="Loading report form..." rows={4} />;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError("");

    try {
      const res = await fetch("/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to submit report");
      }

      setDone(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to submit report");
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <Card className="mx-auto max-w-lg text-center">
        <CardContent className="pt-10 pb-8">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-success-muted text-success">
            <CheckCircle className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-medium text-foreground">Report submitted</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Thank you for your feedback. Our team will review it.
          </p>
          <Button
            variant="primary"
            className="mt-6"
            onClick={() => {
              setDone(false);
              setForm({ type: "ISSUE", subject: "", description: "" });
            }}
          >
            Submit another
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight text-foreground">Report an Issue</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Found a bug or have a suggestion? Let us know.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Bug className="h-4 w-4" />
            New Report
          </CardTitle>
          <CardDescription>Describe the issue or feature request in detail.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="report-type">Type</Label>
              <select
                id="report-type"
                className="flex h-10 w-full rounded-xl border border-border-strong bg-input px-3.5 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
              >
                {reportTypes.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="report-subject">Subject</Label>
              <Input
                id="report-subject"
                required
                placeholder="Brief summary of the issue"
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="report-desc">Description</Label>
              <textarea
                id="report-desc"
                required
                rows={6}
                placeholder="Describe the issue in detail, including steps to reproduce if applicable..."
                className="flex w-full rounded-xl border border-border-strong bg-input px-3.5 py-2.5 text-sm text-foreground placeholder:text-subtle-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>

            {error && (
              <p className="rounded-xl bg-danger-muted px-3.5 py-2 text-sm text-danger">{error}</p>
            )}

            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? "Submitting..." : "Submit Report"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
