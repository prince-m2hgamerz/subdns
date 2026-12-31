"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { useSession } from "next-auth/react";
import { redirect, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/state";
import { useToast } from "@/components/ui/use-toast";
import { AlertTriangle, Check, CreditCard, Loader2, RefreshCw } from "lucide-react";
import { PLANS, type Plan, type PlanId } from "@/lib/plans";

const CASHFREE_SCRIPT = "https://sdk.cashfree.com/js/v3/cashfree.js";

interface CashfreeInstance {
  checkout: (options: {
    paymentSessionId: string;
    redirectTarget: string;
  }) => Promise<{ error?: { message?: string }; paymentDetails?: unknown }>;
}

interface WindowWithCashfree extends Window {
  Cashfree?: (options: { mode: string }) => CashfreeInstance;
}

interface BillingStatusResponse {
  currentPlan: PlanId;
  activeSubscription: {
    orderId: string;
    plan: string;
    expiresAt: string | null;
    daysRemaining: number | null;
    isDueSoon: boolean;
  } | null;
  actionRequired: {
    type: "OVERDUE" | "FAILED" | "DUE_SOON" | "PENDING";
    plan: PlanId;
    orderId?: string;
    title: string;
    description: string;
    payNowHref: string;
  } | null;
}

function loadCashfreeScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    const win = typeof window !== "undefined" ? (window as WindowWithCashfree) : undefined;
    if (win?.Cashfree) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = CASHFREE_SCRIPT;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load Cashfree SDK"));
    document.head.appendChild(script);
  });
}

export default function UpgradePage() {
  const { status: authStatus, update: updateSession } = useSession();
  const { toast } = useToast();
  const [processing, setProcessing] = useState<PlanId | null>(null);
  const [livePlans, setLivePlans] = useState<Plan[]>(Object.values(PLANS));
  const [billing, setBilling] = useState<BillingStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const scriptLoaded = useRef(false);
  const autoTriggered = useRef(false);
  const searchParams = useSearchParams();

  const currentPlan: PlanId = billing?.currentPlan ?? "BRONZE";
  const paramPlan = (searchParams.get("plan") || "").toUpperCase() as PlanId;
  const retryOrderId = searchParams.get("retry");
  const autoPayNow = searchParams.get("pay_now") === "1";

  const refreshAll = useCallback(async () => {
    try {
      const [plansRes, statusRes] = await Promise.all([
        fetch("/api/plans"),
        fetch("/api/billing/status"),
      ]);
      if (plansRes.ok) {
        const d = await plansRes.json();
        if (Array.isArray(d.plans) && d.plans.length > 0) setLivePlans(d.plans);
      }
      if (statusRes.ok) {
        const s = (await statusRes.json()) as BillingStatusResponse;
        setBilling(s);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const verifyOrder = useCallback(
    async (orderId: string) => {
      try {
        const res = await fetch(`/api/payment/verify?order_id=${encodeURIComponent(orderId)}`);
        const data = await res.json();
        if (data.success) {
          toast({
            title: "Payment Confirmed!",
            description: "Your subscription has been activated.",
            variant: "success",
          });
          await updateSession();
          await refreshAll();
        } else if (data.status === "FAILED") {
          toast({
            title: "Payment Failed",
            description: "Your payment did not succeed. Click Pay Now to retry.",
            variant: "destructive",
          });
          await refreshAll();
        }
      } catch {
        // Verification can complete asynchronously via webhook
      }
    },
    [toast, updateSession, refreshAll],
  );

  useEffect(() => {
    if (authStatus === "unauthenticated") redirect("/auth/login");
  }, [authStatus]);

  useEffect(() => {
    if (authStatus !== "authenticated") return;
    void refreshAll();
  }, [authStatus, refreshAll]);

  useEffect(() => {
    const orderId = searchParams.get("order_id");
    if (orderId) {
      void verifyOrder(orderId);
    }
  }, [searchParams, verifyOrder]);

  useEffect(() => {
    loadCashfreeScript()
      .then(() => {
        scriptLoaded.current = true;
      })
      .catch(console.error);
  }, []);

  const handleCheckout = useCallback(
    async (planId: PlanId, explicitRetryOrderId?: string | null) => {
      setProcessing(planId);
      try {
        if (!scriptLoaded.current) {
          await loadCashfreeScript();
          scriptLoaded.current = true;
        }

        const res = await fetch("/api/payment/create-order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            planId,
            retryOrderId: explicitRetryOrderId || undefined,
          }),
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || "Failed to create checkout order");
        }

        const CashfreeFactory = (window as WindowWithCashfree).Cashfree;
        if (!CashfreeFactory) {
          throw new Error("Payment SDK unavailable");
        }

        const cashfree = CashfreeFactory({
          mode: data.mode || "production",
        });

        const paymentResult = await cashfree.checkout({
          paymentSessionId: data.payment_session_id,
          redirectTarget: "_modal",
        });

        if (paymentResult.error) {
          await verifyOrder(data.order_id);
          toast({
            title: "Payment Incomplete",
            description: paymentResult.error.message || "Checkout cancelled or failed. You can retry anytime.",
            variant: "destructive",
          });
          return;
        }

        await verifyOrder(data.order_id);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Something went wrong";
        toast({ title: "Checkout Error", description: message, variant: "destructive" });
      } finally {
        setProcessing(null);
      }
    },
    [toast, verifyOrder],
  );

  // If user landed directly via a "Pay Now" email button (?plan=SILVER&pay_now=1)
  useEffect(() => {
    if (
      !autoTriggered.current &&
      !loading &&
      autoPayNow &&
      (paramPlan === "SILVER" || paramPlan === "GOLD") &&
      authStatus === "authenticated"
    ) {
      autoTriggered.current = true;
      void handleCheckout(paramPlan, retryOrderId);
    }
  }, [loading, autoPayNow, paramPlan, retryOrderId, authStatus, handleCheckout]);

  if (authStatus === "loading" || loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <div className="grid gap-6 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i}>
              <CardContent className="space-y-4 p-6">
                <Skeleton className="h-6 w-24" />
                <Skeleton className="h-10 w-20" />
                {Array.from({ length: 6 }).map((_, j) => (
                  <Skeleton key={j} className="h-4 w-full" />
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  const plans = livePlans;
  const activePlanObj = plans.find((p) => p.id === currentPlan) ?? PLANS[currentPlan];
  const actionRequired = billing?.actionRequired;
  const isPaidActive = Boolean(billing?.activeSubscription);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-medium tracking-tight">Plans &amp; Billing Upgrade</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>Current active plan:</span>
            <Badge variant={isPaidActive ? "success" : "outline"}>{activePlanObj.name}</Badge>
            {billing?.activeSubscription?.expiresAt && (
              <span className="text-xs">
                Renews / expires {new Date(billing.activeSubscription.expiresAt).toLocaleDateString()} (
                {billing.activeSubscription.daysRemaining}d remaining)
              </span>
            )}
          </div>
        </div>
        <Link href="/dashboard/billing">
          <Button variant="outline" size="sm">
            Billing &amp; Invoices
          </Button>
        </Link>
      </div>

      {actionRequired && (
        <div className="flex flex-col gap-4 rounded-2xl border border-danger/30 bg-danger-muted/60 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
            <div>
              <p className="text-sm font-medium text-foreground">{actionRequired.title}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{actionRequired.description}</p>
            </div>
          </div>
          <Button
            variant="primary"
            size="sm"
            disabled={processing !== null}
            onClick={() => void handleCheckout(actionRequired.plan, actionRequired.orderId)}
            className="shrink-0"
          >
            {processing === actionRequired.plan ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CreditCard className="h-4 w-4" />
            )}
            Pay Now ({plans.find((p) => p.id === actionRequired.plan)?.priceDisplay ?? ""})
          </Button>
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-3">
        {plans.map((plan) => {
          const isCurrent = plan.id === currentPlan;
          const isDowngrade = plan.priority < activePlanObj.priority;
          const canRenewCurrent = isCurrent && plan.price > 0;
          const highlighted = paramPlan === plan.id || actionRequired?.plan === plan.id;

          return (
            <Card
              key={plan.id}
              className={
                highlighted
                  ? "border-2 border-[#3186ff] shadow-md"
                  : isCurrent
                    ? "border-foreground/40"
                    : ""
              }
            >
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>{plan.name}</CardTitle>
                  {isCurrent && <Badge variant="primary">Current</Badge>}
                </div>
                <CardDescription>{plan.description}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="flex items-baseline gap-1">
                  <span className="text-3xl font-medium tracking-tight tabular-nums">{plan.priceDisplay}</span>
                  <span className="text-sm text-muted-foreground">
                    {plan.price === 0 ? "forever" : "/month"}
                  </span>
                </div>

                <ul className="space-y-2">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-sm">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>

                {plan.price > 0 && !isDowngrade && (
                  <Button
                    className="w-full"
                    variant="primary"
                    disabled={processing === plan.id}
                    onClick={() => void handleCheckout(plan.id, retryOrderId)}
                  >
                    {processing === plan.id ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Opening Checkout...
                      </>
                    ) : canRenewCurrent ? (
                      <>
                        <RefreshCw className="h-4 w-4" />
                        Pay Now &amp; Extend 30 Days
                      </>
                    ) : actionRequired?.plan === plan.id ? (
                      <>
                        <CreditCard className="h-4 w-4" />
                        Pay Now — {plan.priceDisplay}
                      </>
                    ) : (
                      `Upgrade to ${plan.name} — ${plan.priceDisplay}`
                    )}
                  </Button>
                )}

                {isCurrent && plan.price === 0 && (
                  <Button className="w-full" variant="outline" disabled>
                    Active Free Plan
                  </Button>
                )}

                {isDowngrade && (
                  <Link href="/dashboard/support" className="block text-center text-xs text-muted-foreground hover:underline">
                    Contact support to downgrade
                  </Link>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
