"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Check, ChevronRight, Loader2, Search } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { isValidSubdomain, isReservedName } from "@/lib/utils";
import { validateNameservers } from "@/lib/validate-nameservers";

const STEPS = ["Name", "Setup", "Verify", "Rules", "Done"];

export default function NewSubdomainPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [domain, setDomain] = useState("");
  const [availableDomains, setAvailableDomains] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [nameAvailable, setNameAvailable] = useState<boolean | null>(null);
  const [dnsMode, setDnsMode] = useState<"STANDARD" | "DELEGATED">("STANDARD");
  const [target, setTarget] = useState("");
  const [type, setType] = useState("CNAME");
  const [proxied, setProxied] = useState(false);
  const [nameservers, setNameservers] = useState<string[]>([""]);

  const [fullName, setFullName] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [purpose, setPurpose] = useState("Personal");

  const [agreedRules, setAgreedRules] = useState(false);
  const [agreedEnforcement, setAgreedEnforcement] = useState(false);
  const [acceptedAgreements, setAcceptedAgreements] = useState<Set<string>>(new Set());
  const [kycVerified, setKycVerified] = useState(false);

  const [error, setError] = useState("");
  const [upgradeUrl, setUpgradeUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/domains")
      .then((r) => r.json())
      .then((data) => {
        if (data.domains?.length) {
          setAvailableDomains(data.domains);
          setDomain(data.defaultDomain ?? data.domains[0]);
        }
      })
      .catch(() => {});

    fetch("/api/user/agreements")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const list = (data?.agreements ?? []) as Array<{ agreement_type?: string }>;
        if (list.length > 0) {
          setAcceptedAgreements(new Set(list.map((a) => a.agreement_type).filter(Boolean) as string[]));
        }
      })
      .catch(() => {});

    fetch("/api/user/kyc")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const verification = data?.verification as
          | {
              verification_status?: string;
              full_name?: string;
              date_of_birth?: string;
              address?: string;
              phone?: string;
              purpose?: string;
            }
          | null
          | undefined;
        if (!verification) return;
        if (verification.verification_status === "verified") {
          setKycVerified(true);
        }
        if (verification.full_name) setFullName((prev) => prev || verification.full_name || "");
        if (verification.date_of_birth) setDateOfBirth((prev) => prev || verification.date_of_birth || "");
        if (verification.address) setAddress((prev) => prev || verification.address || "");
        if (verification.phone) setPhone((prev) => prev || verification.phone || "");
        if (verification.purpose) setPurpose((prev) => prev || verification.purpose || "");
      })
      .catch(() => {});
  }, []);

  function checkAvailability() {
    if (!name) {
      setError("Enter a subdomain name first");
      return;
    }
    if (!isValidSubdomain(name)) {
      setError("Invalid subdomain name. Use only lowercase letters, numbers, and hyphens.");
      setNameAvailable(false);
      return;
    }
    if (isReservedName(name)) {
      setError("This subdomain name is reserved.");
      setNameAvailable(false);
      return;
    }
    setNameAvailable(true);
    setError("");
  }

  function validateStep1() {
    if (!name) {
      setError("Subdomain name is required");
      return false;
    }
    if (!isValidSubdomain(name)) {
      setError("Invalid subdomain name. Use only lowercase letters, numbers, and hyphens (cannot start or end with a hyphen).");
      return false;
    }
    if (isReservedName(name)) {
      setError("This subdomain name is reserved.");
      return false;
    }
    setError("");
    return true;
  }

  function validateStep2() {
    if (dnsMode === "STANDARD" && !target) {
      setError("Target is required for standard DNS mode");
      return false;
    }
    if (dnsMode === "DELEGATED") {
      const result = validateNameservers(nameservers);
      if (!result.ok) {
        setError(result.error);
        return false;
      }
      setNameservers(result.nameservers);
    }
    setError("");
    return true;
  }

  function validateStep3() {
    if (kycVerified) {
      setError("");
      return true;
    }
    if (!fullName.trim()) {
      setError("Full name is required");
      return false;
    }
    if (!dateOfBirth.trim()) {
      setError("Date of birth is required");
      return false;
    }
    if (!address.trim()) {
      setError("Address is required");
      return false;
    }
    if (!phone.trim()) {
      setError("Mobile number is required");
      return false;
    }
    if (!purpose.trim()) {
      setError("Purpose is required");
      return false;
    }
    setError("");
    return true;
  }

  function goNext() {
    if (step === 0 && !validateStep1()) return;
    if (step === 1) {
      if (!validateStep2()) return;
      setError("");
      setStep(kycVerified ? 3 : 2);
      return;
    }
    if (step === 2 && !validateStep3()) return;
    setError("");
    setStep((s) => Math.min(s + 1, 4));
  }

  function goBack() {
    setError("");
    if (step === 3 && kycVerified) {
      setStep(1);
      return;
    }
    setStep((s) => Math.max(s - 1, 0));
  }

  async function handleSubmit() {
    if (!agreedRules || !agreedEnforcement) {
      setError("You must agree to both rules before launching");
      setUpgradeUrl(null);
      return;
    }
    setError("");
    setUpgradeUrl(null);
    setLoading(true);
    try {
      if (!kycVerified) {
        const kycRes = await fetch("/api/user/kyc", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fullName, dateOfBirth, address, phone, purpose }),
        });
        if (!kycRes.ok) {
          const kycErr = await kycRes.json().catch(() => ({}));
          setError(kycErr.error || `Identity verification failed (${kycRes.status})`);
          return;
        }
      }
      const nextAccepted = new Set(acceptedAgreements);
      for (const agreementType of ["aup", "terms_of_service"]) {
        if (!nextAccepted.has(agreementType)) {
          const agRes = await fetch("/api/user/agreements", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ agreementType }),
          }).catch(() => null);
          if (agRes?.ok) nextAccepted.add(agreementType);
        }
      }
      setAcceptedAgreements(nextAccepted);
      const res = await fetch("/api/subdomains", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          target,
          type,
          proxied,
          domain,
          dnsMode,
          nameservers: dnsMode === "DELEGATED" ? nameservers.filter((ns) => ns.trim()) : undefined,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || `Failed to create subdomain (${res.status})`);
        setUpgradeUrl(data.upgradeUrl || (res.status === 429 || res.status === 403 ? "/dashboard/upgrade" : null));
        return;
      }
      const data = await res.json();
      setCreatedId(data.subdomain?.id || null);
      router.refresh();
      setStep(4);
    } catch {
      setError("An unexpected error occurred");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <div className="flex items-center gap-3">
        <Link
          href="/dashboard/subdomains"
          aria-label="Back to subdomains"
          className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-xl font-medium tracking-tight">New Subdomain</h1>
          <p className="text-sm text-muted-foreground">Claim and configure a SubDNS hostname</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-y-2">
        {STEPS.map((label, i) => (
          <div key={label} className="flex items-center">
            <div className="flex items-center gap-1.5">
              <div
                className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-medium ${
                  i < step
                    ? "bg-primary text-primary-foreground"
                    : i === step
                      ? "border-2 border-foreground text-foreground"
                      : "border border-border text-muted-foreground"
                }`}
              >
                {i < step ? <Check className="h-3.5 w-3.5" /> : i + 1}
              </div>
              <span className={`text-xs ${i === step ? "font-medium text-foreground" : "text-muted-foreground"}`}>
                {label}
              </span>
            </div>
            {i < STEPS.length - 1 && (
              <ChevronRight className="mx-1.5 h-4 w-4 text-muted-foreground/50 sm:mx-2" />
            )}
          </div>
        ))}
      </div>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-danger-muted px-4 py-3 text-sm text-danger">
          <span>{error}</span>
          {upgradeUrl && (
            <Link href={upgradeUrl} className="font-medium underline underline-offset-2">
              Upgrade Plan
            </Link>
          )}
        </div>
      )}

      {step === 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Choose Your Name</CardTitle>
            <CardDescription>Pick a subdomain name for your project</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="sub-name">Subdomain</Label>
              <div className="flex items-center gap-2">
                <Input
                  id="sub-name"
                  placeholder="your-name"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
                    setNameAvailable(null);
                  }}
                  required
                  maxLength={63}
                  className="font-mono"
                />
                {availableDomains.length > 1 ? (
                  <select
                    aria-label="Root domain"
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    className="h-10 shrink-0 rounded-xl border border-border bg-card px-3 text-sm text-foreground"
                  >
                    {availableDomains.map((d) => (
                      <option key={d} value={d}>.{d}</option>
                    ))}
                  </select>
                ) : (
                  <span className="shrink-0 text-sm text-muted-foreground">.{domain || "m2hio.in"}</span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">Lowercase letters, numbers, and hyphens only. Max 63 characters.</p>
            </div>
            <Button
              variant="secondary"
              onClick={checkAvailability}
              disabled={!name}
              className="w-full"
            >
              <Search className="h-4 w-4" />
              Check Availability
            </Button>
            {nameAvailable === true && (
              <p className="text-sm text-success">{name}.{domain || "m2hio.in"} is available!</p>
            )}
            {nameAvailable === false && !error && (
              <p className="text-sm text-danger">This name is not available. Try another.</p>
            )}
          </CardContent>
          <CardFooter>
            <Button onClick={goNext} className="ml-auto">Next: Choose Setup</Button>
          </CardFooter>
        </Card>
      )}

      {step === 1 && (
        <Card>
          <CardHeader>
            <CardTitle>Choose Your Setup</CardTitle>
            <CardDescription>Select how DNS is managed for this subdomain</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>DNS Mode</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={() => setDnsMode("STANDARD")}
                  className={`flex-1 rounded-2xl border px-3.5 py-3 text-left text-sm transition-colors ${
                    dnsMode === "STANDARD"
                      ? "border-foreground bg-surface-subtle text-foreground"
                      : "border-border hover:border-border-strong"
                  }`}
                >
                  <span className="block font-medium">Standard</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Direct traffic using standard IP or CNAME records.
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setDnsMode("DELEGATED")}
                  className={`flex-1 rounded-2xl border px-3.5 py-3 text-left text-sm transition-colors ${
                    dnsMode === "DELEGATED"
                      ? "border-foreground bg-surface-subtle text-foreground"
                      : "border-border hover:border-border-strong"
                  }`}
                >
                  <span className="block font-medium">Advanced (Delegation)</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Use your own external hosting nameservers.
                  </span>
                </button>
              </div>
            </div>

            {dnsMode === "STANDARD" ? (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="sub-target">Target</Label>
                  <Input
                    id="sub-target"
                    placeholder="your-app.onrender.com"
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                    className="font-mono"
                  />
                  <p className="text-xs text-muted-foreground">IP address (A) or hostname (CNAME) your subdomain points to</p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sub-type">Record Type</Label>
                  <select
                    id="sub-type"
                    value={type}
                    onChange={(e) => setType(e.target.value)}
                    className="flex h-10 w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground"
                  >
                    <option value="A">A - IPv4 address</option>
                    <option value="AAAA">AAAA - IPv6 address</option>
                    <option value="CNAME">CNAME - Canonical name</option>
                  </select>
                </div>
                <label className="flex cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={proxied}
                    onChange={(e) => setProxied(e.target.checked)}
                    className="h-4 w-4 rounded border-border accent-primary"
                  />
                  <span className="text-sm">Proxy through Cloudflare (orange cloud)</span>
                </label>
              </>
            ) : (
              <div className="space-y-2">
                <Label>Nameservers</Label>
                {nameservers.map((ns, i) => (
                  <div key={i} className="flex gap-2">
                    <Input
                      placeholder={`ns${i + 1}.example.com`}
                      value={ns}
                      onChange={(e) => {
                        const next = [...nameservers];
                        next[i] = e.target.value;
                        setNameservers(next);
                      }}
                      className="font-mono"
                    />
                    {nameservers.length > 1 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={() => setNameservers(nameservers.filter((_, j) => j !== i))}
                      >
                        ×
                      </Button>
                    )}
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setNameservers([...nameservers, ""])}
                >
                  + Add nameserver
                </Button>
                <p className="text-xs text-muted-foreground">The nameservers where your DNS records are managed</p>
              </div>
            )}
          </CardContent>
          <CardFooter className="flex justify-between">
            <Button variant="ghost" onClick={goBack}>Back</Button>
            <Button onClick={goNext}>
              {kycVerified ? "Next: Agree to Rules" : "Next: Identity Verification"}
            </Button>
          </CardFooter>
        </Card>
      )}

      {step === 2 && (
        <Card>
          <CardHeader>
            <CardTitle>Identity Verification</CardTitle>
            <CardDescription>We need a few details before creating your subdomain</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="kyc-name">Full Name</Label>
              <Input id="kyc-name" placeholder="Jane Doe" value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kyc-dob">Date of Birth</Label>
              <Input id="kyc-dob" type="date" value={dateOfBirth} onChange={(e) => setDateOfBirth(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kyc-address">Address</Label>
              <Input id="kyc-address" placeholder="123 Main St, City" value={address} onChange={(e) => setAddress(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kyc-phone">Phone Number</Label>
              <Input id="kyc-phone" type="tel" placeholder="+1 (555) 123-4567" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kyc-purpose">Purpose</Label>
              <select
                id="kyc-purpose"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                className="flex h-10 w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground"
              >
                <option value="Personal">Personal</option>
                <option value="Business">Business</option>
                <option value="Portfolio">Portfolio</option>
                <option value="Project">Project</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </CardContent>
          <CardFooter className="flex justify-between">
            <Button variant="ghost" onClick={goBack}>Back</Button>
            <Button onClick={goNext}>Next: Agree to Rules</Button>
          </CardFooter>
        </Card>
      )}

      {step === 3 && (
        <Card>
          <CardHeader>
            <CardTitle>Agree to Rules</CardTitle>
            <CardDescription>You must agree to our terms before launching</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-border p-4 transition-colors hover:border-border-strong">
              <input
                type="checkbox"
                checked={agreedRules}
                onChange={(e) => setAgreedRules(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
              />
              <span className="text-sm">
                I will not use this subdomain for spam, scams, or phishing.{" "}
                <Link href="/legal/aup" className="text-accent underline">View Acceptable Use Policy →</Link>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-border p-4 transition-colors hover:border-border-strong">
              <input
                type="checkbox"
                checked={agreedEnforcement}
                onChange={(e) => setAgreedEnforcement(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
              />
              <span className="text-sm">
                I understand SubDNS can instantly delete my site if I break the{" "}
                <Link href="/legal/terms" className="text-accent underline">Terms of Service</Link>.{" "}
                Read our <Link href="/legal/privacy" className="text-accent underline">Privacy Policy</Link>.
              </span>
            </label>
          </CardContent>
          <CardFooter className="flex justify-between">
            <Button variant="ghost" onClick={goBack} disabled={loading}>Back</Button>
            <Button onClick={handleSubmit} disabled={loading}>
              {loading ? <><Loader2 className="h-4 w-4 animate-spin" /> Launching...</> : "Launch Subdomain"}
            </Button>
          </CardFooter>
        </Card>
      )}

      {step === 4 && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-success-muted text-success">
                <Check className="h-5 w-5" />
              </div>
              <div>
                <CardTitle>Review &amp; Done</CardTitle>
                <CardDescription>Your subdomain is being configured</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-3 rounded-2xl bg-surface-subtle p-4">
              <div className="flex justify-between gap-4 text-sm">
                <span className="text-muted-foreground">Subdomain</span>
                <span className="font-mono font-medium">{name}.{domain}</span>
              </div>
              <div className="flex justify-between gap-4 text-sm">
                <span className="text-muted-foreground">DNS Mode</span>
                <span>{dnsMode === "STANDARD" ? "Standard (Cloudflare managed)" : "Delegated (custom nameservers)"}</span>
              </div>
              {dnsMode === "STANDARD" && (
                <>
                  <div className="flex justify-between gap-4 text-sm">
                    <span className="text-muted-foreground">Target</span>
                    <span className="font-mono">{target}</span>
                  </div>
                  <div className="flex justify-between gap-4 text-sm">
                    <span className="text-muted-foreground">Record Type</span>
                    <span>{type}</span>
                  </div>
                  <div className="flex justify-between gap-4 text-sm">
                    <span className="text-muted-foreground">Proxied</span>
                    <span>{proxied ? "Yes" : "No"}</span>
                  </div>
                </>
              )}
              {dnsMode === "DELEGATED" && (
                <div className="flex justify-between gap-4 text-sm">
                  <span className="text-muted-foreground">Nameservers</span>
                  <span className="text-right font-mono">{nameservers.filter((ns) => ns.trim()).join(", ")}</span>
                </div>
              )}
            </div>
            <p className="text-sm text-muted-foreground">DNS propagation may take a few minutes.</p>
          </CardContent>
          <CardFooter className="flex gap-3">
            <Button variant="outline" onClick={() => router.push("/dashboard/subdomains")}>
              Back to Subdomains
            </Button>
            {createdId && (
              <Button onClick={() => router.push(`/dashboard/subdomains/${createdId}`)}>
                View Details
              </Button>
            )}
          </CardFooter>
        </Card>
      )}
    </div>
  );
}
