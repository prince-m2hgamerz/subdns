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
  PUBLIC_RECORD_TYPES,
  formatTxtForCloudflare,
  isProxiableRecordType,
  parseCaaValue,
  parseSrvValue,
  resolveOwnedSubdomainTarget,
  splitTxtInto255ByteChunks,
  unformatTxtFromCloudflare,
  utf8ByteLength,
  validateDnsComment,
  validateDnsRecordInput,
} from "@/lib/dns-validation";
import {
  buildCnameConflictResponsePayload,
  findCnameConflicts,
  type DetectedDnsConflict,
} from "@/lib/dns-conflicts";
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

function getInitialDataMap(record?: DnsRecord): Record<string, string> {
  const d = (record?.data as Record<string, unknown> | null | undefined) ?? {};
  const t = (record?.type || "").toUpperCase();
  const c = (record?.content || "").trim();

  if (t === "HTTPS" || t === "SVCB") {
    const parts = c.match(/^(\d+)\s+(\S+)(?:\s+(.*))?$/);
    return {
      priority: String(d.priority ?? (parts ? parts[1] : record?.priority ?? "1")),
      target: String(d.target ?? (parts ? parts[2] : "")),
      value: String(d.value ?? (parts?.[3] || "")),
    };
  }
  if (t === "TLSA" || t === "SMIMEA") {
    const parts = c.split(/\s+/);
    return {
      usage: String(d.usage ?? parts[0] ?? ""),
      selector: String(d.selector ?? parts[1] ?? ""),
      matching_type: String(d.matching_type ?? d.matchingType ?? parts[2] ?? ""),
      certificate: String(d.certificate ?? parts[3] ?? ""),
    };
  }
  if (t === "SSHFP") {
    const parts = c.split(/\s+/);
    return {
      algorithm: String(d.algorithm ?? parts[0] ?? ""),
      fpType: String(d.type ?? parts[1] ?? ""),
      fingerprint: String(d.fingerprint ?? parts[2] ?? ""),
    };
  }
  if (t === "CERT") {
    const parts = c.split(/\s+/);
    return {
      certType: String(d.type ?? parts[0] ?? ""),
      keyTag: String(d.key_tag ?? parts[1] ?? ""),
      algorithm: String(d.algorithm ?? parts[2] ?? ""),
      certificate: String(d.certificate ?? parts[3] ?? ""),
    };
  }
  if (t === "DNSKEY") {
    const parts = c.split(/\s+/);
    return {
      flags: String(d.flags ?? parts[0] ?? "257"),
      algorithm: String(d.algorithm ?? parts[2] ?? "13"),
      publicKey: String(d.public_key ?? parts[3] ?? ""),
    };
  }
  if (t === "DS") {
    const parts = c.split(/\s+/);
    return {
      keyTag: String(d.key_tag ?? parts[0] ?? ""),
      algorithm: String(d.algorithm ?? parts[1] ?? "13"),
      digestType: String(d.digest_type ?? parts[2] ?? "2"),
      digest: String(d.digest ?? parts[3] ?? ""),
    };
  }
  if (t === "LOC") {
    const parts = c.split(/\s+/);
    const stripM = (s?: string) => (s ? s.replace(/m$/i, "") : "0");
    return {
      latDeg: String(d.lat_degrees ?? parts[0] ?? ""),
      latMin: String(d.lat_minutes ?? parts[1] ?? "0"),
      latSec: String(d.lat_seconds ?? parts[2] ?? "0"),
      latDir: String(d.lat_direction ?? parts[3] ?? "N"),
      longDeg: String(d.long_degrees ?? parts[4] ?? ""),
      longMin: String(d.long_minutes ?? parts[5] ?? "0"),
      longSec: String(d.long_seconds ?? parts[6] ?? "0"),
      longDir: String(d.long_direction ?? parts[7] ?? "E"),
      altitude: String(d.altitude ?? stripM(parts[8])),
      size: String(d.size ?? stripM(parts[9])),
      horz: String(d.precision_horz ?? stripM(parts[10])),
      vert: String(d.precision_vert ?? stripM(parts[11])),
    };
  }
  if (t === "NAPTR") {
    const m = c.match(/^(\d+)\s+(\d+)\s+"([^"]*)"\s+"([^"]*)"\s+"([^"]*)"(?:\s+(\S+))?$/);
    return {
      order: String(d.order ?? m?.[1] ?? ""),
      preference: String(d.preference ?? m?.[2] ?? ""),
      flags: String(d.flags ?? m?.[3] ?? ""),
      service: String(d.service ?? m?.[4] ?? ""),
      regex: String(d.regex ?? m?.[5] ?? ""),
      replacement: String(d.replacement ?? m?.[6] ?? ""),
    };
  }
  return {
    priority: "1",
    target: "",
    value: "",
    usage: "",
    selector: "",
    matching_type: "",
    certificate: "",
    algorithm: "13",
    fpType: "",
    fingerprint: "",
    certType: "",
    keyTag: "",
    flags: "257",
    publicKey: "",
    digestType: "2",
    digest: "",
    latDeg: "",
    latMin: "0",
    latSec: "0",
    latDir: "N",
    longDeg: "",
    longMin: "0",
    longSec: "0",
    longDir: "E",
    altitude: "0",
    size: "0",
    horz: "0",
    vert: "0",
    order: "",
    preference: "",
    service: "",
    regex: "",
    replacement: "",
  };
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
  existingRecords,
  adminSubdomains,
  apiEndpoint = "/api/dns",
  onSaved,
}: {
  mode: "add" | "edit";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subdomainId?: string;
  subdomainName: string;
  domain?: string;
  record?: DnsRecord;
  existingRecords?: DnsRecord[];
  adminSubdomains?: Array<{ id: string; name: string; domain: string }>;
  apiEndpoint?: "/api/dns" | "/api/admin/dns";
  onSaved: (savedRecord?: unknown) => void;
}) {
  const [selectedSubdomainId, setSelectedSubdomainId] = useState<string>(
    subdomainId || adminSubdomains?.[0]?.id || "",
  );
  const activeSubObj = adminSubdomains?.find((s) => s.id === selectedSubdomainId);
  const effectiveSubName = activeSubObj?.name || subdomainName;
  const effectiveDomain = activeSubObj?.domain || domain;

  const initialSrv = getInitialSrv(record);
  const initialCaa = getInitialCaa(record);

  const [type, setType] = useState<string>(record?.type || "A");
  const [name, setName] = useState<string>(() =>
    mode === "edit"
      ? toEditableName(record?.name, effectiveSubName, effectiveDomain, record?.type)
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

  // Phase 2 structured fields
  const [p2, setP2] = useState<Record<string, string>>(() => getInitialDataMap(record));
  const setP2Field = (k: string, v: string) => {
    setP2((prev) => ({ ...prev, [k]: v }));
    setTouched(true);
  };

  // Record Attributes
  const [attributesOpen, setAttributesOpen] = useState<boolean>(Boolean(record?.comment));
  const [comment, setComment] = useState<string>(record?.comment || "");

  const [loading, setLoading] = useState(false);
  const [resolvingConflict, setResolvingConflict] = useState(false);
  const [touched, setTouched] = useState(false);
  const [formError, setFormError] = useState("");
  const [upgradeUrl, setUpgradeUrl] = useState<string | null>(null);
  const [serverConflict, setServerConflict] = useState<{
    plainExplanation: string;
    suggestedChild: string;
    conflicts: DetectedDnsConflict[];
  } | null>(null);

  const isEdit = mode === "edit";
  const upperType = type.toUpperCase();
  const isProxiable = isProxiableRecordType(upperType);
  const effectiveTtl = isProxiable && proxied ? "1" : ttl;

  const baseHost = effectiveDomain ? `${effectiveSubName}.${effectiveDomain}` : effectiveSubName;

  const hostResolution = useMemo(() => {
    const clean = name.trim();
    if (upperType === "NS" && (!clean || clean === "@")) {
      return {
        ok: false as const,
        error: "NS records require a child name (e.g. sub). Use Delegated mode for @.",
      };
    }
    return resolveOwnedSubdomainTarget(
      clean || "@",
      effectiveSubName,
      effectiveDomain || "local.invalid",
    );
  }, [name, effectiveSubName, effectiveDomain, upperType]);

  const fullHostname = hostResolution.ok
    ? effectiveDomain
      ? hostResolution.fqdn
      : hostResolution.relativeName
    : "";

  const apiName = hostResolution.ok ? hostResolution.relativeName : name.trim();

  const nameError = !hostResolution.ok ? hostResolution.error : null;

  const preflightConflict = useMemo(() => {
    if (!hostResolution.ok || !existingRecords || existingRecords.length === 0 || !effectiveDomain) {
      return null;
    }
    const found = findCnameConflicts({
      proposedType: upperType,
      targetName: hostResolution.relativeName,
      subdomainName: effectiveSubName,
      rootDomain: effectiveDomain,
      records: existingRecords,
      excludeRecordId: isEdit ? record?.id : undefined,
      excludeCloudflareId: isEdit ? record?.cloudflareId ?? undefined : undefined,
    });
    if (found.length === 0) return null;
    return buildCnameConflictResponsePayload({
      proposedType: upperType,
      fqdn: hostResolution.fqdn,
      subdomainName: effectiveSubName,
      rootDomain: effectiveDomain,
      conflicts: found,
    });
  }, [hostResolution, existingRecords, effectiveDomain, upperType, effectiveSubName, isEdit, record?.id, record?.cloudflareId]);

  const activeConflict = serverConflict ?? preflightConflict;

  const validation = useMemo(() => {
    if (!hostResolution.ok) {
      return { valid: false, error: hostResolution.error };
    }
    const cleanName = name.trim();
    if (upperType === "NS") {
      if (!cleanName || cleanName === "@" || apiName === effectiveSubName) {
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
    } else if (upperType === "HTTPS" || upperType === "SVCB") {
      structuredData = {
        priority: (p2.priority ?? "").trim(),
        target: (p2.target ?? "").trim(),
        value: (p2.value ?? "").trim(),
      };
    } else if (upperType === "TLSA" || upperType === "SMIMEA") {
      structuredData = {
        usage: (p2.usage ?? "").trim(),
        selector: (p2.selector ?? "").trim(),
        matching_type: (p2.matching_type ?? "").trim(),
        certificate: (p2.certificate ?? "").trim(),
      };
    } else if (upperType === "SSHFP") {
      structuredData = {
        algorithm: (p2.algorithm ?? "").trim(),
        type: (p2.fpType ?? "").trim(),
        fingerprint: (p2.fingerprint ?? "").trim(),
      };
    } else if (upperType === "CERT") {
      structuredData = {
        type: (p2.certType ?? "").trim(),
        key_tag: (p2.keyTag ?? "").trim(),
        algorithm: (p2.algorithm ?? "").trim(),
        certificate: (p2.certificate ?? "").trim(),
      };
    } else if (upperType === "DNSKEY") {
      structuredData = {
        flags: (p2.flags ?? "").trim(),
        protocol: 3,
        algorithm: (p2.algorithm ?? "").trim(),
        public_key: (p2.publicKey ?? "").trim(),
      };
    } else if (upperType === "DS") {
      structuredData = {
        key_tag: (p2.keyTag ?? "").trim(),
        algorithm: (p2.algorithm ?? "13").trim() || "13",
        digest_type: (p2.digestType ?? "2").trim(),
        digest: (p2.digest ?? "").trim(),
      };
    } else if (upperType === "LOC") {
      structuredData = {
        lat_degrees: (p2.latDeg ?? "").trim(),
        lat_minutes: (p2.latMin ?? "0").trim() || "0",
        lat_seconds: (p2.latSec ?? "0").trim() || "0",
        lat_direction: (p2.latDir ?? "N").trim() || "N",
        long_degrees: (p2.longDeg ?? "").trim(),
        long_minutes: (p2.longMin ?? "0").trim() || "0",
        long_seconds: (p2.longSec ?? "0").trim() || "0",
        long_direction: (p2.longDir ?? "E").trim() || "E",
        precision_horz: (p2.horz ?? "0").trim() || "0",
        precision_vert: (p2.vert ?? "0").trim() || "0",
        altitude: (p2.altitude ?? "0").trim() || "0",
        size: (p2.size ?? "0").trim() || "0",
      };
    } else if (upperType === "NAPTR") {
      structuredData = {
        order: (p2.order ?? "").trim(),
        preference: (p2.preference ?? "").trim(),
        flags: (p2.flags ?? "").trim(),
        service: (p2.service ?? "").trim(),
        regex: (p2.regex ?? "").trim(),
        replacement: (p2.replacement ?? "").trim(),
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
    effectiveSubName,
    content,
    priority,
    srvWeight,
    srvPort,
    srvTarget,
    caaFlags,
    caaTag,
    caaValue,
    p2,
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

  const buildSubmitPayload = () => {
    const parsedTtl = isProxiable && proxied ? 1 : (parseInt(effectiveTtl, 10) || 1);
    const parsedPriority =
      upperType === "MX" || upperType === "SRV"
        ? Number(priority.trim())
        : undefined;

    return {
      ...(isEdit
        ? apiEndpoint === "/api/admin/dns"
          ? { id: record!.id }
          : {}
        : { subdomainId: selectedSubdomainId }),
      type: upperType,
      name: apiName,
      content: validation.normalizedContent ?? (upperType === "TXT" ? formatTxtForCloudflare(content) : content.trim()),
      ...(validation.cfData ? { data: validation.cfData } : {}),
      ...(parsedPriority !== undefined ? { priority: parsedPriority } : {}),
      ttl: parsedTtl,
      proxied: isProxiable ? proxied : false,
      comment: comment.trim() || null,
    };
  };

  const submitPayload = async (payload: Record<string, unknown>) => {
    const targetUrl =
      apiEndpoint === "/api/admin/dns"
        ? "/api/admin/dns"
        : isEdit
          ? `/api/dns/${record!.id}`
          : "/api/dns";

    const res = await fetch(targetUrl, {
      method: isEdit ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const resData = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 409 && resData.code === "CNAME_CONFLICT") {
        setServerConflict({
          plainExplanation: resData.plainExplanation || resData.error,
          suggestedChild: resData.suggestedChild || (upperType === "CNAME" ? "www" : "send"),
          conflicts: Array.isArray(resData.conflicts) ? resData.conflicts : [],
        });
      }
      const errMsg = resData.error || `Failed to ${isEdit ? "update" : "add"} record (${res.status})`;
      setFormError(errMsg);
      setUpgradeUrl(
        resData.upgradeUrl ||
          (res.status === 429 || res.status === 403 ? "/dashboard/upgrade" : null),
      );
      throw new Error(errMsg);
    }

    toast({
      title: isEdit ? "Record updated" : "Record added",
      variant: "success",
    });
    onOpenChange(false);
    onSaved(resData.record);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setFormError("");
    setServerConflict(null);
    setUpgradeUrl(null);

    if (!validation.valid) {
      setFormError(validation.error || "Please complete all required fields cleanly.");
      return;
    }

    setLoading(true);
    try {
      await submitPayload(buildSubmitPayload());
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

  const handleRemoveConflictsAndSave = async () => {
    if (!activeConflict) return;
    const deletable = activeConflict.conflicts.filter((c) => c.canDeleteViaSubdns && c.id);
    if (deletable.length === 0) return;

    setResolvingConflict(true);
    setFormError("");
    try {
      for (const item of deletable) {
        const delRes = await fetch(`/api/dns/${item.id}`, { method: "DELETE" });
        if (!delRes.ok) {
          const delData = await delRes.json().catch(() => ({}));
          throw new Error(delData.error || `Could not delete conflicting ${item.type} record.`);
        }
      }
      setServerConflict(null);
      await submitPayload(buildSubmitPayload());
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed resolving CNAME conflict";
      setFormError(msg);
      toast({ title: "Conflict fix failed", description: msg, variant: "destructive" });
    } finally {
      setResolvingConflict(false);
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
      case "HTTPS":
      case "SVCB":
        return (
          <>
            <PreviewToken value={nameLabel} placeholder="name" /> refers to{" "}
            <PreviewToken value={p2.target} placeholder="target" /> with priority{" "}
            <PreviewToken value={p2.priority} placeholder="priority" />.
          </>
        );
      case "TLSA":
      case "SMIMEA":
        return (
          <>
            <PreviewToken value={nameLabel} placeholder="name" /> has an association with{" "}
            <PreviewToken value={p2.selector} placeholder="selector" /> using{" "}
            <PreviewToken value={p2.matching_type} placeholder="matching type" /> and a{" "}
            <PreviewToken value={p2.usage} placeholder="usage" />.
          </>
        );
      case "SSHFP":
        return (
          <>
            <PreviewToken value={nameLabel} placeholder="name" /> uses{" "}
            <PreviewToken value={p2.algorithm} placeholder="algorithm" /> with{" "}
            <PreviewToken value={p2.fpType} placeholder="fingerprint type" /> fingerprint{" "}
            <PreviewToken
              value={p2.fingerprint && p2.fingerprint.length > 24 ? `${p2.fingerprint.slice(0, 24)}...` : p2.fingerprint}
              placeholder="fingerprint"
            />.
          </>
        );
      case "CERT":
        return (
          <>
            <PreviewToken value={nameLabel} placeholder="name" /> stores certificate{" "}
            <PreviewToken value={p2.certType} placeholder="cert type" /> (tag{" "}
            <PreviewToken value={p2.keyTag} placeholder="key tag" />, algorithm{" "}
            <PreviewToken value={p2.algorithm} placeholder="algorithm" />).
          </>
        );
      case "DNSKEY":
        return (
          <>
            <PreviewToken value={nameLabel} placeholder="name" /> verifies DNSSEC with a public key encrypted with{" "}
            <PreviewToken value={p2.algorithm} placeholder="algorithm" />.
          </>
        );
      case "DS":
        return (
          <>
            <PreviewToken value={nameLabel} placeholder="name" /> has a DNSSEC key with ID{" "}
            <PreviewToken value={p2.keyTag} placeholder="key tag" /> and public key hashed by{" "}
            <PreviewToken value={p2.digestType} placeholder="digest type" />.
          </>
        );
      case "LOC":
        return (
          <>
            <PreviewToken value={nameLabel} placeholder="name" /> has location information{" "}
            <span className="font-mono font-medium text-foreground">
              {p2.latDeg || "0"} {p2.latMin || "0"} {p2.latSec || "0"} {p2.latDir || "N"}{" "}
              {p2.longDeg || "0"} {p2.longMin || "0"} {p2.longSec || "0"} {p2.longDir || "E"}{" "}
              {p2.altitude || "0"}m {p2.size || "0"}m {p2.horz || "0"}m {p2.vert || "0"}m
            </span>.
          </>
        );
      case "NAPTR":
        return (
          <>
            <PreviewToken value={nameLabel} placeholder="name" /> returns content{" "}
            <PreviewToken value={p2.service} placeholder="service" />.
          </>
        );
      case "OPENPGPKEY":
        return (
          <>
            <PreviewToken value={nameLabel} placeholder="name" /> has a record with content{" "}
            <PreviewToken
              value={content.length > 32 ? `${content.slice(0, 32)}...` : content}
              placeholder="content"
            />.
          </>
        );
      case "PTR":
        return (
          <>
            <PreviewToken value={content} placeholder="domain name" /> points to{" "}
            <PreviewToken value={nameLabel} placeholder="name" /> in a reverse lookup.
          </>
        );
      default:
        return null;
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit record" : "Add record"}</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Live sentence preview */}
          <p className="rounded-xl bg-surface px-3.5 py-2.5 text-sm leading-relaxed text-muted-foreground">
            {renderSentencePreview()}
          </p>

          {!isEdit && adminSubdomains && adminSubdomains.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="admin-record-subdomain">Subdomain</Label>
              <Select value={selectedSubdomainId} onValueChange={setSelectedSubdomainId}>
                <SelectTrigger id="admin-record-subdomain">
                  <SelectValue placeholder="Select subdomain" />
                </SelectTrigger>
                <SelectContent>
                  {adminSubdomains.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}.{s.domain}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {!isEdit && (
            <PresetSelector
              subdomainName={effectiveSubName}
              onSelect={(p) => {
                setType(p.type);
                setName(p.name || "@");
                setContent(p.content);
                setTtl(String(p.ttl ?? "1"));
                setPriority(p.priority != null ? String(p.priority) : "10");
                setProxied(false);
                setServerConflict(null);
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
                  {(isEdit && !(PUBLIC_RECORD_TYPES as readonly string[]).includes(upperType)
                    ? [...PUBLIC_RECORD_TYPES, upperType]
                    : PUBLIC_RECORD_TYPES
                  ).map((t) => (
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
                {nameError ? (
                  <span className="text-danger">{nameError}</span>
                ) : upperType === "NS" ? (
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

          {(upperType === "HTTPS" || upperType === "SVCB") && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="dns-svc-priority">Priority</Label>
                <Input
                  id="dns-svc-priority"
                  type="number"
                  min={0}
                  max={65535}
                  placeholder="1"
                  value={p2.priority ?? ""}
                  onChange={(e) => setP2Field("priority", e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-4">
                <Label htmlFor="dns-svc-target">Target</Label>
                <Input
                  id="dns-svc-target"
                  placeholder="hostname or ."
                  value={p2.target ?? ""}
                  onChange={(e) => setP2Field("target", e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="dns-svc-value">
                  Value <span className="font-normal text-muted-foreground">(optional)</span>
                </Label>
                <Input
                  id="dns-svc-value"
                  placeholder='E.g. alpn="h3,h2"'
                  value={p2.value ?? ""}
                  onChange={(e) => setP2Field("value", e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="dns-record-ttl">TTL</Label>
                <Select value={effectiveTtl} onValueChange={(v) => { setTtl(v); setTouched(true); }}>
                  <SelectTrigger id="dns-record-ttl"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ttlSelectOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {(upperType === "TLSA" || upperType === "SMIMEA") && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="dns-tlsa-usage">Usage (0–3)</Label>
                  <Input
                    id="dns-tlsa-usage"
                    type="number"
                    min={0}
                    max={3}
                    placeholder="3"
                    value={p2.usage ?? ""}
                    onChange={(e) => setP2Field("usage", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-tlsa-selector">Selector (0–1)</Label>
                  <Input
                    id="dns-tlsa-selector"
                    type="number"
                    min={0}
                    max={1}
                    placeholder="1"
                    value={p2.selector ?? ""}
                    onChange={(e) => setP2Field("selector", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-tlsa-matching">Matching type (0–2)</Label>
                  <Input
                    id="dns-tlsa-matching"
                    type="number"
                    min={0}
                    max={2}
                    placeholder="1"
                    value={p2.matching_type ?? ""}
                    onChange={(e) => setP2Field("matching_type", e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="space-y-1.5 sm:col-span-9">
                  <Label htmlFor="dns-tlsa-cert">Certificate (hexadecimal)</Label>
                  <Input
                    id="dns-tlsa-cert"
                    placeholder="E.g. 436c6f7564666c...61726520444e53"
                    value={p2.certificate ?? ""}
                    onChange={(e) => setP2Field("certificate", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-3">
                  <Label htmlFor="dns-record-ttl">TTL</Label>
                  <Select value={effectiveTtl} onValueChange={(v) => { setTtl(v); setTouched(true); }}>
                    <SelectTrigger id="dns-record-ttl"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ttlSelectOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </>
          )}

          {upperType === "SSHFP" && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="dns-sshfp-alg">Algorithm (e.g. 4 for Ed25519)</Label>
                  <Input
                    id="dns-sshfp-alg"
                    type="number"
                    min={1}
                    max={255}
                    placeholder="4"
                    value={p2.algorithm ?? ""}
                    onChange={(e) => setP2Field("algorithm", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-sshfp-type">Type (1 SHA-1, 2 SHA-256)</Label>
                  <Input
                    id="dns-sshfp-type"
                    type="number"
                    min={1}
                    max={255}
                    placeholder="2"
                    value={p2.fpType ?? ""}
                    onChange={(e) => setP2Field("fpType", e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="space-y-1.5 sm:col-span-9">
                  <Label htmlFor="dns-sshfp-fp">Fingerprint (hexadecimal)</Label>
                  <Input
                    id="dns-sshfp-fp"
                    placeholder="E.g. 436c6f7564666c...61726520444e53"
                    value={p2.fingerprint ?? ""}
                    onChange={(e) => setP2Field("fingerprint", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-3">
                  <Label htmlFor="dns-record-ttl">TTL</Label>
                  <Select value={effectiveTtl} onValueChange={(v) => { setTtl(v); setTouched(true); }}>
                    <SelectTrigger id="dns-record-ttl"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ttlSelectOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </>
          )}

          {upperType === "CERT" && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="dns-cert-type">Cert. type</Label>
                  <Input
                    id="dns-cert-type"
                    type="number"
                    min={0}
                    max={65535}
                    placeholder="1"
                    value={p2.certType ?? ""}
                    onChange={(e) => setP2Field("certType", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-cert-tag">Key tag</Label>
                  <Input
                    id="dns-cert-tag"
                    type="number"
                    min={0}
                    max={65535}
                    placeholder="12345"
                    value={p2.keyTag ?? ""}
                    onChange={(e) => setP2Field("keyTag", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-cert-alg">Algorithm</Label>
                  <Input
                    id="dns-cert-alg"
                    type="number"
                    min={0}
                    max={255}
                    placeholder="13"
                    value={p2.algorithm ?? ""}
                    onChange={(e) => setP2Field("algorithm", e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="space-y-1.5 sm:col-span-9">
                  <Label htmlFor="dns-cert-b64">Certificate (Base64)</Label>
                  <Input
                    id="dns-cert-b64"
                    placeholder="E.g. TEpBNFYyTGtWUVpsTHpaa0htQXVQd0=="
                    value={p2.certificate ?? ""}
                    onChange={(e) => setP2Field("certificate", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-3">
                  <Label htmlFor="dns-record-ttl">TTL</Label>
                  <Select value={effectiveTtl} onValueChange={(v) => { setTtl(v); setTouched(true); }}>
                    <SelectTrigger id="dns-record-ttl"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ttlSelectOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </>
          )}

          {upperType === "DNSKEY" && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="dns-dnskey-flags">Flags (e.g. 256 / 257)</Label>
                  <Input
                    id="dns-dnskey-flags"
                    type="number"
                    min={0}
                    max={65535}
                    placeholder="257"
                    value={p2.flags ?? ""}
                    onChange={(e) => setP2Field("flags", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-dnskey-proto">Protocol</Label>
                  <Input id="dns-dnskey-proto" value="3 - DNSSEC" disabled className="font-mono" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-dnskey-alg">Algorithm</Label>
                  <Input
                    id="dns-dnskey-alg"
                    type="number"
                    min={0}
                    max={255}
                    placeholder="13"
                    value={p2.algorithm ?? ""}
                    onChange={(e) => setP2Field("algorithm", e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="space-y-1.5 sm:col-span-9">
                  <Label htmlFor="dns-dnskey-pk">Public Key (Base64)</Label>
                  <Input
                    id="dns-dnskey-pk"
                    placeholder="E.g. TEpBNFYyTGtWUVpsTHpaa0htQXVQd0=="
                    value={p2.publicKey ?? ""}
                    onChange={(e) => setP2Field("publicKey", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-3">
                  <Label htmlFor="dns-record-ttl">TTL</Label>
                  <Select value={effectiveTtl} onValueChange={(v) => { setTtl(v); setTouched(true); }}>
                    <SelectTrigger id="dns-record-ttl"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ttlSelectOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </>
          )}

          {upperType === "DS" && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="dns-ds-tag">Key tag</Label>
                  <Input
                    id="dns-ds-tag"
                    type="number"
                    min={0}
                    max={65535}
                    placeholder="12345"
                    value={p2.keyTag ?? ""}
                    onChange={(e) => setP2Field("keyTag", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-ds-alg">Algorithm</Label>
                  <Input
                    id="dns-ds-alg"
                    type="number"
                    min={0}
                    max={255}
                    placeholder="13"
                    value={p2.algorithm ?? "13"}
                    onChange={(e) => setP2Field("algorithm", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-ds-digest-type">Digest Type</Label>
                  <Select value={p2.digestType ?? "2"} onValueChange={(v) => setP2Field("digestType", v)}>
                    <SelectTrigger id="dns-ds-digest-type"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">1 - SHA-1</SelectItem>
                      <SelectItem value="2">2 - SHA-256</SelectItem>
                      <SelectItem value="4">4 - SHA-384</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="space-y-1.5 sm:col-span-9">
                  <Label htmlFor="dns-ds-digest">Digest (hexadecimal)</Label>
                  <Input
                    id="dns-ds-digest"
                    placeholder="E.g. 436c6f7564666c...61726520444e53"
                    value={p2.digest ?? ""}
                    onChange={(e) => setP2Field("digest", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-3">
                  <Label htmlFor="dns-record-ttl">TTL</Label>
                  <Select value={effectiveTtl} onValueChange={(v) => { setTtl(v); setTouched(true); }}>
                    <SelectTrigger id="dns-record-ttl"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ttlSelectOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </>
          )}

          {upperType === "LOC" && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Set latitude</Label>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-lat-deg" className="text-xs text-muted-foreground">Degrees</Label>
                    <Input id="dns-loc-lat-deg" type="number" min={0} max={90} placeholder="0–90" value={p2.latDeg ?? ""} onChange={(e) => setP2Field("latDeg", e.target.value)} className="font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-lat-min" className="text-xs text-muted-foreground">Minutes</Label>
                    <Input id="dns-loc-lat-min" type="number" min={0} max={59} value={p2.latMin ?? "0"} onChange={(e) => setP2Field("latMin", e.target.value)} className="font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-lat-sec" className="text-xs text-muted-foreground">Seconds</Label>
                    <Input id="dns-loc-lat-sec" type="number" step="0.001" min={0} max={59.999} value={p2.latSec ?? "0"} onChange={(e) => setP2Field("latSec", e.target.value)} className="font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-lat-dir" className="text-xs text-muted-foreground">Direction</Label>
                    <Select value={p2.latDir ?? "N"} onValueChange={(v) => setP2Field("latDir", v)}>
                      <SelectTrigger id="dns-loc-lat-dir"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="N">North</SelectItem>
                        <SelectItem value="S">South</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Set longitude</Label>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-lon-deg" className="text-xs text-muted-foreground">Degrees</Label>
                    <Input id="dns-loc-lon-deg" type="number" min={0} max={180} placeholder="0–180" value={p2.longDeg ?? ""} onChange={(e) => setP2Field("longDeg", e.target.value)} className="font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-lon-min" className="text-xs text-muted-foreground">Minutes</Label>
                    <Input id="dns-loc-lon-min" type="number" min={0} max={59} value={p2.longMin ?? "0"} onChange={(e) => setP2Field("longMin", e.target.value)} className="font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-lon-sec" className="text-xs text-muted-foreground">Seconds</Label>
                    <Input id="dns-loc-lon-sec" type="number" step="0.001" min={0} max={59.999} value={p2.longSec ?? "0"} onChange={(e) => setP2Field("longSec", e.target.value)} className="font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-lon-dir" className="text-xs text-muted-foreground">Direction</Label>
                    <Select value={p2.longDir ?? "E"} onValueChange={(v) => setP2Field("longDir", v)}>
                      <SelectTrigger id="dns-loc-lon-dir"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="E">East</SelectItem>
                        <SelectItem value="W">West</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Precision (in meters)</Label>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-horz" className="text-xs text-muted-foreground">Horizontal</Label>
                    <Input id="dns-loc-horz" type="number" step="0.01" min={0} value={p2.horz ?? "0"} onChange={(e) => setP2Field("horz", e.target.value)} className="font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-vert" className="text-xs text-muted-foreground">Vertical</Label>
                    <Input id="dns-loc-vert" type="number" step="0.01" min={0} value={p2.vert ?? "0"} onChange={(e) => setP2Field("vert", e.target.value)} className="font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-alt" className="text-xs text-muted-foreground">Altitude</Label>
                    <Input id="dns-loc-alt" type="number" step="0.01" value={p2.altitude ?? "0"} onChange={(e) => setP2Field("altitude", e.target.value)} className="font-mono" />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="space-y-1.5 sm:col-span-9">
                  <Label htmlFor="dns-loc-size">Size (meters)</Label>
                  <Input id="dns-loc-size" type="number" step="0.01" min={0} value={p2.size ?? "0"} onChange={(e) => setP2Field("size", e.target.value)} className="font-mono" />
                </div>
                <div className="space-y-1.5 sm:col-span-3">
                  <Label htmlFor="dns-record-ttl">TTL</Label>
                  <Select value={effectiveTtl} onValueChange={(v) => { setTtl(v); setTouched(true); }}>
                    <SelectTrigger id="dns-record-ttl"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ttlSelectOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          )}

          {upperType === "NAPTR" && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="dns-naptr-order">Order</Label>
                  <Input id="dns-naptr-order" type="number" min={0} max={65535} placeholder="100" value={p2.order ?? ""} onChange={(e) => setP2Field("order", e.target.value)} className="font-mono" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-naptr-pref">Preference</Label>
                  <Input id="dns-naptr-pref" type="number" min={0} max={65535} placeholder="10" value={p2.preference ?? ""} onChange={(e) => setP2Field("preference", e.target.value)} className="font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="dns-naptr-flags">Flags</Label>
                  <Input id="dns-naptr-flags" placeholder="E.g. U or S" value={p2.flags ?? ""} onChange={(e) => setP2Field("flags", e.target.value)} className="font-mono" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-naptr-service">Service</Label>
                  <Input id="dns-naptr-service" placeholder="E.g. E2U+sip" value={p2.service ?? ""} onChange={(e) => setP2Field("service", e.target.value)} className="font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="space-y-1.5 sm:col-span-5">
                  <Label htmlFor="dns-naptr-regex">
                    RegEx <span className="font-normal text-muted-foreground">(optional)</span>
                  </Label>
                  <Input id="dns-naptr-regex" placeholder='E.g. !^.*$!sip:info@example.com!' value={p2.regex ?? ""} onChange={(e) => setP2Field("regex", e.target.value)} className="font-mono" />
                </div>
                <div className="space-y-1.5 sm:col-span-4">
                  <Label htmlFor="dns-naptr-rep">
                    Replacement <span className="font-normal text-muted-foreground">(optional)</span>
                  </Label>
                  <Input id="dns-naptr-rep" placeholder="E.g. _sip._udp.example.com" value={p2.replacement ?? ""} onChange={(e) => setP2Field("replacement", e.target.value)} className="font-mono" />
                </div>
                <div className="space-y-1.5 sm:col-span-3">
                  <Label htmlFor="dns-record-ttl">TTL</Label>
                  <Select value={effectiveTtl} onValueChange={(v) => { setTtl(v); setTouched(true); }}>
                    <SelectTrigger id="dns-record-ttl"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ttlSelectOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </>
          )}

          {(upperType === "OPENPGPKEY" || upperType === "PTR") && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
              <div className="space-y-1.5 sm:col-span-9">
                <Label htmlFor="dns-record-content">
                  {upperType === "OPENPGPKEY" ? "Public Key (Base64)" : "Domain name"}
                </Label>
                <Input
                  id="dns-record-content"
                  placeholder={
                    upperType === "OPENPGPKEY"
                      ? "E.g. TEpBNFYyTGtWUVpsTHpaa0htQXVQd0=="
                      : "E.g. www.example.com"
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
                <Label htmlFor="dns-record-ttl">TTL</Label>
                <Select value={effectiveTtl} onValueChange={(v) => { setTtl(v); setTouched(true); }}>
                  <SelectTrigger id="dns-record-ttl"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ttlSelectOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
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

          {(upperType === "HTTPS" || upperType === "SVCB") && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="dns-svc-priority">Priority</Label>
                <Input
                  id="dns-svc-priority"
                  type="number"
                  min={0}
                  max={65535}
                  placeholder="1"
                  value={p2.priority ?? ""}
                  onChange={(e) => setP2Field("priority", e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-4">
                <Label htmlFor="dns-svc-target">Target</Label>
                <Input
                  id="dns-svc-target"
                  placeholder="hostname or ."
                  value={p2.target ?? ""}
                  onChange={(e) => setP2Field("target", e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="dns-svc-value">
                  Value <span className="font-normal text-muted-foreground">(optional)</span>
                </Label>
                <Input
                  id="dns-svc-value"
                  placeholder='E.g. alpn="h3,h2"'
                  value={p2.value ?? ""}
                  onChange={(e) => setP2Field("value", e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="dns-record-ttl">TTL</Label>
                <Select value={effectiveTtl} onValueChange={(v) => { setTtl(v); setTouched(true); }}>
                  <SelectTrigger id="dns-record-ttl"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ttlSelectOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {(upperType === "TLSA" || upperType === "SMIMEA") && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="dns-tlsa-usage">Usage (0–3)</Label>
                  <Input
                    id="dns-tlsa-usage"
                    type="number"
                    min={0}
                    max={3}
                    placeholder="3"
                    value={p2.usage ?? ""}
                    onChange={(e) => setP2Field("usage", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-tlsa-selector">Selector (0–1)</Label>
                  <Input
                    id="dns-tlsa-selector"
                    type="number"
                    min={0}
                    max={1}
                    placeholder="1"
                    value={p2.selector ?? ""}
                    onChange={(e) => setP2Field("selector", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-tlsa-matching">Matching type (0–2)</Label>
                  <Input
                    id="dns-tlsa-matching"
                    type="number"
                    min={0}
                    max={2}
                    placeholder="1"
                    value={p2.matching_type ?? ""}
                    onChange={(e) => setP2Field("matching_type", e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="space-y-1.5 sm:col-span-9">
                  <Label htmlFor="dns-tlsa-cert">Certificate (hexadecimal)</Label>
                  <Input
                    id="dns-tlsa-cert"
                    placeholder="E.g. 436c6f7564666c...61726520444e53"
                    value={p2.certificate ?? ""}
                    onChange={(e) => setP2Field("certificate", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-3">
                  <Label htmlFor="dns-record-ttl">TTL</Label>
                  <Select value={effectiveTtl} onValueChange={(v) => { setTtl(v); setTouched(true); }}>
                    <SelectTrigger id="dns-record-ttl"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ttlSelectOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </>
          )}

          {upperType === "SSHFP" && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="dns-sshfp-alg">Algorithm (e.g. 4 for Ed25519)</Label>
                  <Input
                    id="dns-sshfp-alg"
                    type="number"
                    min={1}
                    max={255}
                    placeholder="4"
                    value={p2.algorithm ?? ""}
                    onChange={(e) => setP2Field("algorithm", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-sshfp-type">Type (1 SHA-1, 2 SHA-256)</Label>
                  <Input
                    id="dns-sshfp-type"
                    type="number"
                    min={1}
                    max={255}
                    placeholder="2"
                    value={p2.fpType ?? ""}
                    onChange={(e) => setP2Field("fpType", e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="space-y-1.5 sm:col-span-9">
                  <Label htmlFor="dns-sshfp-fp">Fingerprint (hexadecimal)</Label>
                  <Input
                    id="dns-sshfp-fp"
                    placeholder="E.g. 436c6f7564666c...61726520444e53"
                    value={p2.fingerprint ?? ""}
                    onChange={(e) => setP2Field("fingerprint", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-3">
                  <Label htmlFor="dns-record-ttl">TTL</Label>
                  <Select value={effectiveTtl} onValueChange={(v) => { setTtl(v); setTouched(true); }}>
                    <SelectTrigger id="dns-record-ttl"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ttlSelectOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </>
          )}

          {upperType === "CERT" && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="dns-cert-type">Cert. type</Label>
                  <Input
                    id="dns-cert-type"
                    type="number"
                    min={0}
                    max={65535}
                    placeholder="1"
                    value={p2.certType ?? ""}
                    onChange={(e) => setP2Field("certType", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-cert-tag">Key tag</Label>
                  <Input
                    id="dns-cert-tag"
                    type="number"
                    min={0}
                    max={65535}
                    placeholder="12345"
                    value={p2.keyTag ?? ""}
                    onChange={(e) => setP2Field("keyTag", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-cert-alg">Algorithm</Label>
                  <Input
                    id="dns-cert-alg"
                    type="number"
                    min={0}
                    max={255}
                    placeholder="13"
                    value={p2.algorithm ?? ""}
                    onChange={(e) => setP2Field("algorithm", e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="space-y-1.5 sm:col-span-9">
                  <Label htmlFor="dns-cert-b64">Certificate (Base64)</Label>
                  <Input
                    id="dns-cert-b64"
                    placeholder="E.g. TEpBNFYyTGtWUVpsTHpaa0htQXVQd0=="
                    value={p2.certificate ?? ""}
                    onChange={(e) => setP2Field("certificate", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-3">
                  <Label htmlFor="dns-record-ttl">TTL</Label>
                  <Select value={effectiveTtl} onValueChange={(v) => { setTtl(v); setTouched(true); }}>
                    <SelectTrigger id="dns-record-ttl"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ttlSelectOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </>
          )}

          {upperType === "DNSKEY" && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="dns-dnskey-flags">Flags (e.g. 256 / 257)</Label>
                  <Input
                    id="dns-dnskey-flags"
                    type="number"
                    min={0}
                    max={65535}
                    placeholder="257"
                    value={p2.flags ?? ""}
                    onChange={(e) => setP2Field("flags", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-dnskey-proto">Protocol</Label>
                  <Input id="dns-dnskey-proto" value="3 - DNSSEC" disabled className="font-mono" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-dnskey-alg">Algorithm</Label>
                  <Input
                    id="dns-dnskey-alg"
                    type="number"
                    min={0}
                    max={255}
                    placeholder="13"
                    value={p2.algorithm ?? ""}
                    onChange={(e) => setP2Field("algorithm", e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="space-y-1.5 sm:col-span-9">
                  <Label htmlFor="dns-dnskey-pk">Public Key (Base64)</Label>
                  <Input
                    id="dns-dnskey-pk"
                    placeholder="E.g. TEpBNFYyTGtWUVpsTHpaa0htQXVQd0=="
                    value={p2.publicKey ?? ""}
                    onChange={(e) => setP2Field("publicKey", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-3">
                  <Label htmlFor="dns-record-ttl">TTL</Label>
                  <Select value={effectiveTtl} onValueChange={(v) => { setTtl(v); setTouched(true); }}>
                    <SelectTrigger id="dns-record-ttl"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ttlSelectOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </>
          )}

          {upperType === "DS" && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="dns-ds-tag">Key tag</Label>
                  <Input
                    id="dns-ds-tag"
                    type="number"
                    min={0}
                    max={65535}
                    placeholder="12345"
                    value={p2.keyTag ?? ""}
                    onChange={(e) => setP2Field("keyTag", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-ds-alg">Algorithm</Label>
                  <Input
                    id="dns-ds-alg"
                    type="number"
                    min={0}
                    max={255}
                    placeholder="13"
                    value={p2.algorithm ?? "13"}
                    onChange={(e) => setP2Field("algorithm", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-ds-digest-type">Digest Type</Label>
                  <Select value={p2.digestType ?? "2"} onValueChange={(v) => setP2Field("digestType", v)}>
                    <SelectTrigger id="dns-ds-digest-type"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">1 - SHA-1</SelectItem>
                      <SelectItem value="2">2 - SHA-256</SelectItem>
                      <SelectItem value="4">4 - SHA-384</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="space-y-1.5 sm:col-span-9">
                  <Label htmlFor="dns-ds-digest">Digest (hexadecimal)</Label>
                  <Input
                    id="dns-ds-digest"
                    placeholder="E.g. 436c6f7564666c...61726520444e53"
                    value={p2.digest ?? ""}
                    onChange={(e) => setP2Field("digest", e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-3">
                  <Label htmlFor="dns-record-ttl">TTL</Label>
                  <Select value={effectiveTtl} onValueChange={(v) => { setTtl(v); setTouched(true); }}>
                    <SelectTrigger id="dns-record-ttl"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ttlSelectOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </>
          )}

          {upperType === "LOC" && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Set latitude</Label>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-lat-deg" className="text-xs text-muted-foreground">Degrees</Label>
                    <Input id="dns-loc-lat-deg" type="number" min={0} max={90} placeholder="0–90" value={p2.latDeg ?? ""} onChange={(e) => setP2Field("latDeg", e.target.value)} className="font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-lat-min" className="text-xs text-muted-foreground">Minutes</Label>
                    <Input id="dns-loc-lat-min" type="number" min={0} max={59} value={p2.latMin ?? "0"} onChange={(e) => setP2Field("latMin", e.target.value)} className="font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-lat-sec" className="text-xs text-muted-foreground">Seconds</Label>
                    <Input id="dns-loc-lat-sec" type="number" step="0.001" min={0} max={59.999} value={p2.latSec ?? "0"} onChange={(e) => setP2Field("latSec", e.target.value)} className="font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-lat-dir" className="text-xs text-muted-foreground">Direction</Label>
                    <Select value={p2.latDir ?? "N"} onValueChange={(v) => setP2Field("latDir", v)}>
                      <SelectTrigger id="dns-loc-lat-dir"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="N">North</SelectItem>
                        <SelectItem value="S">South</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Set longitude</Label>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-lon-deg" className="text-xs text-muted-foreground">Degrees</Label>
                    <Input id="dns-loc-lon-deg" type="number" min={0} max={180} placeholder="0–180" value={p2.longDeg ?? ""} onChange={(e) => setP2Field("longDeg", e.target.value)} className="font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-lon-min" className="text-xs text-muted-foreground">Minutes</Label>
                    <Input id="dns-loc-lon-min" type="number" min={0} max={59} value={p2.longMin ?? "0"} onChange={(e) => setP2Field("longMin", e.target.value)} className="font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-lon-sec" className="text-xs text-muted-foreground">Seconds</Label>
                    <Input id="dns-loc-lon-sec" type="number" step="0.001" min={0} max={59.999} value={p2.longSec ?? "0"} onChange={(e) => setP2Field("longSec", e.target.value)} className="font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-lon-dir" className="text-xs text-muted-foreground">Direction</Label>
                    <Select value={p2.longDir ?? "E"} onValueChange={(v) => setP2Field("longDir", v)}>
                      <SelectTrigger id="dns-loc-lon-dir"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="E">East</SelectItem>
                        <SelectItem value="W">West</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Precision (in meters)</Label>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-horz" className="text-xs text-muted-foreground">Horizontal</Label>
                    <Input id="dns-loc-horz" type="number" step="0.01" min={0} value={p2.horz ?? "0"} onChange={(e) => setP2Field("horz", e.target.value)} className="font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-vert" className="text-xs text-muted-foreground">Vertical</Label>
                    <Input id="dns-loc-vert" type="number" step="0.01" min={0} value={p2.vert ?? "0"} onChange={(e) => setP2Field("vert", e.target.value)} className="font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dns-loc-alt" className="text-xs text-muted-foreground">Altitude</Label>
                    <Input id="dns-loc-alt" type="number" step="0.01" value={p2.altitude ?? "0"} onChange={(e) => setP2Field("altitude", e.target.value)} className="font-mono" />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="space-y-1.5 sm:col-span-9">
                  <Label htmlFor="dns-loc-size">Size (meters)</Label>
                  <Input id="dns-loc-size" type="number" step="0.01" min={0} value={p2.size ?? "0"} onChange={(e) => setP2Field("size", e.target.value)} className="font-mono" />
                </div>
                <div className="space-y-1.5 sm:col-span-3">
                  <Label htmlFor="dns-record-ttl">TTL</Label>
                  <Select value={effectiveTtl} onValueChange={(v) => { setTtl(v); setTouched(true); }}>
                    <SelectTrigger id="dns-record-ttl"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ttlSelectOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          )}

          {upperType === "NAPTR" && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="dns-naptr-order">Order</Label>
                  <Input id="dns-naptr-order" type="number" min={0} max={65535} placeholder="100" value={p2.order ?? ""} onChange={(e) => setP2Field("order", e.target.value)} className="font-mono" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-naptr-pref">Preference</Label>
                  <Input id="dns-naptr-pref" type="number" min={0} max={65535} placeholder="10" value={p2.preference ?? ""} onChange={(e) => setP2Field("preference", e.target.value)} className="font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="dns-naptr-flags">Flags</Label>
                  <Input id="dns-naptr-flags" placeholder="E.g. U or S" value={p2.flags ?? ""} onChange={(e) => setP2Field("flags", e.target.value)} className="font-mono" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dns-naptr-service">Service</Label>
                  <Input id="dns-naptr-service" placeholder="E.g. E2U+sip" value={p2.service ?? ""} onChange={(e) => setP2Field("service", e.target.value)} className="font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="space-y-1.5 sm:col-span-5">
                  <Label htmlFor="dns-naptr-regex">
                    RegEx <span className="font-normal text-muted-foreground">(optional)</span>
                  </Label>
                  <Input id="dns-naptr-regex" placeholder='E.g. !^.*$!sip:info@example.com!' value={p2.regex ?? ""} onChange={(e) => setP2Field("regex", e.target.value)} className="font-mono" />
                </div>
                <div className="space-y-1.5 sm:col-span-4">
                  <Label htmlFor="dns-naptr-rep">
                    Replacement <span className="font-normal text-muted-foreground">(optional)</span>
                  </Label>
                  <Input id="dns-naptr-rep" placeholder="E.g. _sip._udp.example.com" value={p2.replacement ?? ""} onChange={(e) => setP2Field("replacement", e.target.value)} className="font-mono" />
                </div>
                <div className="space-y-1.5 sm:col-span-3">
                  <Label htmlFor="dns-record-ttl">TTL</Label>
                  <Select value={effectiveTtl} onValueChange={(v) => { setTtl(v); setTouched(true); }}>
                    <SelectTrigger id="dns-record-ttl"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ttlSelectOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </>
          )}

          {(upperType === "OPENPGPKEY" || upperType === "PTR") && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
              <div className="space-y-1.5 sm:col-span-9">
                <Label htmlFor="dns-record-content">
                  {upperType === "OPENPGPKEY" ? "Public Key (Base64)" : "Domain name"}
                </Label>
                <Input
                  id="dns-record-content"
                  placeholder={
                    upperType === "OPENPGPKEY"
                      ? "E.g. TEpBNFYyTGtWUVpsTHpaa0htQXVQd0=="
                      : "E.g. www.example.com"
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
                <Label htmlFor="dns-record-ttl">TTL</Label>
                <Select value={effectiveTtl} onValueChange={(v) => { setTtl(v); setTouched(true); }}>
                  <SelectTrigger id="dns-record-ttl"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ttlSelectOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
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

          {activeConflict && (
            <div className="space-y-3 rounded-2xl border border-warning/40 bg-warning-muted px-4 py-3 text-sm text-foreground">
              <div className="space-y-1">
                <p className="font-medium text-warning">CNAME Conflict Detected</p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {activeConflict.plainExplanation}
                </p>
              </div>
              {activeConflict.conflicts.length > 0 && (
                <div className="space-y-1 rounded-xl border border-border bg-card/80 p-2.5 text-xs">
                  {activeConflict.conflicts.map((c, idx) => (
                    <div key={`${c.id || c.cloudflareId || idx}`} className="flex flex-wrap items-center justify-between gap-2 font-mono">
                      <span>
                        <strong className="text-warning">{c.type}</strong> {c.fqdn}
                      </span>
                      <span className="truncate text-muted-foreground">{c.content}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {apiEndpoint === "/api/dns" && activeConflict.conflicts.some((c) => c.canDeleteViaSubdns && c.id) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={handleRemoveConflictsAndSave}
                    disabled={resolvingConflict || loading || !validation.valid}
                  >
                    {resolvingConflict && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Remove conflicting record(s) &amp; save
                  </Button>
                )}
                {!isEdit && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setName(activeConflict.suggestedChild || "www");
                      setServerConflict(null);
                      setFormError("");
                      setTouched(true);
                    }}
                  >
                    Use &ldquo;{activeConflict.suggestedChild || "www"}&rdquo; instead
                  </Button>
                )}
              </div>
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
