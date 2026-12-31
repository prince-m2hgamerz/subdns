"use client";

import { useEffect, useState, useCallback } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { LoadingState } from "@/components/ui/state";
import { useToast } from "@/components/ui/use-toast";
import { Pencil, Check, X, Plus, Trash2 } from "lucide-react";

type PlanConfig = {
  id: string;
  name: string;
  description: string;
  price: number;
  priceDisplay: string;
  features: string[];
  maxSubdomains: number;
  maxDnsRecords: number;
  maxApiKeys: number;
  maxWebhooks: number;
  maxCustomDomains: number;
  maxUptimeMonitors: number;
  activityRetentionDays: number;
  priority: number;
  isActive: boolean;
  dbId: string | null;
};

type PlanForm = {
  name: string;
  description: string;
  price: number;
  maxSubdomains: number;
  maxDnsRecords: number;
  maxApiKeys: number;
  maxWebhooks: number;
  maxCustomDomains: number;
  maxUptimeMonitors: number;
  activityRetentionDays: number;
  features: string[];
};

export default function AdminPlansPage() {
  const { status: authStatus } = useSession();
  const router = useRouter();
  const { toast } = useToast();
  const [plans, setPlans] = useState<PlanConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<PlanForm>({
    name: "",
    description: "",
    price: 0,
    maxSubdomains: 5,
    maxDnsRecords: 50,
    maxApiKeys: 3,
    maxWebhooks: 0,
    maxCustomDomains: 0,
    maxUptimeMonitors: 0,
    activityRetentionDays: 7,
    features: [],
  });

  const refreshPlans = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/plans");
      if (res.status === 403) {
        router.push("/auth/login");
        return;
      }
      if (!res.ok) throw new Error("Failed to fetch");
      const data = await res.json();
      setPlans(data.plans);
    } catch {
      toast({
        title: "Error",
        description: "Failed to load plan configurations.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [router, toast]);

  useEffect(() => {
    if (authStatus === "unauthenticated") {
      router.push("/auth/login");
      return;
    }
    if (authStatus !== "authenticated") return;
    let active = true;

    fetch("/api/admin/plans")
      .then(async (res) => {
        if (res.status === 403) {
          router.push("/auth/login");
          return null;
        }
        if (!res.ok) throw new Error("Failed to fetch");
        return res.json();
      })
      .then((data) => {
        if (active && data) setPlans(data.plans);
      })
      .catch(() => {
        if (active) {
          toast({
            title: "Error",
            description: "Failed to load plan configurations.",
            variant: "destructive",
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authStatus, router, toast]);

  const startEdit = (plan: PlanConfig) => {
    setEditingId(plan.id);
    setForm({
      name: plan.name,
      description: plan.description,
      price: plan.price,
      maxSubdomains: plan.maxSubdomains,
      maxDnsRecords: plan.maxDnsRecords,
      maxApiKeys: plan.maxApiKeys,
      maxWebhooks: plan.maxWebhooks,
      maxCustomDomains: plan.maxCustomDomains,
      maxUptimeMonitors: plan.maxUptimeMonitors,
      activityRetentionDays: plan.activityRetentionDays,
      features: [...plan.features],
    });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setForm({
      name: "",
      description: "",
      price: 0,
      maxSubdomains: 5,
      maxDnsRecords: 50,
      maxApiKeys: 3,
      maxWebhooks: 0,
      maxCustomDomains: 0,
      maxUptimeMonitors: 0,
      activityRetentionDays: 7,
      features: [],
    });
  };

  const addFeature = () => {
    setForm((prev) => ({ ...prev, features: [...prev.features, ""] }));
  };

  const removeFeature = (idx: number) => {
    setForm((prev) => ({
      ...prev,
      features: prev.features.filter((_, i) => i !== idx),
    }));
  };

  const updateFeature = (idx: number, val: string) => {
    setForm((prev) => {
      const next = [...prev.features];
      next[idx] = val;
      return { ...prev, features: next };
    });
  };

  const savePlan = async (planId: string) => {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/plans", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId,
          ...form,
          features: form.features.filter((f) => f.trim()),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save");
      toast({
        title: "Plan updated",
        description: `${form.name} configuration saved.`,
        variant: "success",
      });
      setEditingId(null);
      await refreshPlans();
    } catch (err) {
      toast({
        title: "Error",
        description: err instanceof Error ? err.message : "Failed to save plan configuration.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  if (authStatus === "loading" || loading) {
    return <LoadingState label="Loading pricing plans..." rows={4} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">Plans</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Edit pricing plan names, descriptions, prices, and feature lists
        </p>
      </div>

      {plans.map((plan) => {
        const isEditing = editingId === plan.id;

        return (
          <Card key={plan.id}>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <CardTitle className="text-base">
                    {isEditing ? (
                      <Input
                        value={form.name}
                        onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                        className="w-40"
                      />
                    ) : (
                      plan.name
                    )}
                  </CardTitle>
                  <Badge variant={plan.id === "SILVER" ? "success" : "default"}>{plan.id}</Badge>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {plan.maxSubdomains} subdomains max
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {isEditing ? (
                    <>
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={saving}
                        onClick={() => savePlan(plan.id)}
                      >
                        <Check size={14} />
                        {saving ? "Saving..." : "Save"}
                      </Button>
                      <Button size="sm" variant="outline" onClick={cancelEdit}>
                        <X size={14} />
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => startEdit(plan)}>
                      <Pencil size={14} />
                      Edit
                    </Button>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Description</Label>
                  {isEditing ? (
                    <Input
                      value={form.description}
                      onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground">{plan.description}</p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label>Price (INR/month)</Label>
                  {isEditing ? (
                    <Input
                      type="number"
                      min={0}
                      value={form.price}
                      onChange={(e) => setForm((prev) => ({ ...prev, price: Number(e.target.value) }))}
                      className="w-32"
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground tabular-nums">{plan.priceDisplay}</p>
                  )}
                </div>
              </div>

              <div className="grid gap-3 rounded-xl border border-border bg-surface/60 p-4 sm:grid-cols-4 lg:grid-cols-7">
                {(
                  [
                    ["Subdomains", "maxSubdomains"],
                    ["DNS Records", "maxDnsRecords"],
                    ["API Keys", "maxApiKeys"],
                    ["Webhooks", "maxWebhooks"],
                    ["Custom Domains", "maxCustomDomains"],
                    ["Monitors", "maxUptimeMonitors"],
                    ["Log Days", "activityRetentionDays"],
                  ] as const
                ).map(([label, key]) => (
                  <div key={key} className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">{label}</Label>
                    {isEditing ? (
                      <Input
                        type="number"
                        min={0}
                        value={form[key]}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, [key]: Math.max(0, Number(e.target.value) || 0) }))
                        }
                        className="h-8 text-xs"
                      />
                    ) : (
                      <p className="text-sm font-medium tabular-nums text-foreground">{plan[key]}</p>
                    )}
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <Label>Features</Label>
                {isEditing ? (
                  <div className="space-y-2">
                    {form.features.map((f, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <Input
                          value={f}
                          onChange={(e) => updateFeature(idx, e.target.value)}
                          placeholder="Feature description"
                          className="flex-1"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-sm"
                          onClick={() => removeFeature(idx)}
                          aria-label="Remove feature"
                          className="text-danger hover:bg-danger-muted"
                        >
                          <Trash2 size={14} />
                        </Button>
                      </div>
                    ))}
                    <Button size="sm" variant="outline" onClick={addFeature}>
                      <Plus size={14} />
                      Add Feature
                    </Button>
                  </div>
                ) : (
                  <ul className="space-y-1">
                    {plan.features.map((f, idx) => (
                      <li key={idx} className="text-sm text-muted-foreground">
                        — {f}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
