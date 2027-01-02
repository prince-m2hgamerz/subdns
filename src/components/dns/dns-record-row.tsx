"use client";

import { useState } from "react";
import { Copy, Check, Trash2, RefreshCw } from "lucide-react";
import { toast } from "@/components/ui/use-toast";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip";
import { EditRecordForm } from "./edit-record-form";
import type { DnsRecord } from "./types";

const PROXIABLE = ["A", "AAAA", "CNAME"];

const typeBadgeClass: Record<string, string> = {
  A: "bg-info-muted text-info",
  AAAA: "bg-info-muted text-info",
  CNAME: "bg-success-muted text-success",
  TXT: "bg-warning-muted text-warning",
  MX: "bg-secondary text-foreground",
  SRV: "bg-danger-muted text-danger",
  CAA: "bg-accent-muted text-accent",
  NS: "bg-warning-muted text-warning",
  HTTPS: "bg-info-muted text-info",
  SVCB: "bg-info-muted text-info",
  TLSA: "bg-accent-muted text-accent",
  SMIMEA: "bg-accent-muted text-accent",
  SSHFP: "bg-secondary text-foreground",
  CERT: "bg-secondary text-foreground",
  DNSKEY: "bg-warning-muted text-warning",
  DS: "bg-warning-muted text-warning",
  LOC: "bg-success-muted text-success",
  NAPTR: "bg-secondary text-foreground",
  OPENPGPKEY: "bg-accent-muted text-accent",
  PTR: "bg-secondary text-foreground",
};

export function DnsRecordRow({
  record,
  subdomainName,
  domain,
  rootDomain,
  existingRecords,
  selected,
  onToggleSelect,
  onEdit,
  onDelete,
}: {
  record: DnsRecord;
  subdomainName: string;
  domain: string;
  rootDomain?: string;
  existingRecords?: DnsRecord[];
  selected: boolean;
  onToggleSelect: (id: string) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [propagating, setPropagating] = useState(false);
  const [propResult, setPropResult] = useState<{ resolved: boolean; ips: string[]; cloudflare: boolean } | null>(null);
  const [propError, setPropError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [toggling, setToggling] = useState(false);

  const isProxiable = PROXIABLE.includes(record.type);

  const handleProxyToggle = async () => {
    setToggling(true);
    const nextProxied = !record.proxied;
    try {
      const res = await fetch(`/api/dns/${record.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proxied: nextProxied,
          ...(nextProxied ? { ttl: 1 } : {}),
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Failed to toggle proxy (${res.status})`);
      }
      toast({ title: "Proxy updated", variant: "success" });
      onEdit();
    } catch (e) {
      toast({ title: "Error", description: e instanceof Error ? e.message : "Could not toggle proxy", variant: "destructive" });
    } finally {
      setToggling(false);
    }
  };

  const doCopy = async () => {
    await navigator.clipboard.writeText(record.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const doDelete = async () => {
    if (!confirm(`Delete this ${record.type} record?`)) return;
    try {
      const res = await fetch(`/api/dns/${record.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Failed to delete record (${res.status})`);
      }
      toast({ title: "Record deleted", variant: "success" });
      onDelete();
    } catch (err) {
      toast({
        title: "Delete failed",
        description: err instanceof Error ? err.message : "Failed to delete record",
        variant: "destructive",
      });
    }
  };

  const checkPropagation = async () => {
    setPropagating(true);
    setPropError(null);
    setPropResult(null);
    try {
      const res = await fetch(`/api/dns/${record.id}/propagation?domain=${encodeURIComponent(domain)}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Propagation check failed (${res.status})`);
      }
      const data = await res.json();
      setPropResult(data);
    } catch (e) {
      setPropError(e instanceof Error ? e.message : "Could not check propagation");
    } finally {
      setPropagating(false);
    }
  };

  const displayValue = record.type === "SRV" && record.content
    ? record.content.replace(/\s+/g, " ").trim()
    : record.content;

  return (
    <TooltipProvider>
      <div className="group flex flex-col gap-2 border-b border-border px-5 py-3.5 transition-colors hover:bg-surface last:border-0 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3 sm:flex-1 sm:min-w-0 sm:items-center">
          <Checkbox
            checked={selected}
            onCheckedChange={() => onToggleSelect(record.id)}
            aria-label={`Select ${record.name || record.type} record`}
          />
          <div className="flex flex-col gap-1 sm:min-w-0 sm:flex-row sm:items-center sm:gap-2.5">
            <div className="flex shrink-0 items-center gap-2">
              <Badge className={`font-mono text-[11px] px-2 py-0.5 ${typeBadgeClass[record.type] || ""}`} variant="default">
                {record.type}
              </Badge>
              {isProxiable && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge
                      variant={record.proxied ? "primary" : "outline"}
                      className="cursor-pointer font-mono text-[11px] px-2 py-0.5"
                      onClick={handleProxyToggle}
                    >
                      {toggling ? "..." : record.proxied ? "Proxied" : "DNS only"}
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    Click to toggle — {record.proxied ? "currently proxied through Cloudflare" : "currently DNS resolution only"}
                  </TooltipContent>
                </Tooltip>
              )}
            </div>
            <div className="flex flex-col gap-0.5 sm:min-w-0 sm:flex-row sm:items-center sm:gap-2">
              {record.name && (
                <span className="text-sm font-medium text-foreground">{record.name}</span>
              )}
              <span className="hidden shrink-0 text-subtle-foreground sm:inline">→</span>
              <span className="break-all font-mono text-xs text-muted-foreground sm:text-sm">{displayValue}</span>
              {record.comment && (
                <span className="truncate text-xs text-subtle-foreground">· {record.comment}</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 self-end sm:self-auto">
          <span className="mr-1.5 text-xs tabular-nums text-subtle-foreground">{record.ttl || "Auto"}s</span>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" size="icon-sm" onClick={doCopy} aria-label="Copy value">
                {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">{copied ? "Copied!" : "Copy value"}</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" size="icon-sm" onClick={checkPropagation} disabled={propagating} aria-label="Check propagation">
                <RefreshCw className={`h-3.5 w-3.5 ${propagating ? "animate-spin" : ""}`} />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">Check propagation</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                Edit
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">Edit record</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" size="icon-sm" className="border-danger/30 text-danger hover:bg-danger-muted hover:text-danger" onClick={doDelete} aria-label="Delete record">
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">Delete record</TooltipContent>
          </Tooltip>
        </div>
      </div>

      {(propagating || propResult || propError) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-5 py-2">
          {propagating && <RefreshCw className="h-3 w-3 animate-spin text-muted-foreground" />}
          {propagating && <p className="text-xs text-muted-foreground">Checking propagation...</p>}
          {propResult && (
            <>
              <span className={`text-xs font-medium ${propResult.resolved ? "text-success" : "text-warning"}`}>
                {propResult.resolved ? "Resolved" : "Not resolved"}
              </span>
              {propResult.ips.length > 0 && (
                <span className="font-mono text-xs text-muted-foreground">{propResult.ips.join(", ")}</span>
              )}
              <span className="text-xs text-subtle-foreground">
                {propResult.cloudflare ? "(via Cloudflare)" : "(direct)"}
              </span>
            </>
          )}
          {propError && <p className="text-xs text-danger">{propError}</p>}
        </div>
      )}

      {editing && (
        <EditRecordForm
          record={record}
          subdomainName={subdomainName}
          domain={rootDomain || domain.replace(`${subdomainName}.`, "")}
          existingRecords={existingRecords}
          onSaved={() => { setEditing(false); onEdit(); }}
          onCancel={() => setEditing(false)}
        />
      )}
    </TooltipProvider>
  );
}
