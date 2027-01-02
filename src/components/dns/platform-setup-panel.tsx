"use client";

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Globe,
  Loader2,
  Mail,
  ShieldCheck,
  Trash2,
  AlertTriangle,
  Layers,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "@/components/ui/use-toast";
import { resolveOwnedSubdomainTarget } from "@/lib/dns-validation";
import {
  findCnameConflicts,
  buildCnameConflictResponsePayload,
  type DetectedDnsConflict,
} from "@/lib/dns-conflicts";
import {
  PLATFORM_GUIDES,
  parseNetlifyVerificationToken,
  parseVercelDomainVerifyValue,
  validateVercelHostnameOwnership,
  type PlatformGuideId,
} from "@/lib/platform-guides";
import type { DnsRecord, DomainVerification } from "./types";

interface ConflictBannerState {
  plainExplanation: string;
  suggestedChild: string;
  conflicts: DetectedDnsConflict[];
  retryAction: () => Promise<void>;
  switchChildAction?: (child: string) => void;
}

export function PlatformSetupPanel({
  subdomainId,
  subdomainName,
  domain,
  existingRecords,
  verifications,
  onChanged,
}: {
  subdomainId: string;
  subdomainName: string;
  domain: string;
  existingRecords: DnsRecord[];
  verifications: DomainVerification[];
  onChanged: () => void | Promise<void>;
}) {
  const [selectedPlatform, setSelectedPlatform] = useState<PlatformGuideId>("vercel");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [conflictState, setConflictState] = useState<ConflictBannerState | null>(null);
  const [deletingVerId, setDeletingVerId] = useState<string | null>(null);

  const baseHost = `${subdomainName}.${domain}`;

  // Shared routing fields
  const [routeHost, setRouteHost] = useState("@");
  const [routeType, setRouteType] = useState<"CNAME" | "A">("CNAME");
  const [routeTarget, setRouteTarget] = useState("");

  // Platform-specific verification inputs
  const [vercelVerifyInput, setVercelVerifyInput] = useState("");
  const [netlifyTokenInput, setNetlifyTokenInput] = useState("");
  const [ghChallengeHost, setGhChallengeHost] = useState("_github-pages-challenge");
  const [ghChallengeToken, setGhChallengeToken] = useState("");
  const [railwayVerifyHost, setRailwayVerifyHost] = useState("_railway-verify");
  const [railwayVerifyToken, setRailwayVerifyToken] = useState("");
  const [cfPagesTxtHost, setCfPagesTxtHost] = useState("_cf-custom-hostname");
  const [cfPagesTxtValue, setCfPagesTxtValue] = useState("");
  const [firebaseTxtHost, setFirebaseTxtHost] = useState("@");
  const [firebaseTxtValue, setFirebaseTxtValue] = useState("");

  // Resend email fields
  const [resendDkimHost, setResendDkimHost] = useState("resend._domainkey");
  const [resendDkimValue, setResendDkimValue] = useState("");
  const [resendSpfHost, setResendSpfHost] = useState("send");
  const [resendSpfValue, setResendSpfValue] = useState("v=spf1 include:amazonses.com ~all");
  const [resendMxHost, setResendMxHost] = useState("send");
  const [resendMxServer, setResendMxServer] = useState("feedback-smtp.us-east-1.amazonses.com");
  const [resendMxPriority, setResendMxPriority] = useState("10");
  const [resendDmarcHost, setResendDmarcHost] = useState("_dmarc");
  const [resendDmarcValue, setResendDmarcValue] = useState("v=DMARC1; p=none;");

  const activeGuide = PLATFORM_GUIDES.find((g) => g.id === selectedPlatform) || PLATFORM_GUIDES[0];

  const selectPlatform = (id: PlatformGuideId) => {
    setSelectedPlatform(id);
    setConflictState(null);
    if (id === "firebase") {
      setRouteType("A");
    } else {
      setRouteType("CNAME");
    }
    setRouteHost("@");
    setRouteTarget("");
  };

  const previewHost = (rawName: string) => {
    const res = resolveOwnedSubdomainTarget(rawName || "@", subdomainName, domain);
    return res;
  };

  const routeResolution = useMemo(
    () => previewHost(routeHost),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [routeHost, subdomainName, domain],
  );

  const preflightRouteConflict = useMemo(() => {
    if (!routeResolution.ok || !routeTarget.trim()) return null;
    const found = findCnameConflicts({
      proposedType: routeType,
      targetName: routeResolution.relativeName,
      subdomainName,
      rootDomain: domain,
      records: existingRecords,
    });
    if (found.length === 0) return null;
    return buildCnameConflictResponsePayload({
      proposedType: routeType,
      fqdn: routeResolution.fqdn,
      subdomainName,
      rootDomain: domain,
      conflicts: found,
    });
  }, [routeResolution, routeTarget, routeType, subdomainName, domain, existingRecords]);

  const vercelPreview = useMemo(() => {
    if (!vercelVerifyInput.trim()) return null;
    const parsed = parseVercelDomainVerifyValue(vercelVerifyInput);
    if (!parsed.ok) return { ok: false as const, error: parsed.error };
    const owned = validateVercelHostnameOwnership(parsed.hostname, subdomainName, domain);
    if (!owned.ok) return { ok: false as const, error: owned.error };
    return {
      ok: true as const,
      hostname: owned.hostname,
      fqdn: `_vercel.${domain}`,
      normalizedValue: parsed.normalizedValue,
    };
  }, [vercelVerifyInput, subdomainName, domain]);

  const postDnsRecord = async (
    payload: {
      type: string;
      name: string;
      content: string;
      priority?: number;
      comment?: string;
    },
    switchChildAction?: (child: string) => void,
  ): Promise<boolean> => {
    const res = await fetch("/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subdomainId,
        type: payload.type,
        name: payload.name,
        content: payload.content,
        ...(payload.priority !== undefined ? { priority: payload.priority } : {}),
        ...(payload.comment ? { comment: payload.comment } : {}),
        ttl: 1,
        proxied: false,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 409 && data.code === "CNAME_CONFLICT") {
        setConflictState({
          plainExplanation: data.plainExplanation || data.error,
          suggestedChild: data.suggestedChild || (payload.type === "CNAME" ? "www" : "send"),
          conflicts: Array.isArray(data.conflicts) ? data.conflicts : [],
          retryAction: async () => {
            await postDnsRecord(payload, switchChildAction);
          },
          switchChildAction,
        });
        toast({
          title: "CNAME Conflict",
          description: data.plainExplanation || data.error,
          variant: "destructive",
        });
        return false;
      }
      throw new Error(data.error || `Failed creating ${payload.type} record (${res.status})`);
    }
    return true;
  };

  const handleSaveRoute = async () => {
    if (!routeTarget.trim()) {
      toast({ title: "Enter the target from your platform", variant: "destructive" });
      return;
    }
    if (!routeResolution.ok) {
      toast({ title: "Invalid host", description: routeResolution.error, variant: "destructive" });
      return;
    }
    setConflictState(null);
    setBusyKey("route");
    try {
      const ok = await postDnsRecord(
        {
          type: routeType,
          name: routeHost.trim() || "@",
          content: routeTarget.trim(),
          comment: `${activeGuide.name} routing`.slice(0, 100),
        },
        (child) => setRouteHost(child),
      );
      if (ok) {
        toast({
          title: `${activeGuide.name} ${routeType} record added`,
          description: `${routeResolution.fqdn} → ${routeTarget.trim()} (Proxy OFF)`,
          variant: "success",
        });
        setRouteTarget("");
        await onChanged();
      }
    } catch (err) {
      toast({
        title: "Could not add record",
        description: err instanceof Error ? err.message : "Failed adding record",
        variant: "destructive",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSubmitPlatformVerification = async (provider: "vercel" | "netlify", value: string) => {
    setBusyKey(`verify-${provider}`);
    try {
      const res = await fetch(`/api/subdomains/${subdomainId}/verifications`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Verification request failed (${res.status})`);
      }
      toast({
        title: provider === "vercel" ? "Vercel verification published" : "Netlify token queued for approval",
        description: data.message,
        variant: "success",
      });
      if (provider === "vercel") setVercelVerifyInput("");
      if (provider === "netlify") setNetlifyTokenInput("");
      await onChanged();
    } catch (err) {
      toast({
        title: "Verification error",
        description: err instanceof Error ? err.message : "Failed submitting verification",
        variant: "destructive",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveOwnedTxt = async (
    key: string,
    rawHost: string,
    rawVal: string,
    comment: string,
    clearFn: () => void,
    switchFn?: (child: string) => void,
  ) => {
    if (!rawVal.trim()) {
      toast({ title: "Paste the TXT value shown by the platform", variant: "destructive" });
      return;
    }
    setConflictState(null);
    setBusyKey(key);
    try {
      const ok = await postDnsRecord(
        {
          type: "TXT",
          name: rawHost.trim() || "@",
          content: rawVal.trim(),
          comment: comment.slice(0, 100),
        },
        switchFn,
      );
      if (ok) {
        toast({ title: "TXT verification record added", variant: "success" });
        clearFn();
        await onChanged();
      }
    } catch (err) {
      toast({
        title: "Failed adding TXT record",
        description: err instanceof Error ? err.message : "Error creating TXT record",
        variant: "destructive",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveResendAll = async () => {
    const queue: Array<{ type: string; name: string; content: string; priority?: number; comment: string }> = [];
    if (resendDkimValue.trim()) {
      queue.push({
        type: "TXT",
        name: resendDkimHost.trim() || "resend._domainkey",
        content: resendDkimValue.trim(),
        comment: "Resend DKIM",
      });
    }
    if (resendSpfValue.trim()) {
      queue.push({
        type: "TXT",
        name: resendSpfHost.trim() || "send",
        content: resendSpfValue.trim(),
        comment: "Resend SPF",
      });
    }
    if (resendMxServer.trim()) {
      const pr = Number(resendMxPriority.trim() || "10");
      queue.push({
        type: "MX",
        name: resendMxHost.trim() || "send",
        content: resendMxServer.trim(),
        priority: Number.isFinite(pr) ? pr : 10,
        comment: "Resend Bounce MX",
      });
    }
    if (resendDmarcValue.trim() && resendDmarcHost.trim()) {
      queue.push({
        type: "TXT",
        name: resendDmarcHost.trim(),
        content: resendDmarcValue.trim(),
        comment: "Resend DMARC",
      });
    }
    if (queue.length === 0) {
      toast({ title: "Fill in at least one Resend record first", variant: "destructive" });
      return;
    }

    setConflictState(null);
    setBusyKey("resend-all");
    let added = 0;
    try {
      for (const item of queue) {
        const ok = await postDnsRecord(item);
        if (!ok) break;
        added += 1;
      }
      if (added > 0) {
        toast({
          title: `Added ${added} Resend record${added > 1 ? "s" : ""}`,
          variant: "success",
        });
        await onChanged();
      }
    } catch (err) {
      toast({
        title: "Resend setup error",
        description: err instanceof Error ? err.message : "Failed adding Resend record",
        variant: "destructive",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleResolveConflict = async () => {
    if (!conflictState) return;
    const deletable = conflictState.conflicts.filter((c) => c.canDeleteViaSubdns && c.id);
    if (deletable.length === 0) return;

    setBusyKey("resolve-conflict");
    try {
      for (const item of deletable) {
        const delRes = await fetch(`/api/dns/${item.id}`, { method: "DELETE" });
        if (!delRes.ok) {
          const d = await delRes.json().catch(() => ({}));
          throw new Error(d.error || `Could not remove ${item.type} record.`);
        }
      }
      const retry = conflictState.retryAction;
      setConflictState(null);
      await retry();
      await onChanged();
    } catch (err) {
      toast({
        title: "Could not resolve conflict",
        description: err instanceof Error ? err.message : "Conflict removal failed",
        variant: "destructive",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteVerification = async (ver: DomainVerification) => {
    if (!confirm(`Delete this ${ver.provider} verification record (${ver.fqdn})?`)) return;
    setDeletingVerId(ver.id);
    try {
      const res = await fetch(`/api/subdomains/${subdomainId}/verifications/${ver.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Failed deleting verification (${res.status})`);
      }
      toast({ title: "Verification record removed", variant: "success" });
      await onChanged();
    } catch (err) {
      toast({
        title: "Delete failed",
        description: err instanceof Error ? err.message : "Could not delete verification",
        variant: "destructive",
      });
    } finally {
      setDeletingVerId(null);
    }
  };

  const netlifyValidation = netlifyTokenInput.trim()
    ? parseNetlifyVerificationToken(netlifyTokenInput)
    : null;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Layers className="h-4 w-4" /> Connect a Hosting or Email Platform
            </CardTitle>
            <CardDescription className="mt-1">
              Paste the exact host name and value shown in your platform dashboard. Cloudflare proxy is{" "}
              <strong className="text-foreground">OFF (DNS only)</strong> by default.
            </CardDescription>
          </div>
          <Badge variant="outline">Proxy OFF by default</Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {/* Platform selector pills */}
        <div className="flex flex-wrap gap-2">
          {PLATFORM_GUIDES.map((g) => {
            const active = g.id === selectedPlatform;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => selectPlatform(g.id)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-surface text-foreground hover:bg-surface-subtle"
                }`}
              >
                {g.category === "Email" ? <Mail className="h-3.5 w-3.5" /> : <Globe className="h-3.5 w-3.5" />}
                {g.name}
              </button>
            );
          })}
        </div>

        {/* Guided instructions header */}
        <div className="rounded-2xl border border-border bg-surface p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-foreground">{activeGuide.name} Setup Guide</span>
            <Badge variant="outline" className="text-[11px]">{activeGuide.category}</Badge>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{activeGuide.summary}</p>
          <p className="mt-1.5 text-xs leading-relaxed text-subtle-foreground">{activeGuide.docsNote}</p>
          <p className="mt-1.5 text-[11px] font-medium text-muted-foreground">{activeGuide.proxyGuidance}</p>
        </div>

        {/* CNAME Conflict Alert (without auto-deletion) */}
        {(conflictState || preflightRouteConflict) && selectedPlatform !== "resend" && (
          <div className="space-y-2.5 rounded-2xl border border-warning/40 bg-warning-muted px-4 py-3 text-sm">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <div className="space-y-1">
                <p className="font-medium text-warning">CNAME Conflict on This Hostname</p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {(conflictState ?? preflightRouteConflict)?.plainExplanation}
                </p>
              </div>
            </div>
            <div className="space-y-1 rounded-xl border border-border bg-card/80 p-2.5 text-xs font-mono">
              {(conflictState ?? preflightRouteConflict)?.conflicts.map((c, idx) => (
                <div key={`${c.id || c.cloudflareId || idx}`} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong className="text-warning">{c.type}</strong> {c.fqdn}
                  </span>
                  <span className="truncate text-muted-foreground">{c.content}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {conflictState && conflictState.conflicts.some((c) => c.canDeleteViaSubdns && c.id) && (
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  onClick={handleResolveConflict}
                  disabled={busyKey === "resolve-conflict"}
                >
                  {busyKey === "resolve-conflict" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Remove conflicting record(s) &amp; save
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const nextChild = (conflictState ?? preflightRouteConflict)?.suggestedChild || "www";
                  if (conflictState?.switchChildAction) {
                    conflictState.switchChildAction(nextChild);
                  } else {
                    setRouteHost(nextChild);
                  }
                  setConflictState(null);
                }}
              >
                Use &ldquo;{(conflictState ?? preflightRouteConflict)?.suggestedChild || "www"}&rdquo; ({((conflictState ?? preflightRouteConflict)?.suggestedChild || "www")}.{baseHost})
              </Button>
            </div>
          </div>
        )}

        {/* Conflict banner for Resend when server returned 409 */}
        {conflictState && selectedPlatform === "resend" && (
          <div className="space-y-2.5 rounded-2xl border border-warning/40 bg-warning-muted px-4 py-3 text-sm">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <div className="space-y-1">
                <p className="font-medium text-warning">CNAME Conflict on Email Record</p>
                <p className="text-xs leading-relaxed text-muted-foreground">{conflictState.plainExplanation}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {conflictState.conflicts.some((c) => c.canDeleteViaSubdns && c.id) && (
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  onClick={handleResolveConflict}
                  disabled={busyKey === "resolve-conflict"}
                >
                  {busyKey === "resolve-conflict" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Remove conflicting record(s) &amp; save
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Web Hosting Routing Section (all platforms except Resend) */}
        {selectedPlatform !== "resend" && (
          <div className="space-y-3 rounded-2xl border border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-foreground">Step 1: Traffic Record (Routing)</h3>
              <span className="text-xs text-muted-foreground">Proxy: OFF (DNS only)</span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="platform-route-type">Type</Label>
                <select
                  id="platform-route-type"
                  value={routeType}
                  onChange={(e) => setRouteType(e.target.value as "CNAME" | "A")}
                  className="h-10 w-full rounded-xl border border-border-strong bg-input px-3 text-sm text-foreground"
                >
                  <option value="CNAME">CNAME</option>
                  {(selectedPlatform === "vercel" ||
                    selectedPlatform === "render" ||
                    selectedPlatform === "firebase" ||
                    selectedPlatform === "netlify" ||
                    selectedPlatform === "github-pages") && <option value="A">A</option>}
                </select>
              </div>

              <div className="space-y-1.5 sm:col-span-4">
                <Label htmlFor="platform-route-host">Name / Host</Label>
                <Input
                  id="platform-route-host"
                  value={routeHost}
                  onChange={(e) => setRouteHost(e.target.value)}
                  placeholder="@ or www"
                  className="font-mono"
                />
                <p className="text-[11px] text-muted-foreground">
                  {routeResolution.ok ? (
                    <>
                      Preview: <span className="font-mono text-foreground">{routeResolution.fqdn}</span>
                    </>
                  ) : (
                    <span className="text-danger">{routeResolution.error}</span>
                  )}
                </p>
              </div>

              <div className="space-y-1.5 sm:col-span-5">
                <Label htmlFor="platform-route-target">
                  {routeType === "A" ? "IPv4 Address" : "Target Hostname"}
                </Label>
                <Input
                  id="platform-route-target"
                  value={routeTarget}
                  onChange={(e) => setRouteTarget(e.target.value)}
                  placeholder={
                    routeType === "A"
                      ? selectedPlatform === "vercel"
                        ? "76.76.21.21"
                        : selectedPlatform === "render"
                          ? "216.24.57.1"
                          : selectedPlatform === "firebase"
                            ? "199.36.158.100"
                            : selectedPlatform === "netlify"
                              ? "75.2.60.5"
                              : "185.199.108.153"
                      : selectedPlatform === "vercel"
                        ? "cname.vercel-dns.com"
                        : selectedPlatform === "netlify"
                          ? "your-site.netlify.app"
                          : selectedPlatform === "github-pages"
                            ? "your-user.github.io"
                            : selectedPlatform === "render"
                              ? "your-service.onrender.com"
                              : selectedPlatform === "railway"
                                ? "your-service.up.railway.app"
                                : selectedPlatform === "cloudflare-pages"
                                  ? "your-project.pages.dev"
                                  : "your-site.web.app"
                  }
                  className="font-mono"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={handleSaveRoute}
                disabled={busyKey === "route" || !routeResolution.ok || !routeTarget.trim()}
              >
                {busyKey === "route" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Add {routeType} Record
              </Button>
            </div>
          </div>
        )}

        {/* Platform-specific Step 2: Ownership Verification */}
        {selectedPlatform === "vercel" && (
          <div className="space-y-3 rounded-2xl border border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-foreground">
                Step 2 (If Shown by Vercel): Ownership Verification TXT (`_vercel`)
              </h3>
              <Badge variant="outline" className="font-mono text-[11px]">_vercel.{domain}</Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Paste the exact value from Vercel: <code className="font-mono text-foreground">vc-domain-verify={baseHost},&lt;token&gt;</code>.
              SubDNS verifies that the hostname inside the token belongs to <code className="font-mono text-foreground">{baseHost}</code> (or a child host) and adds it alongside other `_vercel` records.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="vercel-verify-value">Vercel TXT Value</Label>
              <Input
                id="vercel-verify-value"
                value={vercelVerifyInput}
                onChange={(e) => setVercelVerifyInput(e.target.value)}
                placeholder={`vc-domain-verify=${baseHost},your_token_here`}
                className="font-mono"
              />
              {vercelPreview && (
                <p className={`text-xs ${vercelPreview.ok ? "text-success" : "text-danger"}`}>
                  {vercelPreview.ok
                    ? `Verified ownership for ${vercelPreview.hostname} → will add TXT at ${vercelPreview.fqdn}`
                    : vercelPreview.error}
                </p>
              )}
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!vercelPreview?.ok || busyKey === "verify-vercel"}
              onClick={() => handleSubmitPlatformVerification("vercel", vercelVerifyInput)}
            >
              {busyKey === "verify-vercel" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Publish _vercel TXT Verification
            </Button>
          </div>
        )}

        {selectedPlatform === "netlify" && (
          <div className="space-y-3 rounded-2xl border border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-foreground">
                Step 2 (If Shown by Netlify): Parent Verification Token (`verified-for-netlify`)
              </h3>
              <Badge variant="warning" className="text-[11px]">Admin Approval Required</Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Netlify checks <code className="font-mono text-foreground">verified-for-netlify.{domain}</code> at the parent domain level.
              For zone safety, pasted tokens are sent to the admin approval queue and are never published automatically.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="netlify-verify-value">Netlify TXT Token Value</Label>
              <Input
                id="netlify-verify-value"
                value={netlifyTokenInput}
                onChange={(e) => setNetlifyTokenInput(e.target.value)}
                placeholder="Paste the verified-for-netlify TXT value shown by Netlify"
                className="font-mono"
              />
              {netlifyValidation && !netlifyValidation.ok && (
                <p className="text-xs text-danger">{netlifyValidation.error}</p>
              )}
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!netlifyValidation?.ok || busyKey === "verify-netlify"}
              onClick={() => handleSubmitPlatformVerification("netlify", netlifyTokenInput)}
            >
              {busyKey === "verify-netlify" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Submit for Admin Approval
            </Button>
          </div>
        )}

        {selectedPlatform === "github-pages" && (
          <div className="space-y-3 rounded-2xl border border-border p-4">
            <h3 className="text-sm font-medium text-foreground">Step 2 (Recommended): GitHub Pages Challenge TXT</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="space-y-1.5 sm:col-span-5">
                <Label htmlFor="gh-challenge-host">TXT Host / Name</Label>
                <Input
                  id="gh-challenge-host"
                  value={ghChallengeHost}
                  onChange={(e) => setGhChallengeHost(e.target.value)}
                  placeholder="_github-pages-challenge-username"
                  className="font-mono"
                />
                <p className="text-[11px] text-muted-foreground">
                  {previewHost(ghChallengeHost).ok ? (
                    <>Resolves to: <span className="font-mono text-foreground">{(previewHost(ghChallengeHost) as { ok: true; fqdn: string }).fqdn}</span></>
                  ) : (
                    <span className="text-danger">{(previewHost(ghChallengeHost) as { ok: false; error: string }).error}</span>
                  )}
                </p>
              </div>
              <div className="space-y-1.5 sm:col-span-7">
                <Label htmlFor="gh-challenge-token">Challenge Value</Label>
                <Input
                  id="gh-challenge-token"
                  value={ghChallengeToken}
                  onChange={(e) => setGhChallengeToken(e.target.value)}
                  placeholder="Paste the alphanumeric code from GitHub Pages settings"
                  className="font-mono"
                />
              </div>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!ghChallengeToken.trim() || !previewHost(ghChallengeHost).ok || busyKey === "gh-txt"}
              onClick={() =>
                handleSaveOwnedTxt(
                  "gh-txt",
                  ghChallengeHost,
                  ghChallengeToken,
                  "GitHub Pages ownership challenge",
                  () => setGhChallengeToken(""),
                  (c) => setGhChallengeHost(c),
                )
              }
            >
              {busyKey === "gh-txt" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Add GitHub Challenge TXT
            </Button>
          </div>
        )}

        {selectedPlatform === "railway" && (
          <div className="space-y-3 rounded-2xl border border-border p-4">
            <h3 className="text-sm font-medium text-foreground">Step 2: Railway Verification TXT (`_railway-verify`)</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="space-y-1.5 sm:col-span-5">
                <Label htmlFor="railway-verify-host">TXT Host / Name</Label>
                <Input
                  id="railway-verify-host"
                  value={railwayVerifyHost}
                  onChange={(e) => setRailwayVerifyHost(e.target.value)}
                  placeholder="_railway-verify"
                  className="font-mono"
                />
                <p className="text-[11px] text-muted-foreground">
                  {previewHost(railwayVerifyHost).ok ? (
                    <>Resolves to: <span className="font-mono text-foreground">{(previewHost(railwayVerifyHost) as { ok: true; fqdn: string }).fqdn}</span></>
                  ) : (
                    <span className="text-danger">{(previewHost(railwayVerifyHost) as { ok: false; error: string }).error}</span>
                  )}
                </p>
              </div>
              <div className="space-y-1.5 sm:col-span-7">
                <Label htmlFor="railway-verify-token">TXT Value</Label>
                <Input
                  id="railway-verify-token"
                  value={railwayVerifyToken}
                  onChange={(e) => setRailwayVerifyToken(e.target.value)}
                  placeholder="railway-verify=..."
                  className="font-mono"
                />
              </div>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!railwayVerifyToken.trim() || !previewHost(railwayVerifyHost).ok || busyKey === "railway-txt"}
              onClick={() =>
                handleSaveOwnedTxt(
                  "railway-txt",
                  railwayVerifyHost,
                  railwayVerifyToken,
                  "Railway domain verification",
                  () => setRailwayVerifyToken(""),
                  (c) => setRailwayVerifyHost(c),
                )
              }
            >
              {busyKey === "railway-txt" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Add Railway TXT Verification
            </Button>
          </div>
        )}

        {selectedPlatform === "cloudflare-pages" && (
          <div className="space-y-3 rounded-2xl border border-border p-4">
            <h3 className="text-sm font-medium text-foreground">Step 2 (Optional): Custom Hostname Verification TXT</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="space-y-1.5 sm:col-span-5">
                <Label htmlFor="cfp-txt-host">TXT Host / Name</Label>
                <Input
                  id="cfp-txt-host"
                  value={cfPagesTxtHost}
                  onChange={(e) => setCfPagesTxtHost(e.target.value)}
                  placeholder="_cf-custom-hostname"
                  className="font-mono"
                />
                <p className="text-[11px] text-muted-foreground">
                  {previewHost(cfPagesTxtHost).ok ? (
                    <>Resolves to: <span className="font-mono text-foreground">{(previewHost(cfPagesTxtHost) as { ok: true; fqdn: string }).fqdn}</span></>
                  ) : (
                    <span className="text-danger">{(previewHost(cfPagesTxtHost) as { ok: false; error: string }).error}</span>
                  )}
                </p>
              </div>
              <div className="space-y-1.5 sm:col-span-7">
                <Label htmlFor="cfp-txt-val">TXT Value</Label>
                <Input
                  id="cfp-txt-val"
                  value={cfPagesTxtValue}
                  onChange={(e) => setCfPagesTxtValue(e.target.value)}
                  placeholder="Paste validation value if shown by Cloudflare Pages"
                  className="font-mono"
                />
              </div>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!cfPagesTxtValue.trim() || !previewHost(cfPagesTxtHost).ok || busyKey === "cfp-txt"}
              onClick={() =>
                handleSaveOwnedTxt(
                  "cfp-txt",
                  cfPagesTxtHost,
                  cfPagesTxtValue,
                  "Cloudflare Pages TXT verification",
                  () => setCfPagesTxtValue(""),
                  (c) => setCfPagesTxtHost(c),
                )
              }
            >
              {busyKey === "cfp-txt" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Add TXT Record
            </Button>
          </div>
        )}

        {selectedPlatform === "firebase" && (
          <div className="space-y-3 rounded-2xl border border-border p-4">
            <h3 className="text-sm font-medium text-foreground">Step 2: Firebase Ownership TXT</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="space-y-1.5 sm:col-span-5">
                <Label htmlFor="firebase-txt-host">TXT Host / Name</Label>
                <Input
                  id="firebase-txt-host"
                  value={firebaseTxtHost}
                  onChange={(e) => setFirebaseTxtHost(e.target.value)}
                  placeholder="@ or _acme-challenge"
                  className="font-mono"
                />
                <p className="text-[11px] text-muted-foreground">
                  {previewHost(firebaseTxtHost).ok ? (
                    <>Resolves to: <span className="font-mono text-foreground">{(previewHost(firebaseTxtHost) as { ok: true; fqdn: string }).fqdn}</span></>
                  ) : (
                    <span className="text-danger">{(previewHost(firebaseTxtHost) as { ok: false; error: string }).error}</span>
                  )}
                </p>
              </div>
              <div className="space-y-1.5 sm:col-span-7">
                <Label htmlFor="firebase-txt-val">TXT Value</Label>
                <Input
                  id="firebase-txt-val"
                  value={firebaseTxtValue}
                  onChange={(e) => setFirebaseTxtValue(e.target.value)}
                  placeholder="hosting-site=your-project-id"
                  className="font-mono"
                />
              </div>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!firebaseTxtValue.trim() || !previewHost(firebaseTxtHost).ok || busyKey === "fb-txt"}
              onClick={() =>
                handleSaveOwnedTxt(
                  "fb-txt",
                  firebaseTxtHost,
                  firebaseTxtValue,
                  "Firebase Hosting ownership TXT",
                  () => setFirebaseTxtValue(""),
                  (c) => setFirebaseTxtHost(c),
                )
              }
            >
              {busyKey === "fb-txt" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Add Firebase Verification TXT
            </Button>
          </div>
        )}

        {selectedPlatform === "resend" && (
          <div className="space-y-4 rounded-2xl border border-border p-4">
            <h3 className="text-sm font-medium text-foreground">
              Resend Domain Records (DKIM, SPF, Bounce MX &amp; DMARC)
            </h3>

            {/* DKIM */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="space-y-1.5 sm:col-span-5">
                <Label htmlFor="resend-dkim-host">DKIM Host (TXT)</Label>
                <Input
                  id="resend-dkim-host"
                  value={resendDkimHost}
                  onChange={(e) => setResendDkimHost(e.target.value)}
                  placeholder="resend._domainkey"
                  className="font-mono"
                />
                <p className="text-[11px] text-muted-foreground">
                  {previewHost(resendDkimHost).ok ? (
                    <>Resolves to: <span className="font-mono text-foreground">{(previewHost(resendDkimHost) as { ok: true; fqdn: string }).fqdn}</span></>
                  ) : (
                    <span className="text-danger">{(previewHost(resendDkimHost) as { ok: false; error: string }).error}</span>
                  )}
                </p>
              </div>
              <div className="space-y-1.5 sm:col-span-7">
                <Label htmlFor="resend-dkim-val">DKIM Value (TXT)</Label>
                <Input
                  id="resend-dkim-val"
                  value={resendDkimValue}
                  onChange={(e) => setResendDkimValue(e.target.value)}
                  placeholder="p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A..."
                  className="font-mono"
                />
              </div>
            </div>

            {/* SPF */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="space-y-1.5 sm:col-span-5">
                <Label htmlFor="resend-spf-host">SPF Host (TXT)</Label>
                <Input
                  id="resend-spf-host"
                  value={resendSpfHost}
                  onChange={(e) => setResendSpfHost(e.target.value)}
                  placeholder="send"
                  className="font-mono"
                />
                <p className="text-[11px] text-muted-foreground">
                  {previewHost(resendSpfHost).ok ? (
                    <>Resolves to: <span className="font-mono text-foreground">{(previewHost(resendSpfHost) as { ok: true; fqdn: string }).fqdn}</span></>
                  ) : (
                    <span className="text-danger">{(previewHost(resendSpfHost) as { ok: false; error: string }).error}</span>
                  )}
                </p>
              </div>
              <div className="space-y-1.5 sm:col-span-7">
                <Label htmlFor="resend-spf-val">SPF Value (TXT)</Label>
                <Input
                  id="resend-spf-val"
                  value={resendSpfValue}
                  onChange={(e) => setResendSpfValue(e.target.value)}
                  placeholder="v=spf1 include:amazonses.com ~all"
                  className="font-mono"
                />
              </div>
            </div>

            {/* Bounce MX */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="space-y-1.5 sm:col-span-4">
                <Label htmlFor="resend-mx-host">Bounce MX Host</Label>
                <Input
                  id="resend-mx-host"
                  value={resendMxHost}
                  onChange={(e) => setResendMxHost(e.target.value)}
                  placeholder="send"
                  className="font-mono"
                />
                <p className="text-[11px] text-muted-foreground">
                  {previewHost(resendMxHost).ok ? (
                    <>Resolves to: <span className="font-mono text-foreground">{(previewHost(resendMxHost) as { ok: true; fqdn: string }).fqdn}</span></>
                  ) : (
                    <span className="text-danger">{(previewHost(resendMxHost) as { ok: false; error: string }).error}</span>
                  )}
                </p>
              </div>
              <div className="space-y-1.5 sm:col-span-6">
                <Label htmlFor="resend-mx-server">Mail Server (MX Target)</Label>
                <Input
                  id="resend-mx-server"
                  value={resendMxServer}
                  onChange={(e) => setResendMxServer(e.target.value)}
                  placeholder="feedback-smtp.us-east-1.amazonses.com"
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="resend-mx-prio">Priority</Label>
                <Input
                  id="resend-mx-prio"
                  type="number"
                  value={resendMxPriority}
                  onChange={(e) => setResendMxPriority(e.target.value)}
                  className="font-mono"
                />
              </div>
            </div>

            {/* Optional DMARC */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="space-y-1.5 sm:col-span-5">
                <Label htmlFor="resend-dmarc-host">DMARC Host (Optional TXT)</Label>
                <Input
                  id="resend-dmarc-host"
                  value={resendDmarcHost}
                  onChange={(e) => setResendDmarcHost(e.target.value)}
                  placeholder="_dmarc"
                  className="font-mono"
                />
                <p className="text-[11px] text-muted-foreground">
                  {previewHost(resendDmarcHost).ok ? (
                    <>Resolves to: <span className="font-mono text-foreground">{(previewHost(resendDmarcHost) as { ok: true; fqdn: string }).fqdn}</span></>
                  ) : (
                    <span className="text-danger">{(previewHost(resendDmarcHost) as { ok: false; error: string }).error}</span>
                  )}
                </p>
              </div>
              <div className="space-y-1.5 sm:col-span-7">
                <Label htmlFor="resend-dmarc-val">DMARC Policy</Label>
                <Input
                  id="resend-dmarc-val"
                  value={resendDmarcValue}
                  onChange={(e) => setResendDmarcValue(e.target.value)}
                  placeholder="v=DMARC1; p=none;"
                  className="font-mono"
                />
              </div>
            </div>

            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={busyKey === "resend-all"}
              onClick={handleSaveResendAll}
            >
              {busyKey === "resend-all" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Resend DNS Records
            </Button>
          </div>
        )}

        {/* User's root-level verification records for this subdomain */}
        {verifications.length > 0 && (
          <div className="space-y-2.5 border-t border-border pt-4">
            <h3 className="flex items-center gap-2 text-sm font-medium text-foreground">
              <ShieldCheck className="h-4 w-4" /> Platform Ownership Verifications
            </h3>
            <div className="space-y-2">
              {verifications.map((ver) => (
                <div
                  key={ver.id}
                  className="flex flex-col gap-2 rounded-2xl border border-border bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="uppercase font-mono text-[10px]">
                        {ver.provider}
                      </Badge>
                      <Badge
                        variant={
                          ver.status === "ACTIVE"
                            ? "success"
                            : ver.status === "PENDING_APPROVAL"
                              ? "warning"
                              : "destructive"
                        }
                        className="text-[10px]"
                      >
                        {ver.status === "ACTIVE" && <CheckCircle2 className="mr-1 h-3 w-3" />}
                        {ver.status === "PENDING_APPROVAL" && <Clock className="mr-1 h-3 w-3" />}
                        {ver.status.replace("_", " ")}
                      </Badge>
                      <span className="font-mono text-xs text-foreground">{ver.fqdn}</span>
                      <span className="text-xs text-muted-foreground">→ {ver.targetHostname}</span>
                    </div>
                    <p className="break-all font-mono text-xs text-muted-foreground">{ver.value}</p>
                    {ver.reviewNote && (
                      <p className="text-xs text-subtle-foreground">Admin note: {ver.reviewNote}</p>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleDeleteVerification(ver)}
                    disabled={deletingVerId === ver.id}
                    className="self-start border-danger/30 text-danger hover:bg-danger-muted sm:self-center"
                  >
                    {deletingVerId === ver.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    Delete
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
