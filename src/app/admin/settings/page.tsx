"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { LoadingState } from "@/components/ui/state";
import { useToast } from "@/components/ui/use-toast";

type Settings = {
  siteName: string;
  siteDescription: string;
  registrationOpen: boolean;
  defaultSubdomainLimit: number;
  maxSubdomainLength: number;
  cloudflareEmail: string;
  cloudflareZoneId: string;
  cloudflareConfigured: boolean;
  payment_mode: string;
  cashfreeConfigured: boolean;
  cashfreeTestConfigured: boolean;
  cashfreeAppId: string;
  cashfreeAppIdTest: string;
};

export default function AdminSettingsPage() {
  const { status: authStatus } = useSession();
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>({
    siteName: "",
    siteDescription: "",
    registrationOpen: true,
    defaultSubdomainLimit: 10,
    maxSubdomainLength: 50,
    cloudflareEmail: "",
    cloudflareZoneId: "",
    cloudflareConfigured: false,
    payment_mode: "test",
    cashfreeConfigured: false,
    cashfreeTestConfigured: false,
    cashfreeAppId: "",
    cashfreeAppIdTest: "",
  });

  useEffect(() => {
    if (authStatus === "unauthenticated") redirect("/auth/login");
    if (authStatus !== "authenticated") return;
    let active = true;

    fetch("/api/admin/settings")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed"))))
      .then((data) => {
        if (active) setSettings(data.settings);
      })
      .catch(() => {
        if (active) redirect("/auth/login");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authStatus]);

  const saveSetting = async (key: string, value: unknown) => {
    setSaving(key);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, value }),
      });
      if (!res.ok) throw new Error("Failed to save");
      toast({ title: "Saved", description: `${key} updated successfully.`, variant: "success" });
    } catch {
      toast({ title: "Error", description: "Failed to save setting.", variant: "destructive" });
    } finally {
      setSaving(null);
    }
  };

  if (authStatus === "loading" || loading) {
    return <LoadingState label="Loading application settings..." rows={4} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">Manage application settings</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">General Settings</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="site-name">Site Name</Label>
            <Input
              id="site-name"
              value={settings.siteName}
              onChange={(e) => setSettings((prev) => ({ ...prev, siteName: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="site-desc">Site Description</Label>
            <Input
              id="site-desc"
              value={settings.siteDescription}
              onChange={(e) => setSettings((prev) => ({ ...prev, siteDescription: e.target.value }))}
            />
          </div>
          <div className="flex justify-end">
            <Button
              variant="primary"
              size="sm"
              disabled={saving === "siteName"}
              onClick={() =>
                saveSetting("siteName", settings.siteName).then(() =>
                  saveSetting("siteDescription", settings.siteDescription),
                )
              }
            >
              {saving === "siteName" ? "Saving..." : "Save"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Registration</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <Label htmlFor="reg-open" className="cursor-pointer">
              Registration Open
            </Label>
            <Switch
              id="reg-open"
              checked={settings.registrationOpen}
              onCheckedChange={(next) => {
                setSettings((prev) => ({ ...prev, registrationOpen: next }));
                void saveSetting("registrationOpen", next);
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="default-limit">Default Subdomain Limit</Label>
            <Input
              id="default-limit"
              type="number"
              value={settings.defaultSubdomainLimit}
              onChange={(e) =>
                setSettings((prev) => ({
                  ...prev,
                  defaultSubdomainLimit: Number(e.target.value),
                }))
              }
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="max-len">Max Subdomain Length</Label>
            <Input
              id="max-len"
              type="number"
              value={settings.maxSubdomainLength}
              onChange={(e) =>
                setSettings((prev) => ({
                  ...prev,
                  maxSubdomainLength: Number(e.target.value),
                }))
              }
            />
          </div>
          <div className="flex justify-end">
            <Button
              variant="primary"
              size="sm"
              disabled={saving === "registration"}
              onClick={() => {
                void saveSetting("defaultSubdomainLimit", settings.defaultSubdomainLimit);
                void saveSetting("maxSubdomainLength", settings.maxSubdomainLength);
              }}
            >
              {saving === "registration" ? "Saving..." : "Save"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Cloudflare</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label>Cloudflare Email</Label>
            <div className="flex items-center gap-2">
              <Input value={settings.cloudflareEmail} readOnly className="opacity-60" />
              {settings.cloudflareConfigured && <Badge variant="success">Configured</Badge>}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Zone ID</Label>
            <div className="flex items-center gap-2">
              <Input value={settings.cloudflareZoneId} readOnly className="font-mono opacity-60" />
              {settings.cloudflareConfigured && <Badge variant="success">Configured</Badge>}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Cloudflare credentials are managed via environment variables and cannot be changed here.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Cashfree Payments</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <Label htmlFor="pay-mode" className="cursor-pointer">
              Production Payment Mode
            </Label>
            <Switch
              id="pay-mode"
              checked={settings.payment_mode === "prod"}
              onCheckedChange={(prod) => {
                const next = prod ? "prod" : "test";
                setSettings((prev) => ({ ...prev, payment_mode: next }));
                void saveSetting("payment_mode", next);
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Live App ID</Label>
            <div className="flex items-center gap-2">
              <Input value={settings.cashfreeAppId} readOnly className="font-mono opacity-60" />
              {settings.cashfreeConfigured && <Badge variant="success">Configured</Badge>}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Test App ID</Label>
            <div className="flex items-center gap-2">
              <Input value={settings.cashfreeAppIdTest} readOnly className="font-mono opacity-60" />
              {settings.cashfreeTestConfigured && <Badge variant="success">Configured</Badge>}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Payment mode switches between test and production. Cashfree API keys are managed via environment variables.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Reserved Names</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-4 text-sm text-muted-foreground">
            Manage reserved subdomain names that cannot be registered by users.
          </p>
          <Link href="/admin/reserved" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Manage Reserved Names
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
