"use client";

import { useState, useEffect } from "react";
import { useSession, signOut } from "next-auth/react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { LoadingState } from "@/components/ui/state";
import { PLANS, type PlanId } from "@/lib/plans";
import { Bell, Webhook, Check, Trash2, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";

export default function SettingsPage() {
  const { data: session, update } = useSession();
  const [nameInput, setNameInput] = useState<string | null>(null);
  const [emailInput, setEmailInput] = useState<string | null>(null);
  const [phoneInput, setPhoneInput] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [emailSaved, setEmailSaved] = useState(false);
  const [error, setError] = useState("");
  const [currentPlanId, setCurrentPlanId] = useState<PlanId | null>(null);
  const [planLoading, setPlanLoading] = useState(true);
  const [kycStatus, setKycStatus] = useState<string | null>(null);
  const [kycLoading, setKycLoading] = useState(true);

  const isPhoneUser = !!session?.user?.phone;
  const name = nameInput ?? session?.user?.name ?? "";
  const email = emailInput ?? session?.user?.email ?? "";
  const phone = phoneInput ?? session?.user?.phone ?? "";

  useEffect(() => {
    fetch("/api/user/plan")
      .then((r) => r.json())
      .then((d) => {
        if (d.plan) setCurrentPlanId(d.plan);
      })
      .finally(() => setPlanLoading(false));
  }, []);

  useEffect(() => {
    fetch("/api/user/kyc")
      .then((r) => r.json())
      .then((d) => {
        if (d.verification) setKycStatus(d.verification.verification_status);
      })
      .finally(() => setKycLoading(false));
  }, []);

  const currentPlan = currentPlanId ? PLANS[currentPlanId] : null;

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError("");

    try {
      const body: Record<string, string> = { name, phone };
      if (isPhoneUser && email !== session?.user?.email) {
        body.email = email;
      }

      const res = await fetch("/api/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        update();
        setSaved(true);
        setEmailSaved(true);
        setTimeout(() => {
          setSaved(false);
          setEmailSaved(false);
        }, 3000);
      } else {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "Something went wrong");
      }
    } catch {
      setError("Something went wrong");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">Manage your account settings, notifications, and plan.</p>
      </div>

      <nav aria-label="Settings sections" className="inline-flex flex-wrap gap-1 rounded-full bg-surface-subtle p-1 text-sm">
        <Link
          href="/dashboard/settings"
          className="flex items-center gap-2 rounded-full bg-card px-4 py-1.5 font-medium text-foreground shadow-xs"
        >
          Profile
        </Link>
        <Link
          href="/dashboard/settings/notifications"
          className="flex items-center gap-2 rounded-full px-4 py-1.5 text-muted-foreground transition-colors hover:text-foreground"
        >
          <Bell className="h-4 w-4" />
          Notifications
        </Link>
        <Link
          href="/dashboard/settings/webhooks"
          className="flex items-center gap-2 rounded-full px-4 py-1.5 text-muted-foreground transition-colors hover:text-foreground"
        >
          <Webhook className="h-4 w-4" />
          Webhooks
        </Link>
      </nav>

      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>Update your display name and contact details.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleUpdateProfile} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="settings-name">Name</Label>
              <Input
                id="settings-name"
                value={name}
                onChange={(e) => setNameInput(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="settings-phone">Phone Number</Label>
              <Input
                id="settings-phone"
                value={phone}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="+1234567890"
              />
              <p className="text-xs text-muted-foreground">Used for SMS notifications</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="settings-email">Email</Label>
              <Input
                id="settings-email"
                value={email}
                onChange={(e) => setEmailInput(e.target.value)}
                disabled={!isPhoneUser}
                className={!isPhoneUser ? "cursor-not-allowed opacity-60" : ""}
              />
              {isPhoneUser ? (
                <p className="text-xs text-muted-foreground">
                  {emailSaved ? "Email updated!" : "Set your email address to enable email notifications"}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">Email cannot be changed</p>
              )}
            </div>

            {error && <p className="text-sm text-danger">{error}</p>}

            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "Saving..." : saved ? "Saved!" : "Update Profile"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>KYC Verification</CardTitle>
        </CardHeader>
        <CardContent>
          {kycLoading ? (
            <LoadingState label="Checking verification status..." rows={1} />
          ) : kycStatus === "verified" ? (
            <div className="flex items-center gap-2">
              <Badge variant="success" className="gap-1.5">
                <Check className="h-3.5 w-3.5" /> Identity verified
              </Badge>
            </div>
          ) : kycStatus === "pending" ? (
            <div className="space-y-2">
              <Badge variant="warning">Pending Review</Badge>
              <p className="text-sm text-muted-foreground">
                Your KYC is under review. We&apos;ll notify you once it&apos;s approved.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">Complete identity verification to enable full access.</p>
              <Link href="/dashboard/subdomains/new" className={buttonVariants({ size: "sm" })}>
                Complete KYC
              </Link>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Current Plan</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {planLoading ? (
            <LoadingState label="Loading plan details..." rows={2} />
          ) : currentPlan ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-lg font-medium tracking-tight">{currentPlan.name}</p>
                  <p className="text-sm text-muted-foreground">{currentPlan.priceDisplay}/month</p>
                </div>
                <Badge variant="outline">{currentPlan.description}</Badge>
              </div>
              <ul className="space-y-1.5">
                {currentPlan.features.map((f) => (
                  <li key={f} className="flex items-start gap-2 text-sm">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              <div className="grid grid-cols-2 gap-3 rounded-xl bg-surface-subtle p-3.5 text-sm">
                <div>
                  <span className="text-xs text-muted-foreground">Subdomains</span>
                  <p className="font-medium tabular-nums">{currentPlan.maxSubdomains}</p>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">DNS Records</span>
                  <p className="font-medium tabular-nums">{currentPlan.maxDnsRecords}</p>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">API Keys</span>
                  <p className="font-medium tabular-nums">{currentPlan.maxApiKeys}</p>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">Log Retention</span>
                  <p className="font-medium tabular-nums">{currentPlan.activityRetentionDays} days</p>
                </div>
              </div>
              <div className="flex gap-2">
                <Link href="/dashboard/upgrade" className={buttonVariants({ variant: "primary", size: "sm" })}>
                  Upgrade Plan <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Could not load plan information.</p>
          )}
        </CardContent>
      </Card>

      <Card className="border-danger/30">
        <CardHeader>
          <CardTitle className="text-danger">Delete Account</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Permanently delete your account and all associated data. This action cannot be undone.
          </p>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive" size="sm">
                <Trash2 className="h-4 w-4" />
                Delete Account
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
                <AlertDialogDescription>
                  This will permanently delete your account, all subdomains, DNS records, API keys,
                  subscriptions, and uptime monitors. This action cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-danger text-primary-foreground hover:opacity-90"
                  onClick={async () => {
                    const res = await fetch("/api/user/account", { method: "DELETE" });
                    if (res.ok) {
                      await signOut({ callbackUrl: "/" });
                    }
                  }}
                >
                  Delete Everything
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </CardContent>
      </Card>
    </div>
  );
}
