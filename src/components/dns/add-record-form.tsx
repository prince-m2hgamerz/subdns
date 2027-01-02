"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "@/components/ui/use-toast";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Loader2, Plus } from "lucide-react";
import { PresetSelector } from "./preset-selector";

const TTL_OPTIONS = [
  { label: "Auto", value: "1" },
  { label: "60 (1m)", value: "60" },
  { label: "300 (5m)", value: "300" },
  { label: "3600 (1h)", value: "3600" },
  { label: "86400 (1d)", value: "86400" },
];

export function AddRecordForm({
  subdomainId,
  subdomainName,
  domain,
  onAdded,
}: {
  subdomainId: string;
  subdomainName: string;
  domain?: string;
  onAdded: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState("A");
  const [name, setName] = useState("@");
  const [content, setContent] = useState("");
  const [ttl, setTtl] = useState("1");
  const [priority, setPriority] = useState("");
  const [proxied, setProxied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState("");
  const [upgradeUrl, setUpgradeUrl] = useState<string | null>(null);

  const [srvService, setSrvService] = useState("");
  const [srvProtocol, setSrvProtocol] = useState("_tcp");
  const [srvWeight, setSrvWeight] = useState("1");
  const [srvPort, setSrvPort] = useState("");

  const isSrv = type === "SRV";
  const showPriority = type === "MX" || isSrv;
  const showProxied = type === "A" || type === "AAAA" || type === "CNAME";

  const resolvedPreviewHost = (() => {
    const base = domain ? `${subdomainName}.${domain}` : subdomainName;
    if (isSrv) {
      const label = [srvService.trim(), srvProtocol.trim()].filter(Boolean).join(".");
      return label ? `${label}.${base}` : base;
    }
    const clean = name.trim().replace(/\.+$/, "");
    if (!clean || clean === "@" || clean === subdomainName || clean === base) return base;
    if (clean.endsWith(`.${base}`) || clean.endsWith(`.${subdomainName}`)) {
      return clean.endsWith(`.${base}`) ? clean : `${clean}.${domain || ""}`.replace(/\.$/, "");
    }
    return `${clean}.${base}`;
  })();

  const resolveApiName = () => {
    if (isSrv) return `${srvService.trim()}.${srvProtocol}.${subdomainName}`;
    const clean = name.trim();
    if (!clean || clean === "@") return subdomainName;
    return clean;
  };

  const getContent = () => {
    if (isSrv) return `${priority || "10"} ${srvWeight} ${srvPort} ${content}`;
    return content;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content) {
      toast({ title: "Missing fields", description: "Content is required.", variant: "destructive" });
      return;
    }
    if (isSrv) {
      if (!srvPort) {
        toast({ title: "Missing field", description: "Port is required for SRV records.", variant: "destructive" });
        return;
      }
      if (!srvService.startsWith("_")) {
        toast({ title: "Invalid service", description: "Service must start with _ (e.g. _sip, _xmpp).", variant: "destructive" });
        return;
      }
    }

    setLoading(true);
    setFormError("");
    setUpgradeUrl(null);
    try {
      const res = await fetch("/api/dns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subdomainId,
          type,
          name: resolveApiName(),
          content: getContent(),
          ttl: showProxied && proxied ? 1 : (parseInt(ttl) || 1),
          ...(showPriority && priority ? { priority: parseInt(priority) } : {}),
          proxied: showProxied ? proxied : false,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const errMsg = data.error || `Failed to add record (${res.status})`;
        setFormError(errMsg);
        setUpgradeUrl(data.upgradeUrl || (res.status === 429 || res.status === 403 ? "/dashboard/upgrade" : null));
        throw new Error(errMsg);
      }
      toast({ title: "Record added", variant: "success" });
      setName("@");
      setContent("");
      setType("A");
      setPriority("");
      setProxied(false);
      setSrvService("");
      setSrvProtocol("_tcp");
      setSrvWeight("1");
      setSrvPort("");
      setOpen(false);
      onAdded();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to add record";
      toast({ title: "Error", description: message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> Add Record
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Add DNS Record</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="mt-2 space-y-5">
            <PresetSelector
              subdomainName={subdomainName}
              onSelect={(p) => {
                setType(p.type);
                setContent(p.content);
                setTtl(String(p.ttl ?? "1"));
                setPriority(p.priority != null ? String(p.priority) : "");
                setProxied(p.proxied);
              }}
            />

            <hr className="border-border" />

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Type</Label>
                <Select value={type} onValueChange={setType}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {["A", "AAAA", "CNAME", "TXT", "MX", "SRV", "CAA"].map((t) => (
                      <SelectItem key={t} value={t}>
                        <Badge variant="outline" className="font-mono text-[10px] px-1.5 py-0">{t}</Badge>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>TTL</Label>
                <Select value={ttl} onValueChange={setTtl}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TTL_OPTIONS.map((t) => (
                      <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {!isSrv && (
              <div className="space-y-2">
                <Label htmlFor="add-record-name">Name (use @ for subdomain root)</Label>
                <Input
                  id="add-record-name"
                  placeholder="Use @ for root (e.g. www, _verify)"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="font-mono"
                />
                <p className="text-xs text-muted-foreground">
                  Full hostname: <span className="font-mono text-foreground">{resolvedPreviewHost}</span>
                </p>
              </div>
            )}

            {isSrv && (
              <>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>Service</Label>
                    <Input placeholder="_sip" value={srvService} onChange={(e) => setSrvService(e.target.value)} required />
                  </div>
                  <div className="space-y-2">
                    <Label>Protocol</Label>
                    <Select value={srvProtocol} onValueChange={setSrvProtocol}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="_tcp">TCP</SelectItem>
                        <SelectItem value="_udp">UDP</SelectItem>
                        <SelectItem value="_tls">TLS</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>Port</Label>
                    <Input placeholder="5060" value={srvPort} onChange={(e) => setSrvPort(e.target.value)} required />
                  </div>
                  <div className="space-y-2">
                    <Label>Weight</Label>
                    <Input placeholder="10" value={srvWeight} onChange={(e) => setSrvWeight(e.target.value)} />
                  </div>
                </div>
              </>
            )}

            {!isSrv && (
              <div className="space-y-2">
                <Label>Value *</Label>
                <Input
                  placeholder={
                    type === "A" ? "192.168.1.1"
                    : type === "AAAA" ? "2001:db8::1"
                    : type === "CNAME" ? "target.example.com"
                    : type === "MX" ? "mail.example.com"
                    : type === "TXT" ? "v=spf1 include:_spf.example.com ~all"
                    : type === "CAA" ? '0 issue "letsencrypt.org"'
                    : "value"
                  }
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  className="font-mono"
                  required
                />
              </div>
            )}

            {!isSrv && (
              <div className="space-y-2">
                <Label htmlFor="add-record-name">Name (use @ for subdomain root)</Label>
                <Input
                  id="add-record-name"
                  placeholder="Use @ for root (e.g. www, _verify)"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="font-mono"
                />
                <p className="text-xs text-muted-foreground">
                  Full hostname: <span className="font-mono text-foreground">{resolvedPreviewHost}</span>
                </p>
              </div>
            )}

            {isSrv && (
              <div className="space-y-2">
                <Label>Target</Label>
                <Input placeholder="sip.example.com" value={content} onChange={(e) => setContent(e.target.value)} className="font-mono" required />
                <p className="text-xs text-muted-foreground">
                  Format: priority weight port target → {priority || "10"} {srvWeight} {srvPort || "0"} {content || "target"}
                </p>
              </div>
            )}

            {showPriority && (
              <div className="space-y-2">
                <Label>Priority</Label>
                <Input type="number" placeholder="10" value={priority} onChange={(e) => setPriority(e.target.value)} />
              </div>
            )}

            {showProxied && (
              <div className="flex items-center gap-2">
                <Checkbox id="add-proxied" checked={proxied} onCheckedChange={(v) => setProxied(v === true)} />
                <Label htmlFor="add-proxied" className="cursor-pointer">Proxy through Cloudflare (orange cloud)</Label>
              </div>
            )}

            {formError && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-danger-muted px-3.5 py-2.5 text-sm text-danger">
                <span>{formError}</span>
                {upgradeUrl && (
                  <Link href={upgradeUrl} className="font-medium underline underline-offset-2">
                    Upgrade Plan
                  </Link>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={loading}>
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                <Plus className="h-4 w-4" />
                Add Record
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
