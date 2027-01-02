"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronUp, BookOpen, Loader2 } from "lucide-react";
import { toast } from "@/components/ui/use-toast";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import {
  PHASE_1_RECORD_TYPES,
  formatTxtForCloudflare,
  isProxiableRecordType,
  parseCaaValue,
  parseSrvValue,
  splitTxtInto255ByteChunks,
  unformatTxtFromCloudflare,
  utf8ByteLength,
  validateDnsComment,
  validateDnsRecordInput,
} from "@/lib/dns-validation";
import { PresetSelector } from "./preset-selector";
import type { DnsRecord } from "./types";

const TTL_OPTIONS = [
  { label: "Auto", value: "1" },
  { label: "1 min", value: "60" },
  { label: "2 min", value: "120" },
  { label: "5 min", value: "300" },
  { label: "10 min", value: "600" },
  { label: "15 min", value: "900" },
  { label: "30 min", value: "1800" },
  { label: "1 hr", value: "3600" },
  { label: "2 hr", value: "7200" },
  { label: "5 hr", value: "18000" },
  { label: "12 hr", value: "43200" },
  { label: "1 day", value: "86400" },
];

function toEditableName(
  recordName: string | undefined,
  subdomainName: string,
  domain?: string,
  recordType?: string,
): string {
  const clean = (recordName || "").trim().toLowerCase().replace(/\.+$/, "");
  const sub = subdomainName.toLowerCase();
  const base = domain ? `${sub}.${domain.toLowerCase()}` : sub;
  if (!clean || clean === sub || clean === base) {
    return recordType === "NS" ? "" : "@";
  }
  if (domain && clean.endsWith(`.${base}`)) {
    return clean.slice(0, -(base.length + 1));
  }
  if (clean.endsWith(`.${sub}`)) {
    return clean.slice(0, -(sub.length + 1));
  }
  return clean;
}

function getInitialSrv(record?: DnsRecord) {
  if (record?.type === "SRV") {
    const d = record.data as Record<string, unknown> | null | undefined;
    if (d && typeof d === "object") {
      return {
        priority: String(d.priority ?? record.priority ?? "10"),
        weight: String(d.weight ?? "1"),
        port: String(d.port ?? ""),
        target: String(d.target ?? ""),
      };
    }
    const parsed = parseSrvValue(record.content || "", record.priority);
    if (parsed.ok) {
      return {
        priority: String(parsed.priority),
        weight: String(parsed.weight),
        port: String(parsed.port),
        target: parsed.target,
      };
    }
  }
  return { priority: "10", weight: "1", port: "", target: "" };
}

function getInitialCaa(record?: DnsRecord) {
  if (record?.type === "CAA") {
    const d = record.data as Record<string, unknown> | null | undefined;
    if (d && typeof d === "object") {
      return {
        flags: String(d.flags ?? "0"),
        tag: (String(d.tag ?? "issue").toLowerCase() as "issue" | "issuewild" | "iodef") || "issue",
        value: String(d.value ?? ""),
      };
    }
    const parsed = parseCaaValue(record.content || "");
    if (parsed.ok) {
      return {
        flags: String(parsed.flags),
        tag: parsed.tag,
        value: parsed.value,
      };
    }
  }
  return { flags: "0", tag: "issue" as const, value: "" };
}

function getInitialContent(record?: DnsRecord): string {
  if (!record) return "";
  if (record.type === "TXT") {
    return unformatTxtFromCloudflare(record.content || "");
  }
  return record.content || "";
}

function PreviewToken({
  value,
  placeholder,
}: {
  value?: string;
  placeholder: string;
}) {
  if (value && value.trim()) {
    return <span className="font-mono font-medium text-foreground">{value.trim()}</span>;
  }
  return <span className="font-medium text-subtle-foreground">[{placeholder}]</span>;
}

export function DnsRecordFormModal({
  mode,
  open,
  onOpenChange,
  subdomainId,
  subdomainName,
  domain,
  record,
  onSaved,
}: {
  mode: "add" | "edit";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subdomainId?: string;
  subdomainName: string;
  domain?: string;
  record?: DnsRecord;
  onSaved: () => void;
}) {
  const initialSrv = getInitialSrv(record);
  const initialCaa = getInitialCaa(record);

  const [type, setType] = useState<string>(record?.type || "A");
  const [name, setName] = useState<string>(() =>
    mode === "edit"
      ? toEditableName(record?.name, subdomainName, domain, record?.type)
      : "@",
  );
  const [content, setContent] = useState<string>(() => getInitialContent(record));
  const [ttl, setTtl] = useState<string>(() => String(record?.ttl ?? "1"));
  const [priority, setPriority] = useState<string>(() =>
    record?.type === "MX"
      ? String(record.priority ?? "10")
      : record?.type === "SRV"
        ? initialSrv.priority
        : "10",
  );
  const [proxied, setProxied] = useState<boolean>(record?.proxied ?? false);

  // SRV fields
  const [srvWeight, setSrvWeight] = useState<string>(initialSrv.weight);
  const [srvPort, setSrvPort] = useState<string>(initialSrv.port);
  const [srvTarget, setSrvTarget] = useState<string>(initialSrv.target);

  // CAA fields
  const [caaFlags, setCaaFlags] = useState<string>(initialCaa.flags);
  const [caaTag, setCaaTag] = useState<"issue" | "issuewild" | "iodef">(initialCaa.tag);
  const [caaValue, setCaaValue] = useState<string>(initialCaa.value);

  // Record Attributes
  const [attributesOpen, setAttributesOpen] = useState<boolean>(Boolean(record?.comment));
  const [comment, setComment] = useState<string>(record?.comment || "");

  const [loading, setLoading] = useState(false);
  const [touched, setTouched] = useState(false);
  const [formError, setFormError] = useState("");
  const [upgradeUrl, setUpgradeUrl] = useState<string | null>(null);

  const isEdit = mode === "edit";
  const upperType = type.toUpperCase();
  const isProxiable = isProxiableRecordType(upperType);
  const effectiveTtl = isProxiable && proxied ? "1" : ttl;

  const baseHost = domain ? `${subdomainName}.${domain}` : subdomainName;

  const fullHostname = useMemo(() => {
    const clean = name.trim().replace(/\.+$/, "");
    if (!clean || clean === "@" || clean === subdomainName || clean === baseHost) {
      return upperType === "NS" ? "" : baseHost;
    }
    if (domain && clean.endsWith(`.${baseHost}`)) return clean;
    if (clean.endsWith(`.${subdomainName}`)) {
      return domain ? `${clean}.${domain}` : clean;
    }
    return `${clean}.${baseHost}`;
  }, [name, subdomainName, domain, baseHost, upperType]);

  const apiName = useMemo(() => {
    const clean = name.trim();
    if (!clean || clean === "@") return subdomainName;
    if (domain && clean.endsWith(`.${baseHost}`)) {
      return clean.slice(0, -(domain.length + 1));
    }
    if (clean === baseHost) return subdomainName;
    if (clean === subdomainName || clean.endsWith(`.${subdomainName}`)) return clean;
    return `${clean}.${subdomainName}`;
  }, [name, subdomainName, domain, baseHost]);

  const validation = useMemo(() => {
    const cleanName = name.trim();
    if (upperType === "NS") {
      if (!cleanName || cleanName === "@" || apiName === subdomainName) {
        return {
          valid: false,
          error: "NS records require a child name (e.g. sub). Use Delegated mode for the subdomain root (@).",
        };
      }
    }

    if (upperType === "SRV" && !cleanName) {
      return {
        valid: false,
        error: "SRV name must begin with _service._protocol (e.g. _sip._tcp)",
      };
    }

    if (upperType === "MX") {
      if (priority.trim() === "" || !/^\d+$/.test(priority.trim())) {
        return { valid: false, error: "MX priority is required (0–65535)" };
      }
    }

    const parsedPriority =
      (upperType === "MX" || upperType === "SRV") && /^\d+$/.test(priority.trim())
        ? Number(priority.trim())
        : null;

    let structuredData: Record<string, unknown> | null = null;
    if (upperType === "SRV") {
      structuredData = {
        priority: parsedPriority ?? "",
        weight: srvWeight.trim(),
        port: srvPort.trim(),
        target: srvTarget.trim(),
      };
    } else if (upperType === "CAA") {
      structuredData = {
        flags: caaFlags.trim() === "" ? "0" : caaFlags.trim(),
        tag: caaTag,
        value: caaValue.trim(),
      };
    }

    const valueCheck = validateDnsRecordInput(upperType, content, {
      priority: parsedPriority,
      data: structuredData,
      name: apiName,
    });
    if (!valueCheck.valid) {
      return valueCheck;
    }

    const commentCheck = validateDnsComment(comment);
    if (!commentCheck.valid) {
      return { valid: false, error: commentCheck.error };
    }

    return valueCheck;
  }, [
    upperType,
    name,
    apiName,
    subdomainName,
    content,
    priority,
    srvWeight,
    srvPort,
    srvTarget,
    caaFlags,
    caaTag,
    caaValue,
    comment,
  ]);

  const txtStats = useMemo(() => {
    if (upperType !== "TXT") return null;
    const trimmed = content.trim();
    if (!trimmed) return { bytes: 0, chunks: 0 };
    const bytes = utf8ByteLength(trimmed);
    const chunks = splitTxtInto255ByteChunks(trimmed).length;
    return { bytes, chunks };
  }, [upperType, content]);

  const ttlSelectOptions = useMemo(() => {
    if (TTL_OPTIONS.some((o) => o.value === effectiveTtl)) return TTL_OPTIONS;
    return [
      { label: `${effectiveTtl}s (custom)`, value: effectiveTtl },
      ...TTL_OPTIONS,
    ];
  }, [effectiveTtl]);

  const handleTypeChange = (nextType: string) => {
    setType(nextType);
    setFormError("");
    setTouched(false);
    if (nextType === "NS" && name.trim() === "@") {
      setName("");
    } else if (nextType !== "NS" && !name.trim()) {
      setName("@");
    }
    if (!isProxiableRecordType(nextType)) {
      setProxied(false);
    }
    if (nextType === "CAA" && !caaFlags) {
      setCaaFlags("0");
    }
    if ((nextType === "MX" || nextType === "SRV") && !priority) {
      setPriority("10");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setFormError("");
    setUpgradeUrl(null);

    if (!validation.valid) {
      setFormError(validation.error || "Please complete all required fields cleanly.");
      return;
    }

    setLoading(true);
    try {
      const parsedTtl = isProxiable && proxied ? 1 : (parseInt(effectiveTtl, 10) || 1);
      const parsedPriority =
        upperType === "MX" || upperType === "SRV"
          ? Number(priority.trim())
          : undefined;

      const payload: Record<string, unknown> = {
        ...(isEdit ? {} : { subdomainId }),
        type: upperType,
        name: apiName,
        content: validation.normalizedContent ?? (upperType === "TXT" ? formatTxtForCloudflare(content) : content.trim()),
        ...(validation.cfData ? { data: validation.cfData } : {}),
        ...(parsedPriority !== undefined ? { priority: parsedPriority } : {}),
        ttl: parsedTtl,
        proxied: isProxiable ? proxied : false,
        comment: comment.trim() || null,
      };

      const res = await fetch(
        isEdit ? `/api/dns/${record!.id}` : "/api/dns",
        {
          method: isEdit ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const errMsg = data.error || `Failed to ${isEdit ? "update" : "add"} record (${res.status})`;
        setFormError(errMsg);
        setUpgradeUrl(
          data.upgradeUrl ||
            (res.status === 429 || res.status === 403 ? "/dashboard/upgrade" : null),
        );
        throw new Error(errMsg);
      }

      toast({
        title: isEdit ? "Record updated" : "Record added",
        variant: "success",
      });
      onOpenChange(false);
      onSaved();
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : `Failed to ${isEdit ? "update" : "add"} record`;
      toast({ title: "Error", description: message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const renderSentencePreview = () => {
    const nameLabel = fullHostname || undefined;
    switch (upperType) {
      case "A":
      case "AAAA":
        return (
          <>
            <PreviewToken value={nameLabel} placeholder="name" /> points to{" "}
            <PreviewToken
              value={content}
              placeholder={upperType === "A" ? "IPv4 address" : "IPv6 address"}
            />
            {proxied ? " and has its traffic proxied." : "."}
          </>
        );
      case "CNAME":
        return (
          <>
            <PreviewToken value={nameLabel} placeholder="name" /> is an alias of{" "}
            <PreviewToken value={content} placeholder="target" />.
          </>
        );
      case "TXT":
        return (
          <>
            <PreviewToken value={nameLabel} placeholder="name" /> has a record with content{" "}
            <PreviewToken
              value={content.length > 48 ? `${content.slice(0, 48)}...` : content}
              placeholder="content"
            />
            .
          </>
        );
      case "MX":
        return (
          <>
            <PreviewToken value={content} placeholder="mail server" /> handles mail for{" "}
            <PreviewToken value={nameLabel} placeholder="name" />.
          </>
        );
      case "NS":
        return (
          <>
            <PreviewToken value={nameLabel} placeholder="name" /> is managed by{" "}
            <PreviewToken value={content} placeholder="nameserver" />.
          </>
        );
      case "SRV":
        return (
          <>
            <PreviewToken value={nameLabel} placeholder="name" /> points to{" "}
            <PreviewToken value={srvTarget} placeholder="target" /> and listens on{" "}
            <PreviewToken value={srvPort} placeholder="port" />.
          </>
        );
      case "CAA":
        return (
          <>
            <PreviewToken value={nameLabel} placeholder="name" /> allows{" "}
            <PreviewToken value={caaTag} placeholder="tag" /> certificates for{" "}
            <PreviewToken value={caaValue} placeholder="CA domain" />.
          </>
        );
      default:
        return null;
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit record" : "Add record"}</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Live sentence preview */}
          <p className="rounded-xl bg-surface px-3.5 py-2.5 text-sm leading-relaxed text-muted-foreground">
            {renderSentencePreview()}
          </p>

          {!isEdit && (
            <PresetSelector
              subdomainName={subdomainName}
              onSelect={(p) => {
                setType(p.type);
                setName("@");
                setContent(p.content);
                setTtl(String(p.ttl ?? "1"));
                setPriority(p.priority != null ? String(p.priority) : "10");
                setProxied(isProxiableRecordType(p.type) ? p.proxied : false);
                setTouched(true);
                setFormError("");
              }}
            />
          )}

          {/* Top row: Type + Name (+ Priority when SRV, matching screenshot) */}
          <div className={upperType === "SRV" ? "grid grid-cols-1 gap-4 sm:grid-cols-12" : "grid grid-cols-1 gap-4 sm:grid-cols-12"}>
            <div className={upperType === "SRV" ? "space-y-1.5 sm:col-span-3" : "space-y-1.5 sm:col-span-3"}>
              <Label htmlFor="dns-record-type">Type</Label>
              <Select value={upperType} onValueChange={handleTypeChange} disabled={isEdit}>
                <SelectTrigger id="dns-record-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PHASE_1_RECORD_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      <span className="font-mono text-xs font-medium">{t}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className={upperType === "SRV" ? "space-y-1.5 sm:col-span-6" : "space-y-1.5 sm:col-span-9"}>
              <Label htmlFor="dns-record-name">Name</Label>
              <Input
                id="dns-record-name"
                placeholder={
                  upperType === "SRV"
                    ? "E.g. _sip._tcp"
                    : upperType === "NS"
                      ? "Child name (e.g. sub)"
                      : "Use @ for root"
                }
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setTouched(true);
                }}
                className="font-mono"
              />
              <p className="text-xs text-muted-foreground">
                {upperType === "NS" ? (
                  <>
                    Child names only (e.g. <span className="font-mono">sub.{baseHost}</span>);{" "}
                    <span className="font-mono">@</span> stays with Delegated mode.
                  </>
                ) : (
                  <>
                    Resolves to:{" "}
                    <span className="font-mono text-foreground">{fullHostname || baseHost}</span>
                  </>
                )}
              </p>
            </div>

            {upperType === "SRV" && (
              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="dns-srv-priority">Priority</Label>
                <Input
                  id="dns-srv-priority"
                  type="number"
                  min={0}
                  max={65535}
                  placeholder="10"
                  value={priority}
                  onChange={(e) => {
                    setPriority(e.target.value);
                    setTouched(true);
                  }}
                  className="font-mono"
                />
              </div>
            )}
          </div>

          {/* Type-specific fields */}
          {(upperType === "A" || upperType === "AAAA" || upperType === "CNAME") && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
              <div className="space-y-1.5 sm:col-span-6">
                <Label htmlFor="dns-record-content">
                  {upperType === "A"
                    ? "IPv4 address"
                    : upperType === "AAAA"
                      ? "IPv6 address"
                      : "Target"}
                </Label>
                <Input
                  id="dns-record-content"
                  placeholder={
                    upperType === "A"
                      ? "E.g. 203.0.113.10"
                      : upperType === "AAAA"
                        ? "E.g. 2001:db8::1"
                        : "E.g. target.example.com"
                  }
                  value={content}
                  onChange={(e) => {
                    setContent(e.target.value);
                    setTouched(true);
                  }}
                  className="font-mono"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="dns-record-proxy">Proxy status</Label>
                <div className="flex h-10 items-center justify-between rounded-xl border border-border-strong bg-surface px-3">
                  <span className="text-xs font-medium text-foreground">
                    {proxied ? "Proxied" : "DNS only"}
                  </span>
                  <Switch
                    id="dns-record-proxy"
                    checked={proxied}
                    onCheckedChange={(checked) => {
                      setProxied(checked);
                      if (checked) setTtl("1");
                      setTouched(true);
                    }}
                  />
                </div>
              </div>

              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="dns-record-ttl">TTL</Label>
                <Select
                  value={effectiveTtl}
                  onValueChange={(v) => {
                    setTtl(v);
                    setTouched(true);
                  }}
                  disabled={proxied}
                >
                  <SelectTrigger id="dns-record-ttl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ttlSelectOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {upperType === "TXT" && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
              <div className="space-y-1.5 sm:col-span-9">
                <div className="flex items-center justify-between">
                  <Label htmlFor="dns-txt-content">Content</Label>
                  {txtStats && txtStats.bytes > 0 && (
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {txtStats.bytes} bytes
                      {txtStats.chunks > 1 ? ` · split into ${txtStats.chunks} Cloudflare strings` : ""}
                    </span>
                  )}
                </div>
                <textarea
                  id="dns-txt-content"
                  rows={3}
                  placeholder="v=spf1 include:_spf.example.com ~all"
                  value={content}
                  onChange={(e) => {
                    setContent(e.target.value);
                    setTouched(true);
                  }}
                  className="flex min-h-[76px] w-full rounded-xl border border-border-strong bg-input px-3.5 py-2 font-mono text-sm text-foreground placeholder:text-subtle-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="dns-record-ttl">TTL</Label>
                <Select
                  value={effectiveTtl}
                  onValueChange={(v) => {
                    setTtl(v);
                    setTouched(true);
                  }}
                >
                  <SelectTrigger id="dns-record-ttl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ttlSelectOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {upperType === "MX" && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
              <div className="space-y-1.5 sm:col-span-6">
                <Label htmlFor="dns-mx-server">Mail server</Label>
                <Input
                  id="dns-mx-server"
                  placeholder="E.g. mx1.example.com"
                  value={content}
                  onChange={(e) => {
                    setContent(e.target.value);
                    setTouched(true);
                  }}
                  className="font-mono"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="dns-mx-priority">Priority</Label>
                <Input
                  id="dns-mx-priority"
                  type="number"
                  min={0}
                  max={65535}
                  placeholder="10"
                  value={priority}
                  onChange={(e) => {
                    setPriority(e.target.value);
                    setTouched(true);
                  }}
                  className="font-mono"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="dns-record-ttl">TTL</Label>
                <Select
                  value={effectiveTtl}
                  onValueChange={(v) => {
                    setTtl(v);
                    setTouched(true);
                  }}
                >
                  <SelectTrigger id="dns-record-ttl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ttlSelectOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {upperType === "NS" && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
              <div className="space-y-1.5 sm:col-span-9">
                <Label htmlFor="dns-ns-server">Nameserver</Label>
                <Input
                  id="dns-ns-server"
                  placeholder="E.g. ns1.example.com"
                  value={content}
                  onChange={(e) => {
                    setContent(e.target.value);
                    setTouched(true);
                  }}
                  className="font-mono"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="dns-record-ttl">TTL</Label>
                <Select
                  value={effectiveTtl}
                  onValueChange={(v) => {
                    setTtl(v);
                    setTouched(true);
                  }}
                >
                  <SelectTrigger id="dns-record-ttl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ttlSelectOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {upperType === "SRV" && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="dns-srv-weight">Weight</Label>
                  <Input
                    id="dns-srv-weight"
                    type="number"
                    min={0}
                    max={65535}
                    placeholder="0–65535"
                    value={srvWeight}
                    onChange={(e) => {
                      setSrvWeight(e.target.value);
                      setTouched(true);
                    }}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-srv-port">Port</Label>
                  <Input
                    id="dns-srv-port"
                    type="number"
                    min={1}
                    max={65535}
                    placeholder="1–65535"
                    value={srvPort}
                    onChange={(e) => {
                      setSrvPort(e.target.value);
                      setTouched(true);
                    }}
                    className="font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="space-y-1.5 sm:col-span-9">
                  <Label htmlFor="dns-srv-target">Target</Label>
                  <Input
                    id="dns-srv-target"
                    placeholder="E.g. www.example.com"
                    value={srvTarget}
                    onChange={(e) => {
                      setSrvTarget(e.target.value);
                      setTouched(true);
                    }}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-3">
                  <Label htmlFor="dns-record-ttl">TTL</Label>
                  <Select
                    value={effectiveTtl}
                    onValueChange={(v) => {
                      setTtl(v);
                      setTouched(true);
                    }}
                  >
                    <SelectTrigger id="dns-record-ttl">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ttlSelectOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </>
          )}

          {upperType === "CAA" && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="dns-caa-flags">Flags</Label>
                  <Input
                    id="dns-caa-flags"
                    type="number"
                    min={0}
                    max={255}
                    placeholder="0"
                    value={caaFlags}
                    onChange={(e) => {
                      setCaaFlags(e.target.value);
                      setTouched(true);
                    }}
                    className="font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="dns-caa-tag">Tag</Label>
                  <Select
                    value={caaTag}
                    onValueChange={(v) => {
                      setCaaTag(v as "issue" | "issuewild" | "iodef");
                      setTouched(true);
                    }}
                  >
                    <SelectTrigger id="dns-caa-tag">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="issue">issue</SelectItem>
                      <SelectItem value="issuewild">issuewild</SelectItem>
                      <SelectItem value="iodef">iodef</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="space-y-1.5 sm:col-span-9">
                  <Label htmlFor="dns-caa-value">
                    {caaTag === "iodef" ? "Reporting email or URL" : "CA domain name"}
                  </Label>
                  <Input
                    id="dns-caa-value"
                    placeholder={
                      caaTag === "iodef"
                        ? "E.g. mailto:security@example.com"
                        : "E.g. letsencrypt.org"
                    }
                    value={caaValue}
                    onChange={(e) => {
                      setCaaValue(e.target.value);
                      setTouched(true);
                    }}
                    className="font-mono"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-3">
                  <Label htmlFor="dns-record-ttl">TTL</Label>
                  <Select
                    value={effectiveTtl}
                    onValueChange={(v) => {
                      setTtl(v);
                      setTouched(true);
                    }}
                  >
                    <SelectTrigger id="dns-record-ttl">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ttlSelectOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </>
          )}

          {/* Collapsible Record Attributes (Comment) */}
          <div className="border-t border-border pt-4">
            <button
              type="button"
              onClick={() => setAttributesOpen((prev) => !prev)}
              aria-expanded={attributesOpen}
              className="flex w-full items-center gap-2.5 text-left text-sm font-medium text-foreground"
            >
              {attributesOpen ? (
                <ChevronUp className="h-4 w-4 text-muted-foreground" />
              ) : (
                <ChevronDown className="h-4 w-4 text-muted-foreground" />
              )}
              <span>Record Attributes</span>
              <span className="inline-flex h-5 w-6 items-center justify-center rounded border border-border text-muted-foreground">
                <BookOpen className="h-3 w-3" />
              </span>
              {comment.trim() && !attributesOpen && (
                <Badge variant="outline" className="ml-auto text-[11px]">
                  Comment set
                </Badge>
              )}
            </button>

            {attributesOpen && (
              <div className="mt-3 space-y-3">
                <p className="text-xs text-muted-foreground">
                  The information provided here will not impact DNS record resolution and is only meant for your reference.
                </p>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="dns-record-comment">
                      Comment <span className="font-normal text-muted-foreground">(optional)</span>
                    </Label>
                    <span className="text-xs tabular-nums text-subtle-foreground">
                      {comment.length}/100
                    </span>
                  </div>
                  <Input
                    id="dns-record-comment"
                    maxLength={100}
                    placeholder="Enter your comment here (up to 100 characters)."
                    value={comment}
                    onChange={(e) => {
                      setComment(e.target.value);
                      setTouched(true);
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          {touched && !validation.valid && !formError && validation.error && (
            <p className="text-xs text-muted-foreground">{validation.error}</p>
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

          <div className="flex items-center gap-2 border-t border-border pt-4">
            <Button
              type="submit"
              variant="primary"
              disabled={!validation.valid || loading}
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Save
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={loading}
            >
              Cancel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
