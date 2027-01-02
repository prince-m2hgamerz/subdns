"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Lock,
  Plus,
  RefreshCw,
  Download,
  Trash2,
  KeyRound,
  RotateCw,
  ShieldCheck,
  AlertTriangle,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState, LoadingState } from "@/components/ui/state";

interface AcmeChallengeInfo {
  domain: string;
  recordName: string;
  cleanedUp: boolean;
  provisioned: boolean;
}

interface AcmeCertificate {
  id: string;
  subdomainId: string | null;
  domain: string;
  commonName: string;
  sanDomains: string[];
  environment: "staging" | "production";
  status:
    | "PENDING_CHALLENGE"
    | "VERIFYING"
    | "ISSUED"
    | "RENEWING"
    | "EXPIRED"
    | "FAILED"
    | "REVOKED";
  hasCertificate: boolean;
  hasPrivateKey: boolean;
  serialNumber: string | null;
  fingerprintSha256: string | null;
  issuedAt: string | null;
  expiresAt: string | null;
  lastError: string | null;
  retryCount: number;
  challenges: AcmeChallengeInfo[];
  createdAt: string;
  updatedAt: string;
}

interface SubdomainOption {
  id: string;
  name: string;
  domain: string;
  fullDomain?: string;
  full_domain?: string;
  status?: string;
}

function getSubdomainFqdn(sub: SubdomainOption): string {
  return (
    sub.fullDomain ||
    sub.full_domain ||
    (sub.name && sub.domain ? `${sub.name}.${sub.domain}` : sub.name || "")
  );
}

const STATUS_VARIANT: Record<
  AcmeCertificate["status"],
  "default" | "success" | "warning" | "destructive" | "info" | "outline"
> = {
  PENDING_CHALLENGE: "info",
  VERIFYING: "info",
  RENEWING: "warning",
  ISSUED: "success",
  EXPIRED: "warning",
  FAILED: "destructive",
  REVOKED: "outline",
};

export default function CertificatesPage() {
  const [certs, setCerts] = useState<AcmeCertificate[]>([]);
  const [subdomains, setSubdomains] = useState<SubdomainOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [allowed, setAllowed] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [configError, setConfigError] = useState<string | null>(null);
  const [environment, setEnvironment] = useState<"staging" | "production">("staging");
  const [limit, setLimit] = useState<number>(0);
  const [planName, setPlanName] = useState<string>("BRONZE");

  const [showCreate, setShowCreate] = useState(false);
  const [selectedSubdomainId, setSelectedSubdomainId] = useState("");
  const [commonName, setCommonName] = useState("");
  const [sanDomainsText, setSanDomainsText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [upgradeUrl, setUpgradeUrl] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [certRes, subRes] = await Promise.all([
        fetch("/api/certificates/acme"),
        fetch("/api/subdomains"),
      ]);
      const certData = await certRes.json().catch(() => ({}));
      const subData = await subRes.json().catch(() => ({}));

      if (!certRes.ok) {
        setError(certData.error || `Failed to load certificates (${certRes.status})`);
        setUpgradeUrl(certData.upgradeUrl ?? null);
      } else {
        setCerts(certData.certificates ?? []);
        setAllowed(Boolean(certData.allowed));
        setConfigured(certData.configured !== false);
        setConfigError(certData.configError ?? null);
        setEnvironment(certData.environment === "production" ? "production" : "staging");
        setLimit(typeof certData.limit === "number" ? certData.limit : 0);
        setPlanName(typeof certData.plan === "string" ? certData.plan : "BRONZE");
      }

      if (subRes.ok && Array.isArray(subData.subdomains)) {
        setSubdomains(subData.subdomains);
      }
    } catch {
      setError("Failed to load ACME certificate inventory.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/certificates/acme"), fetch("/api/subdomains")])
      .then(async ([certRes, subRes]) => {
        const certData = await certRes.json().catch(() => ({}));
        const subData = await subRes.json().catch(() => ({}));
        if (!active) return;

        if (!certRes.ok) {
          setError(certData.error || `Failed to load certificates (${certRes.status})`);
          setUpgradeUrl(certData.upgradeUrl ?? null);
        } else {
          setCerts(certData.certificates ?? []);
          setAllowed(Boolean(certData.allowed));
          setConfigured(certData.configured !== false);
          setConfigError(certData.configError ?? null);
          setEnvironment(certData.environment === "production" ? "production" : "staging");
          setLimit(typeof certData.limit === "number" ? certData.limit : 0);
          setPlanName(typeof certData.plan === "string" ? certData.plan : "BRONZE");
        }

        if (subRes.ok && Array.isArray(subData.subdomains)) {
          setSubdomains(subData.subdomains);
        }
      })
      .catch(() => {
        if (active) setError("Failed to load ACME certificate inventory.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSelectSubdomain = (subId: string) => {
    const prevSub = subdomains.find((s) => s.id === selectedSubdomainId);
    const prevFqdn = prevSub ? getSubdomainFqdn(prevSub) : "";
    setSelectedSubdomainId(subId);
    const sub = subdomains.find((s) => s.id === subId);
    if (sub && (!commonName || commonName === prevFqdn)) {
      setCommonName(getSubdomainFqdn(sub));
    } else if (!subId && commonName === prevFqdn) {
      setCommonName("");
    }
  };

  const handleRequestCert = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");
    setUpgradeUrl(null);
    setSubmitting(true);

    try {
      const sanDomains = sanDomainsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await fetch("/api/certificates/acme", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(selectedSubdomainId ? { subdomainId: selectedSubdomainId } : {}),
          ...(commonName.trim() ? { commonName: commonName.trim() } : {}),
          ...(sanDomains.length > 0 ? { sanDomains } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || `Certificate request failed (${res.status})`);
        setUpgradeUrl(
          data.upgradeUrl || (res.status === 403 || res.status === 429 ? "/dashboard/upgrade" : null),
        );
        return;
      }

      setNotice(
        `ACME DNS-01 order started for ${data.certificate?.commonName}. _acme-challenge TXT record provisioned — click "Verify & Issue" once propagated.`,
      );
      setShowCreate(false);
      setSelectedSubdomainId("");
      setCommonName("");
      setSanDomainsText("");
      await loadData();
    } catch {
      setError("Failed to submit certificate request.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAction = async (
    id: string,
    action: "advance" | "retry" | "renew",
  ) => {
    setError("");
    setNotice("");
    setBusyId(id);
    try {
      const res = await fetch(`/api/certificates/acme/${encodeURIComponent(id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || `Action failed (${res.status})`);
      } else {
        setNotice(data.message || "Certificate updated.");
      }
      await loadData();
    } catch {
      setError("Request failed while communicating with ACME service.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setError("");
    setNotice("");
    setBusyId(id);
    try {
      const res = await fetch(`/api/certificates/acme/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || `Failed to revoke certificate (${res.status})`);
        return;
      }
      setNotice("Certificate revoked and any pending challenge TXT records cleaned up.");
      await loadData();
    } catch {
      setError("Failed to revoke certificate.");
    } finally {
      setBusyId(null);
    }
  };

  const downloadPem = async (
    id: string,
    format: "fullchain" | "cert" | "chain" | "private_key",
  ) => {
    if (
      format === "private_key" &&
      !window.confirm(
        "You are about to download the decrypted TLS private key. Keep this file strictly confidential and never commit it to source control. Continue?",
      )
    ) {
      return;
    }

    setError("");
    try {
      const res = await fetch(
        `/api/certificates/acme/${encodeURIComponent(id)}/download?format=${format}`,
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || `Download failed (${res.status})`);
        return;
      }
      const blob = await res.blob();
      const cd = res.headers.get("content-disposition") || "";
      const match = cd.match(/filename="([^"]+)"/);
      const filename = match?.[1] || `certificate-${format}.pem`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError("Download failed.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-medium tracking-tight text-foreground">
              ACME TLS Certificates
            </h1>
            <Badge variant={environment === "production" ? "success" : "info"}>
              Let&apos;s Encrypt {environment === "production" ? "Production" : "Staging"}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Automated DNS-01 TLS/X.509 certificates including wildcards via Cloudflare TXT challenges
            {limit > 0 ? ` (${certs.length}/${limit} active on ${planName})` : ` (${planName} plan)`}
          </p>
        </div>
        {allowed && (
          <Button
            variant="primary"
            size="sm"
            onClick={() => setShowCreate(!showCreate)}
            disabled={!configured}
          >
            <Plus className="h-4 w-4" /> Request Certificate
          </Button>
        )}
      </div>

      {!allowed && !loading && (
        <Card className="border-warning/40 bg-warning-muted/30">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4">
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                ACME TLS Certificates require Silver or Gold
              </p>
              <p className="text-xs text-muted-foreground">
                Upgrade from Bronze to Silver (up to 5 certificates) or Gold (up to 25 certificates)
                to issue automated wildcard and standard TLS certificates.
              </p>
            </div>
            <Link href="/dashboard/upgrade" className={buttonVariants({ variant: "primary", size: "sm" })}>
              Upgrade Plan
            </Link>
          </CardContent>
        </Card>
      )}

      {!configured && !loading && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-warning/40 bg-warning-muted/30 px-4 py-3 text-sm text-warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">ACME server configuration incomplete</p>
            <p className="text-xs opacity-90">
              {configError ||
                "Set ACME_ENCRYPTION_KEY (32-byte hex/base64) in your server environment to enable encrypted private key storage."}
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-danger-muted px-4 py-3 text-sm text-danger">
          <span>{error}</span>
          {upgradeUrl && (
            <Link href={upgradeUrl} className={buttonVariants({ variant: "primary", size: "sm" })}>
              Upgrade Plan
            </Link>
          )}
        </div>
      )}

      {notice && (
        <div className="rounded-2xl border border-success/30 bg-success-muted/40 px-4 py-3 text-sm text-success">
          {notice}
        </div>
      )}

      {showCreate && allowed && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Request DNS-01 Certificate</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleRequestCert} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="acme-subdomain">Owned Subdomain</Label>
                <select
                  id="acme-subdomain"
                  value={selectedSubdomainId}
                  onChange={(e) => handleSelectSubdomain(e.target.value)}
                  className="flex h-10 w-full rounded-xl border border-border-strong bg-input px-3.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="" className="bg-input text-foreground">
                    Select a subdomain (optional if entering FQDN)
                  </option>
                  {subdomains.map((s) => {
                    const fqdn = getSubdomainFqdn(s);
                    const suspended = s.status === "SUSPENDED";
                    return (
                      <option
                        key={s.id}
                        value={s.id}
                        disabled={suspended}
                        className="bg-input text-foreground"
                      >
                        {fqdn}
                        {suspended ? " (Suspended)" : ""}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="acme-cn">Common Name (supports wildcard like *.app.m2hio.in)</Label>
                <Input
                  id="acme-cn"
                  placeholder="app.m2hio.in or *.app.m2hio.in"
                  value={commonName}
                  onChange={(e) => setCommonName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="acme-sans">Additional SANs (optional, comma-separated)</Label>
                <Input
                  id="acme-sans"
                  placeholder="api.app.m2hio.in, *.app.m2hio.in"
                  value={sanDomainsText}
                  onChange={(e) => setSanDomainsText(e.target.value)}
                />
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowCreate(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={submitting}>
                  {submitting ? "Provisioning TXT..." : "Start DNS-01 Issuance"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <LoadingState label="Loading ACME certificates..." rows={3} />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Issued & Pending Certificates</CardTitle>
          </CardHeader>
          <CardContent>
            {certs.length === 0 ? (
              <EmptyState
                icon={Lock}
                title="No ACME certificates yet"
                description="Request an automated DNS-01 certificate for your owned subdomains or wildcard hosts."
              />
            ) : (
              <div className="space-y-3">
                {certs.map((cert) => {
                  const isBusy = busyId === cert.id;
                  return (
                    <div
                      key={cert.id}
                      className="rounded-xl border border-border px-4 py-3.5 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-mono text-sm font-medium text-foreground">
                              {cert.commonName}
                            </p>
                            <Badge variant={STATUS_VARIANT[cert.status]}>{cert.status}</Badge>
                            <Badge variant="outline">{cert.environment}</Badge>
                          </div>
                          {cert.sanDomains.length > 1 && (
                            <p className="text-xs text-muted-foreground">
                              SANs: {cert.sanDomains.join(", ")}
                            </p>
                          )}
                          <div className="flex flex-wrap gap-3 text-xs text-subtle-foreground">
                            {cert.issuedAt && (
                              <span>Issued: {new Date(cert.issuedAt).toLocaleDateString()}</span>
                            )}
                            {cert.expiresAt && (
                              <span>Expires: {new Date(cert.expiresAt).toLocaleDateString()}</span>
                            )}
                            {cert.fingerprintSha256 && (
                              <span className="font-mono">
                                SHA-256: {cert.fingerprintSha256.slice(0, 18)}...
                              </span>
                            )}
                          </div>
                          {cert.lastError && (
                            <p className="text-xs text-danger">Last error: {cert.lastError}</p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {(cert.status === "PENDING_CHALLENGE" || cert.status === "RENEWING") && (
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => handleAction(cert.id, "advance")}
                            >
                              <ShieldCheck className="h-3.5 w-3.5" />
                              {isBusy ? "Checking..." : "Verify & Issue"}
                            </Button>
                          )}
                          {cert.status === "FAILED" && (
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => handleAction(cert.id, "retry")}
                            >
                              <RotateCw className="h-3.5 w-3.5" /> Retry
                            </Button>
                          )}
                          {(cert.status === "ISSUED" || cert.status === "EXPIRED") && (
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => handleAction(cert.id, "renew")}
                            >
                              <RefreshCw className="h-3.5 w-3.5" /> Renew
                            </Button>
                          )}
                          {cert.hasCertificate && (
                            <>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => downloadPem(cert.id, "fullchain")}
                              >
                                <Download className="h-3.5 w-3.5" /> Fullchain
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => downloadPem(cert.id, "cert")}
                              >
                                Cert
                              </Button>
                            </>
                          )}
                          {cert.hasPrivateKey && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => downloadPem(cert.id, "private_key")}
                            >
                              <KeyRound className="h-3.5 w-3.5" /> Private Key
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="icon-sm"
                            className="border-danger/30 text-danger hover:bg-danger-muted hover:text-danger"
                            aria-label="Revoke certificate"
                            disabled={isBusy}
                            onClick={() => handleDelete(cert.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
