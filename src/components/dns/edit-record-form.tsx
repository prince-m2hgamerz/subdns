"use client";

import { useState } from "react";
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
import { Loader2 } from "lucide-react";
import type { DnsRecord } from "./types";

const TTL_OPTIONS = [
  { label: "Auto", value: "1" },
  { label: "60 (1m)", value: "60" },
  { label: "300 (5m)", value: "300" },
  { label: "3600 (1h)", value: "3600" },
  { label: "86400 (1d)", value: "86400" },
];

interface Props {
  record: DnsRecord;
  subdomainName: string;
  domain?: string;
  onSaved: () => void;
  onCancel: () => void;
}

function parseSrvContent(c: string) {
  const parts = c.split(/\s+/);
  if (parts.length >= 4) return { priority: parts[0], weight: parts[1], port: parts[2], target: parts.slice(3).join(" ") };
  return { priority: "10", weight: "1", port: "", target: c };
}

function toEditableName(recordName: string | undefined, subdomainName: string, domain?: string): string {
  const clean = (recordName || "").trim().toLowerCase().replace(/\.+$/, "");
  const base = domain ? `${subdomainName}.${domain}`.toLowerCase() : subdomainName.toLowerCase();
  if (!clean || clean === subdomainName.toLowerCase() || clean === base) return "@";
  if (domain && clean.endsWith(`.${base}`)) {
    return clean.slice(0, -(base.length + 1));
  }
  if (clean.endsWith(`.${subdomainName.toLowerCase()}`)) {
    return clean.slice(0, -(subdomainName.length + 1));
  }
  return clean;
}

export function EditRecordForm({ record, subdomainName, domain, onSaved, onCancel }: Props) {
  const [type] = useState(record.type);
  const [name, setName] = useState(() => toEditableName(record.name, subdomainName, domain));
  const [content, setContent] = useState(record.content || "");
  const [ttl, setTtl] = useState(String(record.ttl ?? "1"));
  const [priority, setPriority] = useState(String(record.priority ?? ""));
  const [proxied, setProxied] = useState(record.proxied ?? false);
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState("");

  const srvParsed = parseSrvContent(content);
  const [srvService, setSrvService] = useState(type === "SRV" ? record.name?.split(".")[0] || "" : "");
  const [srvProtocol, setSrvProtocol] = useState(type === "SRV" ? record.name?.split(".")[1] || "_tcp" : "_tcp");
  const [srvWeight, setSrvWeight] = useState(srvParsed.weight);
  const [srvPort, setSrvPort] = useState(srvParsed.port);
  const [srvTarget, setSrvTarget] = useState(srvParsed.target);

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
    if (isSrv) return `${priority || "10"} ${srvWeight} ${srvPort} ${srvTarget}`;
    return content;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    if (!content && !isSrv) {
      const msg = "Content is required.";
      setFormError(msg);
      toast({ title: "Missing fields", description: msg, variant: "destructive" });
      return;
    }
    if (isSrv && !srvPort) {
      const msg = "Port is required for SRV records.";
      setFormError(msg);
      toast({ title: "Missing field", description: msg, variant: "destructive" });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`/api/dns/${record.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          name: resolveApiName(),
          content: getContent(),
          ttl: showProxied && proxied ? 1 : (parseInt(ttl) || 1),
          ...(showPriority && priority !== "" ? { priority: parseInt(priority) } : {}),
          proxied: showProxied ? proxied : false,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Failed to update record (${res.status})`);
      }
      toast({ title: "Record updated", variant: "success" });
      onSaved();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to update record";
      setFormError(message);
      toast({ title: "Error", description: message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onCancel()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Edit DNS Record</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="mt-2 space-y-5">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Type</Label>
              <Select value={type} disabled>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={type}>
                    <Badge variant="outline" className="font-mono text-[10px] px-1.5 py-0">{type}</Badge>
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>TTL</Label>
              <Select value={showProxied && proxied ? "1" : ttl} onValueChange={setTtl} disabled={showProxied && proxied}>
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
              <Label htmlFor="edit-record-name">Name (use @ for subdomain root)</Label>
              <Input
                id="edit-record-name"
                placeholder="Use @ for root"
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
                  <Input placeholder="_sip" value={srvService} onChange={(e) => setSrvService(e.target.value)} className="font-mono" required />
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
                  <Input type="number" placeholder="5060" value={srvPort} onChange={(e) => setSrvPort(e.target.value)} className="font-mono" required />
                </div>
                <div className="space-y-2">
                  <Label>Weight</Label>
                  <Input type="number" placeholder="10" value={srvWeight} onChange={(e) => setSrvWeight(e.target.value)} className="font-mono" />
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

          {isSrv && (
            <div className="space-y-2">
              <Label>Target</Label>
              <Input placeholder="sip.example.com" value={srvTarget} onChange={(e) => setSrvTarget(e.target.value)} className="font-mono" required />
              <p className="text-xs text-muted-foreground">
                Format: priority weight port target → {priority || "10"} {srvWeight} {srvPort || "0"} {srvTarget || "target"}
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
              <Checkbox id="edit-proxied" checked={proxied} onCheckedChange={(v) => setProxied(v === true)} />
              <Label htmlFor="edit-proxied" className="cursor-pointer">Proxy through Cloudflare (orange cloud)</Label>
            </div>
          )}

          {formError && (
            <div className="rounded-xl bg-danger-muted px-3.5 py-2.5 text-sm text-danger">
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={loading}>
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Changes
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
