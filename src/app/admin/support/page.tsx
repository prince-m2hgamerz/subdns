"use client";

import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadingState } from "@/components/ui/state";

export default function AdminSupportPage() {
  const { status: authStatus } = useSession();

  if (authStatus === "unauthenticated") redirect("/auth/login");

  if (authStatus === "loading") {
    return <LoadingState label="Loading support module..." rows={3} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">Support</h1>
        <p className="mt-1 text-sm text-muted-foreground">Contact and support module</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Support Module</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-2xl border border-warning/30 bg-warning-muted p-4">
            <p className="text-sm font-medium text-warning">Support module is not yet active</p>
            <p className="mt-1 text-xs text-muted-foreground">
              The contact form and ticketing system are under development.
            </p>
          </div>
        </CardContent>
      </Card>

      <Card className="opacity-60">
        <CardHeader>
          <CardTitle className="text-base">Contact Form Preview</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label>Subject</Label>
            <Input placeholder="How can we help?" disabled />
          </div>
          <div className="space-y-1.5">
            <Label>Message</Label>
            <textarea
              disabled
              placeholder="Describe your issue..."
              className="flex h-24 w-full rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>
          <div className="flex justify-end">
            <Button variant="primary" disabled>
              Send Message
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Getting Help</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-muted-foreground">
            While the support module is being built, here are ways to get help:
          </p>
          <ul className="list-inside list-disc space-y-1.5 text-muted-foreground">
            <li>
              Check the{" "}
              <Link href="/docs" className="text-accent hover:underline">
                documentation
              </Link>{" "}
              for guides and FAQs.
            </li>
            <li>
              Report issues on the{" "}
              <a
                href="https://github.com/prince-m2hgamerz/subdns/issues"
                target="_blank"
                rel="noopener noreferrer"
                className="text-accent hover:underline"
              >
                GitHub repository
              </a>
              .
            </li>
            <li>Contact your administrator directly for urgent matters.</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
