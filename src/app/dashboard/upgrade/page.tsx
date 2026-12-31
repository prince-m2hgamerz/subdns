"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { useSession } from "next-auth/react";
import { redirect, useSearchParams } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/state";
import { useToast } from "@/components/ui/use-toast";
import { Check, Loader2 } from "lucide-react";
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
  const { data: session, status: authStatus } = useSession();
  const { toast } = useToast();
  const [processing, setProcessing] = useState<PlanId | null>(null);
  const [livePlans, setLivePlans] = useState<Plan[]>(Object.values(PLANS));
  const [plansLoading, setPlansLoading] = useState(true);
  const scriptLoaded = useRef(false);
  const searchParams = useSearchParams();

  const currentPlan = ((session?.user as { plan?: string })?.plan as PlanId) || "BRONZE";

  const verifyOrder = useCallback(
    async (orderId: string) => {
      try {
        const res = await fetch(`/api/payment/verify?order_id=${orderId}`);
        const data = await res.json();
        if (data.success) {
          toast({ title: "Payment Confirmed!", description: "Your plan has been upgraded.", variant: "success" });
        } else if (data.status === "FAILED") {
          toast({ title: "Payment Failed", description: "Please try again.", variant: "destructive" });
        }
      } catch {
        // silent — verification happens in webhook too
      }
    },
    [toast],
  );

  useEffect(() => {
    if (authStatus === "unauthenticated") redirect("/auth/login");
  }, [authStatus]);

  useEffect(() => {
    const orderId = searchParams.get("order_id");
    if (orderId) {
      verifyOrder(orderId);
    }
  }, [searchParams, verifyOrder]);

  useEffect(() => {
    let active = true;
    fetch("/api/plans")
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data: { plans?: Plan[] }) => {
        if (active && Array.isArray(data.plans) && data.plans.length > 0) {
          setLivePlans(data.plans);
        }
      })
      .catch(() => {
        // Fallback to static PLANS
      })
      .finally(() => {
        if (active) setPlansLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    loadCashfreeScript()
      .then(() => {
        scriptLoaded.current = true;
      })
      .catch(console.error);
  }, []);

  const handleUpgrade = async (planId: PlanId) => {
    setProcessing(planId);
    try {
      if (!scriptLoaded.current) {
        await loadCashfreeScript();
        scriptLoaded.current = true;
      }

      const res = await fetch("/api/payment/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to create order");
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
        toast({ title: "Payment Failed", description: paymentResult.error.message, variant: "destructive" });
        return;
      }

      if (paymentResult.paymentDetails) {
        const verifyRes = await fetch(`/api/payment/verify?order_id=${data.order_id}`);
        const verifyData = await verifyRes.json();

        if (verifyData.success) {
          const upgraded = livePlans.find((p) => p.id === planId) ?? PLANS[planId];
          toast({
            title: "Upgrade Successful!",
            description: `You are now on the ${upgraded.name} plan.`,
            variant: "success",
          });
        } else {
          toast({
            title: "Payment Pending",
            description: "Your payment is being processed. It may take a few minutes.",
            variant: "default",
          });
        }
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Something went wrong";
      toast({ title: "Error", description: message, variant: "destructive" });
    } finally {
      setProcessing(null);
    }
  };

  if (authStatus === "loading" || plansLoading) {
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">Upgrade Plan</h1>
        <div className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
          <span>Current plan:</span>
          <Badge variant="outline">{activePlanObj.name}</Badge>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        {plans.map((plan) => {
          const isCurrent = plan.id === currentPlan;
          const isDowngrade = plan.priority < activePlanObj.priority;

          return (
            <Card key={plan.id} className={isCurrent ? "border-foreground/40" : ""}>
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
                  <span className="text-sm text-muted-foreground">/month</span>
                </div>

                <ul className="space-y-2">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-sm">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>

                {!isCurrent && !isDowngrade && (
                  <Button
                    className="w-full"
                    variant={plan.price > 0 ? "primary" : "outline"}
                    disabled={processing === plan.id}
                    onClick={() => handleUpgrade(plan.id)}
                  >
                    {processing === plan.id ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Processing...
                      </>
                    ) : plan.price === 0 ? (
                      "Your Current Plan"
                    ) : (
                      `Upgrade to ${plan.name}`
                    )}
                  </Button>
                )}

                {isDowngrade && (
                  <p className="text-center text-xs text-muted-foreground">Contact support to downgrade</p>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
