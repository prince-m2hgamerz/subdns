#!/usr/bin/env node

import { Command } from "commander";
import chalk from "chalk";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { api, CliApiError } from "./api.js";
import {
  clearApiKey,
  getAllConfig,
  getApiKey,
  getBaseUrl,
  getConfigPath,
  getDefaultDomain,
  setApiKey,
  setBaseUrl,
  setDefaultDomain,
} from "./config.js";

const CLI_VERSION = "0.3.0";

interface DnsRecordItem {
  id: string;
  type: string;
  name: string;
  content: string;
  ttl?: number;
  priority?: number | null;
  proxied?: boolean;
}

interface SubdomainItem {
  id: string;
  name: string;
  domain: string;
  full_domain?: string;
  fullDomain?: string;
  target: string;
  type: string;
  proxied?: boolean;
  dnsMode?: string;
  nameservers?: string[] | null;
  status: string;
  dnsRecords?: DnsRecordItem[];
  createdAt?: string;
}

interface WebhookItem {
  id: string;
  url: string;
  events: string[];
  is_active: boolean;
  last_status?: number | null;
}

interface ActivityItem {
  id?: string;
  event: string;
  metadata?: unknown;
  createdAt?: string;
  created_at?: string;
}

function maskKey(key?: string): string {
  if (!key) return "not set";
  if (key.length <= 12) return `${key.slice(0, 4)}...`;
  return `${key.slice(0, 11)}...${key.slice(-4)}`;
}

function printHeader(title: string, subtitle?: string) {
  console.log("");
  console.log(
    `${chalk.bold.white("SubDNS")} ${chalk.dim("CLI")} ${chalk.cyan(`v${CLI_VERSION}`)}  ${chalk.dim("·")}  ${chalk.bold(title)}`,
  );
  if (subtitle) {
    console.log(chalk.dim(subtitle));
  }
  console.log("");
}

function renderTable(headers: string[], rows: string[][]) {
  if (rows.length === 0) return;
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)),
  );
  const sep = widths.map((w) => "-".repeat(w)).join("  ");
  console.log(
    chalk.dim(headers.map((h, i) => h.padEnd(widths[i])).join("  ")),
  );
  console.log(chalk.dim(sep));
  for (const row of rows) {
    console.log(row.map((cell, i) => (cell ?? "").padEnd(widths[i])).join("  "));
  }
}

function statusBadge(status: string): string {
  const s = (status || "").toUpperCase();
  if (s === "ACTIVE" || s === "OK" || s === "UP") return chalk.green(s);
  if (s === "PENDING") return chalk.yellow(s);
  if (s === "SUSPENDED" || s === "DOWN" || s === "FAILED") return chalk.red(s);
  return chalk.dim(s || "UNKNOWN");
}

function handleError(err: unknown): never {
  if (err instanceof CliApiError) {
    console.error(chalk.red(`\nError (${err.status}): ${err.message}`));
  } else if (err instanceof Error) {
    console.error(chalk.red(`\nError: ${err.message}`));
  } else {
    console.error(chalk.red(`\nUnexpected error: ${String(err)}`));
  }
  process.exit(1);
}

async function promptLine(question: string): Promise<string> {
  const rl = readline.createInterface({ input, output });
  try {
    const answer = await rl.question(question);
    return answer.trim();
  } finally {
    rl.close();
  }
}

async function resolveSubdomain(idOrName: string): Promise<SubdomainItem> {
  const query = idOrName.trim();
  const isUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(query);

  if (isUuid) {
    const res = await api.get<{ subdomain: SubdomainItem }>(`/api/subdomains/${encodeURIComponent(query)}`);
    return res.subdomain;
  }

  const list = await api.get<{ subdomains: SubdomainItem[] }>("/api/subdomains");
  const match = (list.subdomains || []).find(
    (s) =>
      s.id === query ||
      `${s.name}.${s.domain}`.toLowerCase() === query.toLowerCase() ||
      s.name.toLowerCase() === query.toLowerCase(),
  );

  if (!match) {
    throw new CliApiError(`Subdomain "${idOrName}" not found.`, 404);
  }

  const detail = await api.get<{ subdomain: SubdomainItem }>(
    `/api/subdomains/${encodeURIComponent(match.id)}`,
  );
  return detail.subdomain;
}

const program = new Command();

program
  .name("subdns")
  .description("Official SubDNS CLI — manage subdomains, DNS records, webhooks, and deployments.")
  .version(CLI_VERSION)
  .addHelpText(
    "after",
    `
${chalk.bold("Examples:")}
  ${chalk.dim("$")} subdns login --key subdns_your_api_key
  ${chalk.dim("$")} subdns domains
  ${chalk.dim("$")} subdns create my-app --type CNAME --target edge.vercel-dns.com
  ${chalk.dim("$")} subdns dns add my-app --type TXT --name _verify --value ready
  ${chalk.dim("$")} subdns list --json
`,
  );

// ---- Auth & Config Commands ----

program
  .command("login [apiKey]")
  .description("Authenticate CLI with your SubDNS API key (begins with subdns_)")
  .option("-k, --key <apiKey>", "SubDNS API key")
  .option("--url <baseUrl>", "Override API base URL (e.g. http://localhost:3000)")
  .action(async (apiKeyArg: string | undefined, opts: { key?: string; url?: string }) => {
    try {
      if (opts.url) {
        setBaseUrl(opts.url);
      }

      let apiKey = (opts.key || apiKeyArg || "").trim();
      if (!apiKey) {
        if (!process.stdin.isTTY) {
          throw new CliApiError("Pass --key <subdns_...> in non-interactive mode.", 400);
        }
        apiKey = await promptLine("Enter your SubDNS API key (subdns_...): ");
      }

      if (!apiKey) {
        throw new CliApiError("API key cannot be empty.", 400);
      }

      if (!apiKey.startsWith("subdns_")) {
        console.log(
          chalk.yellow(
            "Note: SubDNS API keys normally begin with \"subdns_\". Verifying token anyway...",
          ),
        );
      }

      setApiKey(apiKey);

      const [planRes, domainsRes] = await Promise.all([
        api.get<{ plan: string }>("/api/user/plan"),
        api.get<{ domains: string[]; defaultDomain: string | null }>("/api/domains"),
      ]);

      if (domainsRes.defaultDomain || domainsRes.domains[0]) {
        setDefaultDomain(domainsRes.defaultDomain || domainsRes.domains[0]);
      }

      printHeader("Authenticated");
      console.log(`  ${chalk.dim("API URL:")}        ${getBaseUrl()}`);
      console.log(`  ${chalk.dim("Plan:")}           ${chalk.cyan(planRes.plan || "BRONZE")}`);
      console.log(`  ${chalk.dim("Default domain:")} ${domainsRes.defaultDomain || domainsRes.domains[0] || "none"}`);
      console.log(`  ${chalk.dim("Key stored in:")}  ${getConfigPath()}`);
      console.log("");
    } catch (err) {
      clearApiKey();
      handleError(err);
    }
  });

program
  .command("logout")
  .description("Remove stored API credentials from local CLI config")
  .action(() => {
    clearApiKey();
    console.log(chalk.green("Logged out. Cleared saved API key."));
  });

program
  .command("whoami")
  .description("Show the active API session, plan, and default domain")
  .option("--json", "Output JSON")
  .action(async (opts: { json?: boolean }) => {
    try {
      const [planRes, domainsRes, subsRes] = await Promise.all([
        api.get<{ plan: string }>("/api/user/plan"),
        api.get<{ domains: string[]; defaultDomain: string | null }>("/api/domains"),
        api.get<{ subdomains: SubdomainItem[] }>("/api/subdomains"),
      ]);

      const payload = {
        authenticated: true,
        baseUrl: getBaseUrl(),
        keyPreview: maskKey(getApiKey()),
        plan: planRes.plan || "BRONZE",
        defaultDomain: domainsRes.defaultDomain || domainsRes.domains[0] || null,
        availableDomains: domainsRes.domains,
        subdomainCount: subsRes.subdomains?.length ?? 0,
        configPath: getConfigPath(),
      };

      if (opts.json) {
        console.log(JSON.stringify(payload, null, 2));
        return;
      }

      printHeader("Session Info");
      console.log(`  ${chalk.dim("Status:")}          ${chalk.green("Authenticated")}`);
      console.log(`  ${chalk.dim("Plan:")}            ${chalk.cyan(payload.plan)}`);
      console.log(`  ${chalk.dim("API Base URL:")}    ${payload.baseUrl}`);
      console.log(`  ${chalk.dim("API Key:")}         ${payload.keyPreview}`);
      console.log(`  ${chalk.dim("Default Domain:")}  ${payload.defaultDomain ?? "none"}`);
      console.log(`  ${chalk.dim("Subdomains:")}      ${payload.subdomainCount}`);
      console.log(`  ${chalk.dim("Config File:")}     ${payload.configPath}`);
      console.log("");
    } catch (err) {
      handleError(err);
    }
  });

program
  .command("status")
  .description("Check authentication status and platform health")
  .option("--json", "Output JSON")
  .action(async (opts: { json?: boolean }) => {
    try {
      const key = getApiKey();
      let plan: string | null = null;
      let subdomainCount: number | null = null;

      if (key) {
        const [planRes, subsRes] = await Promise.all([
          api.get<{ plan: string }>("/api/user/plan"),
          api.get<{ subdomains: SubdomainItem[] }>("/api/subdomains"),
        ]);
        plan = planRes.plan || "BRONZE";
        subdomainCount = subsRes.subdomains?.length ?? 0;
      }

      let publicStatus: unknown = null;
      try {
        publicStatus = await api.get("/api/status-page", { allowUnauth: true });
      } catch {
        publicStatus = null;
      }

      const summary = {
        authenticated: Boolean(key),
        baseUrl: getBaseUrl(),
        keyPreview: maskKey(key),
        plan,
        subdomainCount,
        platform: publicStatus,
      };

      if (opts.json) {
        console.log(JSON.stringify(summary, null, 2));
        return;
      }

      printHeader("Status");
      console.log(
        `  ${chalk.dim("Auth:")}         ${key ? chalk.green("Authenticated") : chalk.yellow("Not logged in")}`,
      );
      console.log(`  ${chalk.dim("API URL:")}      ${summary.baseUrl}`);
      if (plan) console.log(`  ${chalk.dim("Plan:")}         ${chalk.cyan(plan)}`);
      if (subdomainCount !== null) {
        console.log(`  ${chalk.dim("Subdomains:")}   ${subdomainCount}`);
      }
      console.log("");
    } catch (err) {
      handleError(err);
    }
  });

program
  .command("config")
  .description("Inspect or update saved CLI configuration")
  .option("--set-url <url>", "Persist a custom API base URL")
  .option("--set-domain <domain>", "Persist default root domain")
  .option("--json", "Output JSON")
  .action((opts: { setUrl?: string; setDomain?: string; json?: boolean }) => {
    if (opts.setUrl) setBaseUrl(opts.setUrl);
    if (opts.setDomain) setDefaultDomain(opts.setDomain);
    const cfg = getAllConfig();
    if (opts.json) {
      console.log(
        JSON.stringify(
          {
            baseUrl: cfg.baseUrl,
            defaultDomain: cfg.defaultDomain ?? null,
            keyPreview: maskKey(cfg.apiKey),
            configPath: getConfigPath(),
          },
          null,
          2,
        ),
      );
      return;
    }
    printHeader("Configuration");
    console.log(`  ${chalk.dim("Base URL:")}       ${cfg.baseUrl}`);
    console.log(`  ${chalk.dim("Default Domain:")} ${cfg.defaultDomain || "auto"}`);
    console.log(`  ${chalk.dim("API Key:")}        ${maskKey(cfg.apiKey)}`);
    console.log(`  ${chalk.dim("Config Path:")}    ${getConfigPath()}`);
    console.log("");
  });

program
  .command("domains")
  .description("List available root domains for subdomain registration")
  .option("--json", "Output JSON")
  .action(async (opts: { json?: boolean }) => {
    try {
      const res = await api.get<{ domains: string[]; defaultDomain: string | null }>("/api/domains");
      if (opts.json) {
        console.log(JSON.stringify(res, null, 2));
        return;
      }
      printHeader("Root Domains");
      if (!res.domains.length) {
        console.log(chalk.yellow("  No active root domains available."));
        console.log("");
        return;
      }
      renderTable(
        ["Domain", "Default"],
        res.domains.map((d) => [d, d === res.defaultDomain ? chalk.green("yes") : ""]),
      );
      console.log("");
    } catch (err) {
      handleError(err);
    }
  });

// ---- Subdomain Commands ----

async function handleCreateSubdomain(
  nameArg: string | undefined,
  opts: {
    name?: string;
    domain?: string;
    type?: string;
    target?: string;
    proxied?: boolean;
    delegated?: boolean;
    ns?: string;
    json?: boolean;
  },
) {
  try {
    const name = (nameArg || opts.name || "").trim();
    if (!name) {
      throw new CliApiError("Subdomain name is required (pass <name> or --name).", 400);
    }

    let domain = (opts.domain || "").trim();
    if (!domain) {
      const domainsRes = await api.get<{ domains: string[]; defaultDomain: string | null }>(
        "/api/domains",
      );
      domain =
        getDefaultDomain() ||
        domainsRes.defaultDomain ||
        domainsRes.domains[0] ||
        "";
    }

    if (!domain) {
      throw new CliApiError("No active root domain found. Specify --domain <domain>.", 400);
    }

    const dnsMode = opts.delegated || opts.ns ? "DELEGATED" : "STANDARD";
    const nameservers = opts.ns
      ? opts.ns
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;

    if (dnsMode === "STANDARD" && !opts.target) {
      throw new CliApiError("Specify --target <ip-or-host> (or use --delegated --ns ns1,ns2).", 400);
    }

    const res = await api.post<{ subdomain: SubdomainItem }>("/api/subdomains", {
      name,
      domain,
      type: (opts.type || "CNAME").toUpperCase(),
      target: opts.target,
      proxied: Boolean(opts.proxied),
      dnsMode,
      ...(nameservers ? { nameservers } : {}),
    });

    const sub = res.subdomain;
    if (opts.json) {
      console.log(JSON.stringify(sub, null, 2));
      return;
    }

    printHeader("Subdomain Claimed");
    console.log(`  ${chalk.dim("FQDN:")}    ${chalk.cyan(`${sub.name}.${sub.domain}`)}`);
    console.log(`  ${chalk.dim("ID:")}      ${sub.id}`);
    console.log(`  ${chalk.dim("Mode:")}    ${sub.dnsMode || dnsMode}`);
    console.log(`  ${chalk.dim("Target:")}  ${sub.target || (sub.nameservers || []).join(", ")}`);
    console.log(`  ${chalk.dim("Status:")}  ${statusBadge(sub.status)}`);
    console.log("");
  } catch (err) {
    handleError(err);
  }
}

for (const cmdName of ["create", "claim"] as const) {
  program
    .command(`${cmdName} [name]`)
    .description("Claim and provision a new subdomain")
    .option("-n, --name <name>", "Subdomain label")
    .option("-d, --domain <domain>", "Root domain (defaults to platform default)")
    .option("-t, --type <type>", "Record type: A, AAAA, or CNAME", "CNAME")
    .option("--target <target>", "Target IPv4/IPv6 address or hostname")
    .option("--proxied", "Enable Cloudflare orange-cloud edge proxy")
    .option("--delegated", "Delegate NS control instead of single target")
    .option("--ns <nameservers>", "Comma-separated nameservers for delegated mode")
    .option("--json", "Output JSON")
    .action(handleCreateSubdomain);
}

program
  .command("list")
  .alias("ls")
  .description("List all claimed subdomains on your account")
  .option("--json", "Output JSON")
  .action(async (opts: { json?: boolean }) => {
    try {
      const res = await api.get<{ subdomains: SubdomainItem[] }>("/api/subdomains");
      const subs = res.subdomains || [];

      if (opts.json) {
        console.log(JSON.stringify(subs, null, 2));
        return;
      }

      printHeader("Your Subdomains", `${subs.length} total`);
      if (subs.length === 0) {
        console.log(chalk.dim("  No subdomains yet. Claim one with: subdns create my-app --target ..."));
        console.log("");
        return;
      }

      renderTable(
        ["FQDN", "Type", "Target", "Status", "Proxied", "ID"],
        subs.map((s) => [
          chalk.cyan(`${s.name}.${s.domain}`),
          s.dnsMode === "DELEGATED" ? "NS" : s.type || "CNAME",
          s.target || (s.nameservers || []).join(", "),
          s.status || "ACTIVE",
          s.proxied ? "yes" : "no",
          chalk.dim(s.id),
        ]),
      );
      console.log("");
    } catch (err) {
      handleError(err);
    }
  });

program
  .command("info <idOrName>")
  .description("Show subdomain details and all DNS records")
  .option("--json", "Output JSON")
  .action(async (idOrName: string, opts: { json?: boolean }) => {
    try {
      const sub = await resolveSubdomain(idOrName);
      if (opts.json) {
        console.log(JSON.stringify(sub, null, 2));
        return;
      }

      printHeader(`${sub.name}.${sub.domain}`);
      console.log(`  ${chalk.dim("ID:")}       ${sub.id}`);
      console.log(`  ${chalk.dim("Status:")}   ${statusBadge(sub.status)}`);
      console.log(`  ${chalk.dim("Mode:")}     ${sub.dnsMode || "STANDARD"}`);
      console.log(`  ${chalk.dim("Type:")}     ${sub.type}`);
      console.log(`  ${chalk.dim("Target:")}   ${sub.target || (sub.nameservers || []).join(", ")}`);
      console.log(`  ${chalk.dim("Proxied:")}  ${sub.proxied ? "yes" : "no"}`);
      console.log("");

      const records = sub.dnsRecords || [];
      console.log(chalk.bold(`DNS Records (${records.length})`));
      if (records.length === 0) {
        console.log(chalk.dim("  No custom child DNS records attached."));
      } else {
        renderTable(
          ["ID", "Type", "Name", "Content", "TTL"],
          records.map((r) => [
            chalk.dim(r.id),
            chalk.yellow(r.type),
            r.name,
            r.content,
            String(r.ttl ?? 1),
          ]),
        );
      }
      console.log("");
    } catch (err) {
      handleError(err);
    }
  });

program
  .command("update <idOrName>")
  .description("Update subdomain target, record type, proxy status, or nameservers")
  .option("--target <target>", "New target IP or hostname")
  .option("-t, --type <type>", "New record type (A, AAAA, CNAME)")
  .option("--proxied", "Enable Cloudflare proxy")
  .option("--no-proxied", "Disable Cloudflare proxy")
  .option("--ns <nameservers>", "Comma-separated nameservers (switches to DELEGATED)")
  .option("--json", "Output JSON")
  .action(
    async (
      idOrName: string,
      opts: {
        target?: string;
        type?: string;
        proxied?: boolean;
        ns?: string;
        json?: boolean;
      },
    ) => {
      try {
        const sub = await resolveSubdomain(idOrName);
        const body: Record<string, unknown> = {};
        if (opts.target !== undefined) body.target = opts.target;
        if (opts.type !== undefined) body.type = opts.type.toUpperCase();
        if (opts.proxied !== undefined) body.proxied = opts.proxied;
        if (opts.ns) {
          body.dnsMode = "DELEGATED";
          body.nameservers = opts.ns
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
        }

        if (Object.keys(body).length === 0) {
          throw new CliApiError("Provide at least one field to update (--target, --type, --proxied, --ns).", 400);
        }

        const res = await api.patch<{ subdomain: SubdomainItem }>(
          `/api/subdomains/${encodeURIComponent(sub.id)}`,
          body,
        );

        if (opts.json) {
          console.log(JSON.stringify(res.subdomain, null, 2));
          return;
        }
        console.log(chalk.green(`Updated ${sub.name}.${sub.domain} (${sub.id})`));
      } catch (err) {
        handleError(err);
      }
    },
  );

program
  .command("release <idOrName>")
  .alias("rm")
  .description("Delete a subdomain and release all attached DNS records")
  .option("-y, --yes", "Skip confirmation prompt")
  .option("--json", "Output JSON")
  .action(async (idOrName: string, opts: { yes?: boolean; json?: boolean }) => {
    try {
      const sub = await resolveSubdomain(idOrName);
      if (!opts.yes) {
        if (!process.stdin.isTTY) {
          throw new CliApiError("Pass --yes to delete non-interactively.", 400);
        }
        const answer = await promptLine(
          `Release subdomain "${sub.name}.${sub.domain}" (${sub.id})? [y/N] `,
        );
        if (!/^y(es)?$/i.test(answer)) {
          console.log(chalk.dim("Cancelled."));
          return;
        }
      }

      await api.delete(`/api/subdomains/${encodeURIComponent(sub.id)}`);
      if (opts.json) {
        console.log(JSON.stringify({ deleted: true, id: sub.id, fqdn: `${sub.name}.${sub.domain}` }));
        return;
      }
      console.log(chalk.green(`Released ${sub.name}.${sub.domain} (${sub.id})`));
    } catch (err) {
      handleError(err);
    }
  });

// ---- DNS Subcommands ----

const dnsCmd = program.command("dns").description("Manage DNS records on your subdomains");

dnsCmd
  .command("list <subdomainIdOrName>")
  .alias("ls")
  .description("List DNS records belonging to a subdomain")
  .option("--json", "Output JSON")
  .action(async (subdomainIdOrName: string, opts: { json?: boolean }) => {
    try {
      const sub = await resolveSubdomain(subdomainIdOrName);
      const records = sub.dnsRecords || [];
      if (opts.json) {
        console.log(JSON.stringify(records, null, 2));
        return;
      }
      printHeader(`DNS Records — ${sub.name}.${sub.domain}`);
      if (records.length === 0) {
        console.log(chalk.dim("  No child DNS records configured."));
        console.log("");
        return;
      }
      renderTable(
        ["ID", "Type", "Name", "Content", "TTL", "Proxied"],
        records.map((r) => [
          chalk.dim(r.id),
          chalk.yellow(r.type),
          r.name,
          r.content,
          String(r.ttl ?? 1),
          r.proxied ? "yes" : "no",
        ]),
      );
      console.log("");
    } catch (err) {
      handleError(err);
    }
  });

dnsCmd
  .command("add <subdomainIdOrName>")
  .description("Add a DNS record (A, AAAA, CNAME, TXT, MX, NS, SRV, CAA)")
  .requiredOption("-t, --type <type>", "Record type")
  .option("-n, --name <name>", "Host name (@, short name e.g. resend._domainkey, subdomain name, or full FQDN)")
  .option("-c, --content <content>", "Record content/value")
  .option("-v, --value <value>", "Alias for --content")
  .option("--data <json>", "Structured record data JSON (e.g. SRV/CAA fields)")
  .option("--comment <text>", "Optional reference comment (max 100 chars)")
  .option("--ttl <ttl>", "TTL in seconds (1 = Auto)", "1")
  .option("-p, --priority <priority>", "Priority (MX / SRV)")
  .option("--proxied", "Proxy record through Cloudflare")
  .option("--lease-days <days>", "Auto-expire lease window in days")
  .option("--stale-warn-days <days>", "Days of inactivity before stale warning")
  .option("--auto-delete-stale", "Allow automatic cleanup when lease expires")
  .option("--adopt", "Explicitly claim & update an existing unmanaged Cloudflare record")
  .option("--dry-run", "Preview DNS diff without modifying Cloudflare or database")
  .option("--json", "Output JSON")
  .action(
    async (
      subdomainIdOrName: string,
      opts: {
        type: string;
        name?: string;
        content?: string;
        value?: string;
        data?: string;
        comment?: string;
        ttl?: string;
        priority?: string;
        proxied?: boolean;
        leaseDays?: string;
        staleWarnDays?: string;
        autoDeleteStale?: boolean;
        adopt?: boolean;
        dryRun?: boolean;
        json?: boolean;
      },
    ) => {
      try {
        const sub = await resolveSubdomain(subdomainIdOrName);
        const content = (opts.content ?? opts.value ?? "").trim();
        let parsedData: Record<string, unknown> | undefined;
        if (opts.data) {
          try {
            parsedData = JSON.parse(opts.data) as Record<string, unknown>;
          } catch {
            throw new CliApiError("--data must be valid JSON object.", 400);
          }
        }
        if (!content && !parsedData) {
          throw new CliApiError("Pass --content <value> (or --data <json>).", 400);
        }

        const payload: Record<string, unknown> = {
          subdomainId: sub.id,
          type: opts.type.toUpperCase(),
          ...(content ? { content } : {}),
          ...(parsedData ? { data: parsedData } : {}),
          ...(opts.comment !== undefined ? { comment: opts.comment } : {}),
          ttl: Number(opts.ttl ?? 1) || 1,
          proxied: Boolean(opts.proxied),
        };
        if (opts.name !== undefined) payload.name = opts.name;
        if (opts.priority !== undefined) payload.priority = Number(opts.priority);
        if (opts.leaseDays !== undefined) payload.leaseDays = Number(opts.leaseDays);
        if (opts.staleWarnDays !== undefined) payload.staleWarnDays = Number(opts.staleWarnDays);
        if (opts.autoDeleteStale) payload.autoDeleteStale = true;
        if (opts.adopt) payload.adopt = true;
        if (opts.dryRun) payload.dryRun = true;

        const res = await api.post<{ record?: DnsRecordItem; dryRun?: boolean; action?: string; fqdn?: string }>(
          "/api/dns",
          payload,
        );
        if (opts.json || res.dryRun) {
          console.log(JSON.stringify(res, null, 2));
          return;
        }
        const rec = res.record!;
        console.log(
          chalk.green(
            `Added ${rec.type} record "${rec.name}" -> ${rec.content} (${rec.id})`,
          ),
        );
      } catch (err) {
        handleError(err);
      }
    },
  );

dnsCmd
  .command("update <recordId>")
  .description("Update an existing DNS record")
  .option("-n, --name <name>", "Host name (@, short name e.g. resend._domainkey, subdomain name, or full FQDN)")
  .option("-c, --content <content>", "New record value")
  .option("-v, --value <value>", "Alias for --content")
  .option("--data <json>", "Structured record data JSON")
  .option("--comment <text>", "Optional reference comment (max 100 chars)")
  .option("--ttl <ttl>", "New TTL in seconds")
  .option("-p, --priority <priority>", "New priority")
  .option("--proxied", "Enable Cloudflare proxy")
  .option("--no-proxied", "Disable Cloudflare proxy")
  .option("--lease-days <days>", "Update lease expiration window in days")
  .option("--dry-run", "Preview DNS diff without applying changes")
  .option("--json", "Output JSON")
  .action(
    async (
      recordId: string,
      opts: {
        name?: string;
        content?: string;
        value?: string;
        data?: string;
        comment?: string;
        ttl?: string;
        priority?: string;
        proxied?: boolean;
        leaseDays?: string;
        dryRun?: boolean;
        json?: boolean;
      },
    ) => {
      try {
        const content = opts.content ?? opts.value;
        let parsedData: Record<string, unknown> | undefined;
        if (opts.data) {
          try {
            parsedData = JSON.parse(opts.data) as Record<string, unknown>;
          } catch {
            throw new CliApiError("--data must be valid JSON object.", 400);
          }
        }
        const payload: Record<string, unknown> = {};
        if (opts.name !== undefined) payload.name = opts.name;
        if (content !== undefined) payload.content = content;
        if (parsedData !== undefined) payload.data = parsedData;
        if (opts.comment !== undefined) payload.comment = opts.comment;
        if (opts.ttl !== undefined) payload.ttl = Number(opts.ttl);
        if (opts.priority !== undefined) payload.priority = Number(opts.priority);
        if (opts.proxied !== undefined) payload.proxied = opts.proxied;
        if (opts.leaseDays !== undefined) payload.leaseDays = Number(opts.leaseDays);
        if (opts.dryRun) payload.dryRun = true;

        if (Object.keys(payload).length === 0) {
          throw new CliApiError("Specify at least one field (--name, --content, --data, --comment, --ttl, --priority, --proxied, --lease-days).", 400);
        }

        const res = await api.patch<{ record?: DnsRecordItem; dryRun?: boolean }>(
          `/api/dns/${encodeURIComponent(recordId)}`,
          payload,
        );
        if (opts.json || res.dryRun) {
          console.log(JSON.stringify(res, null, 2));
          return;
        }
        console.log(chalk.green(`Updated DNS record ${recordId}`));
      } catch (err) {
        handleError(err);
      }
    },
  );

dnsCmd
  .command("rm <recordId>")
  .alias("delete")
  .description("Delete a DNS record by ID")
  .option("-y, --yes", "Skip confirmation prompt")
  .option("--json", "Output JSON")
  .action(async (recordId: string, opts: { yes?: boolean; json?: boolean }) => {
    try {
      if (!opts.yes && process.stdin.isTTY) {
        const answer = await promptLine(`Delete DNS record ${recordId}? [y/N] `);
        if (!/^y(es)?$/i.test(answer)) {
          console.log(chalk.dim("Cancelled."));
          return;
        }
      }
      await api.delete(`/api/dns/${encodeURIComponent(recordId)}`);
      if (opts.json) {
        console.log(JSON.stringify({ deleted: true, id: recordId }));
        return;
      }
      console.log(chalk.green(`Deleted DNS record ${recordId}`));
    } catch (err) {
      handleError(err);
    }
  });

dnsCmd
  .command("verify <subdomain>")
  .description("Add or list platform domain verifications (vercel or netlify)")
  .option("-p, --provider <provider>", "Platform provider: vercel | netlify")
  .option("-v, --value <value>", "Verification string copied from platform (e.g. vc-domain-verify=<host>,<token>)")
  .option("--rm <verificationId>", "Delete your verification record by ID")
  .option("--json", "Output JSON")
  .action(
    async (
      subdomainIdOrName: string,
      opts: { provider?: string; value?: string; rm?: string; json?: boolean },
    ) => {
      try {
        const sub = await resolveSubdomain(subdomainIdOrName);
        if (opts.rm) {
          await api.delete(
            `/api/subdomains/${encodeURIComponent(sub.id)}/verifications/${encodeURIComponent(opts.rm)}`,
          );
          if (opts.json) {
            console.log(JSON.stringify({ deleted: true, id: opts.rm }));
          } else {
            console.log(chalk.green(`Deleted verification ${opts.rm}`));
          }
          return;
        }
        if (opts.provider && opts.value) {
          const res = await api.post<{ verification: Record<string, unknown>; message?: string }>(
            `/api/subdomains/${encodeURIComponent(sub.id)}/verifications`,
            { provider: opts.provider, value: opts.value },
          );
          if (opts.json) {
            console.log(JSON.stringify(res, null, 2));
          } else {
            console.log(chalk.green(res.message || "Verification submitted."));
          }
          return;
        }
        const res = await api.get<{ verifications: Array<Record<string, unknown>> }>(
          `/api/subdomains/${encodeURIComponent(sub.id)}/verifications`,
        );
        if (opts.json) {
          console.log(JSON.stringify(res, null, 2));
          return;
        }
        printHeader("Platform Verifications", `${sub.name}.${sub.domain}`);
        if (!res.verifications || res.verifications.length === 0) {
          console.log(chalk.dim("No verification records found."));
          return;
        }
        renderTable(
          ["ID", "PROVIDER", "STATUS", "FQDN", "TARGET", "VALUE"],
          res.verifications.map((v) => [
            String(v.id || ""),
            String(v.provider || ""),
            String(v.status || ""),
            String(v.fqdn || ""),
            String(v.targetHostname || ""),
            String(v.value || ""),
          ]),
        );
      } catch (err) {
        handleError(err);
      }
    },
  );

dnsCmd
  .command("propagation <recordId>")
  .alias("check")
  .description("Check global DNS propagation for a hostname")
  .requiredOption("-d, --domain <fqdn>", "Fully qualified domain to query")
  .option("--json", "Output JSON")
  .action(async (recordId: string, opts: { domain: string; json?: boolean }) => {
    try {
      const res = await api.get<Record<string, unknown>>(
        `/api/dns/${encodeURIComponent(recordId)}/propagation?domain=${encodeURIComponent(opts.domain)}`,
      );
      if (opts.json) {
        console.log(JSON.stringify(res, null, 2));
        return;
      }
      printHeader("DNS Propagation", opts.domain);
      console.log(JSON.stringify(res, null, 2));
    } catch (err) {
      handleError(err);
    }
  });

// ---- Webhooks & Logs Commands ----

const webhooksCmd = program.command("webhooks").description("Inspect and test webhooks");

webhooksCmd
  .command("list")
  .alias("ls")
  .description("List configured webhooks")
  .option("--json", "Output JSON")
  .action(async (opts: { json?: boolean }) => {
    try {
      const res = await api.get<{ webhooks: WebhookItem[]; total: number; limit: number }>(
        "/api/webhooks",
      );
      const hooks = res.webhooks || [];
      if (opts.json) {
        console.log(JSON.stringify(res, null, 2));
        return;
      }
      printHeader("Webhooks", `${hooks.length} configured`);
      if (hooks.length === 0) {
        console.log(chalk.dim("  No webhooks configured."));
        console.log("");
        return;
      }
      renderTable(
        ["ID", "Active", "Events", "URL"],
        hooks.map((h) => [
          chalk.dim(h.id),
          h.is_active ? chalk.green("yes") : chalk.red("no"),
          (h.events || []).join(","),
          h.url,
        ]),
      );
      console.log("");
    } catch (err) {
      handleError(err);
    }
  });

webhooksCmd
  .command("test <webhookId>")
  .description("Send a signed test.ping delivery to a webhook")
  .option("--json", "Output JSON")
  .action(async (webhookId: string, opts: { json?: boolean }) => {
    try {
      const res = await api.post<Record<string, unknown>>(
        `/api/webhooks/${encodeURIComponent(webhookId)}/test`,
      );
      if (opts.json) {
        console.log(JSON.stringify(res, null, 2));
        return;
      }
      console.log(chalk.green(`Webhook test completed (status: ${String(res.status ?? 200)})`));
    } catch (err) {
      handleError(err);
    }
  });

interface CertItem {
  id: string;
  commonName: string;
  status: string;
  environment: string;
  expiresAt?: string | null;
  lastError?: string | null;
}

const certsCmd = program
  .command("certs")
  .description("Manage automated ACME DNS-01 TLS certificates");

certsCmd
  .command("list")
  .alias("ls")
  .description("List ACME TLS certificates")
  .option("--json", "Output JSON")
  .action(async (opts: { json?: boolean }) => {
    try {
      const res = await api.get<{ certificates: CertItem[]; environment?: string }>(
        "/api/certificates/acme",
      );
      const list = res.certificates || [];
      if (opts.json) {
        console.log(JSON.stringify(res, null, 2));
        return;
      }
      printHeader("ACME Certificates", `${list.length} found (${res.environment || "staging"})`);
      if (list.length === 0) {
        console.log(chalk.dim("  No ACME certificates issued yet."));
        console.log("");
        return;
      }
      renderTable(
        ["ID", "Common Name", "Status", "Env", "Expires"],
        list.map((c) => [
          chalk.dim(c.id),
          c.commonName,
          c.status === "ISSUED" ? chalk.green(c.status) : chalk.yellow(c.status),
          c.environment,
          c.expiresAt ? new Date(c.expiresAt).toISOString().slice(0, 10) : "-",
        ]),
      );
      console.log("");
    } catch (err) {
      handleError(err);
    }
  });

certsCmd
  .command("issue <domain>")
  .description("Request a DNS-01 TLS certificate (supports wildcards like *.app.m2hio.in)")
  .option("--san <domains>", "Comma-separated additional SAN domains")
  .option("--json", "Output JSON")
  .action(async (domain: string, opts: { san?: string; json?: boolean }) => {
    try {
      const sanDomains = opts.san
        ? opts.san
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
      const res = await api.post<{ certificate: CertItem }>("/api/certificates/acme", {
        commonName: domain,
        ...(sanDomains?.length ? { sanDomains } : {}),
      });
      if (opts.json) {
        console.log(JSON.stringify(res, null, 2));
        return;
      }
      console.log(
        chalk.green(
          `Started ACME order for ${res.certificate.commonName} (${res.certificate.id}) — status: ${res.certificate.status}`,
        ),
      );
    } catch (err) {
      handleError(err);
    }
  });

certsCmd
  .command("status <certId>")
  .description("Inspect or finalize a pending ACME certificate order")
  .option("--verify", "Attempt DNS-01 propagation verification and certificate issuance")
  .option("--json", "Output JSON")
  .action(async (certId: string, opts: { verify?: boolean; json?: boolean }) => {
    try {
      const res = opts.verify
        ? await api.post<{ certificate: CertItem; message?: string }>(
            `/api/certificates/acme/${encodeURIComponent(certId)}`,
            { action: "advance" },
          )
        : await api.get<{ certificate: CertItem }>(
            `/api/certificates/acme/${encodeURIComponent(certId)}`,
          );
      if (opts.json) {
        console.log(JSON.stringify(res, null, 2));
        return;
      }
      console.log(
        `${res.certificate.commonName}: ${chalk.cyan(res.certificate.status)}${res.certificate.expiresAt ? ` (expires ${res.certificate.expiresAt})` : ""}`,
      );
    } catch (err) {
      handleError(err);
    }
  });

certsCmd
  .command("renew <certId>")
  .description("Start ACME renewal for an existing certificate")
  .option("--json", "Output JSON")
  .action(async (certId: string, opts: { json?: boolean }) => {
    try {
      const res = await api.post<{ certificate: CertItem; message?: string }>(
        `/api/certificates/acme/${encodeURIComponent(certId)}`,
        { action: "renew" },
      );
      if (opts.json) {
        console.log(JSON.stringify(res, null, 2));
        return;
      }
      console.log(
        chalk.green(
          `Renewal triggered for ${res.certificate.commonName} (${res.certificate.status})`,
        ),
      );
    } catch (err) {
      handleError(err);
    }
  });

const staleCmd = program
  .command("stale")
  .description("Inspect DNS ownership, heartbeat last-seen timestamps, and stale leases");

staleCmd
  .command("list")
  .alias("ls")
  .description("List DNS records with last-seen heartbeat and lease status")
  .option("--stale-only", "Show only stale or expired records")
  .option("--json", "Output JSON")
  .action(async (opts: { staleOnly?: boolean; json?: boolean }) => {
    try {
      const res = await api.get<{
        records: Array<{
          id: string;
          fqdn: string;
          type: string;
          content: string;
          leaseStatus: string;
          lastSeenAt: string | null;
        }>;
      }>("/api/dns/stale");
      let items = res.records || [];
      if (opts.staleOnly) {
        items = items.filter((r) => r.leaseStatus === "warning" || r.leaseStatus === "expired");
      }
      if (opts.json) {
        console.log(JSON.stringify({ records: items }, null, 2));
        return;
      }
      printHeader("DNS Record Leases", `${items.length} tracked`);
      if (items.length === 0) {
        console.log(chalk.dim("  No matching records."));
        console.log("");
        return;
      }
      renderTable(
        ["ID", "FQDN", "Type", "Status", "Last Seen"],
        items.map((r) => [
          chalk.dim(r.id),
          r.fqdn,
          r.type,
          r.leaseStatus === "expired"
            ? chalk.red(r.leaseStatus)
            : r.leaseStatus === "warning"
              ? chalk.yellow(r.leaseStatus)
              : chalk.green(r.leaseStatus),
          r.lastSeenAt ? new Date(r.lastSeenAt).toISOString().slice(0, 19) : "-",
        ]),
      );
      console.log("");
    } catch (err) {
      handleError(err);
    }
  });

staleCmd
  .command("prune")
  .description("Delete all stale or expired leased DNS records")
  .option("--json", "Output JSON")
  .action(async (opts: { json?: boolean }) => {
    try {
      const res = await api.get<{
        records: Array<{ id: string; leaseStatus: string }>;
      }>("/api/dns/stale");
      const targetIds = (res.records || [])
        .filter((r) => r.leaseStatus === "warning" || r.leaseStatus === "expired")
        .map((r) => r.id);
      if (targetIds.length === 0) {
        console.log(chalk.dim("No stale or expired records to prune."));
        return;
      }
      const delRes = await api.post<{ ok: boolean; deleted: number }>("/api/dns/stale", {
        action: "delete",
        recordIds: targetIds,
      });
      if (opts.json) {
        console.log(JSON.stringify(delRes, null, 2));
        return;
      }
      console.log(chalk.green(`Pruned ${delRes.deleted} stale DNS record(s).`));
    } catch (err) {
      handleError(err);
    }
  });

const acmeCmd = program
  .command("acme")
  .description("ACME DNS-01 auth/cleanup hooks for Certbot and external ACME clients");

interface CertbotHookRecord {
  recordId: string;
  subdomainId: string;
  fqdn: string;
  value: string;
  createdAt: string;
}

function getDefaultHookStatePath(customPath?: string): string {
  return customPath?.trim() || path.join(os.homedir(), ".subdns", "certbot-hooks.json");
}

function readHookState(filePath: string): CertbotHookRecord[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeHookState(filePath: string, entries: CertbotHookRecord[]) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(entries, null, 2), "utf8");
}

function getSubdomainFqdn(s: SubdomainItem): string {
  return (s.full_domain || s.fullDomain || `${s.name}.${s.domain}`).toLowerCase();
}

function normalizeChallengeTarget(rawDomain: string, subdomains: SubdomainItem[]) {
  const cleanDomain = rawDomain.trim().toLowerCase().replace(/^\*\./, "").replace(/\.+$/, "");
  const sorted = [...subdomains].sort((a, b) => getSubdomainFqdn(b).length - getSubdomainFqdn(a).length);
  const match = sorted.find((s) => {
    const subFull = getSubdomainFqdn(s);
    return cleanDomain === subFull || cleanDomain.endsWith(`.${subFull}`);
  });
  if (!match) {
    throw new CliApiError(
      `No authorized owned SubDNS subdomain matches "${cleanDomain}". Check your API key scopes and subdomain list.`,
      404,
    );
  }
  const subFull = getSubdomainFqdn(match);
  const childPrefix = cleanDomain === subFull ? "" : cleanDomain.slice(0, -(subFull.length + 1));
  const relativeName = childPrefix ? `_acme-challenge.${childPrefix}` : "_acme-challenge";
  const challengeFqdn = `_acme-challenge.${cleanDomain}`;
  return { subdomain: match, relativeName, challengeFqdn };
}

acmeCmd
  .command("auth-hook")
  .description("Certbot --manual-auth-hook: creates only the _acme-challenge TXT record for CERTBOT_DOMAIN")
  .option("-d, --domain <domain>", "Target domain (defaults to CERTBOT_DOMAIN)")
  .option("-v, --value <token>", "TXT validation token (defaults to CERTBOT_VALIDATION)")
  .option("--state-file <path>", "State file tracking records created by this run")
  .option("--wait <seconds>", "Seconds to wait after creating TXT record", "30")
  .option("--json", "Output JSON")
  .action(
    async (opts: {
      domain?: string;
      value?: string;
      stateFile?: string;
      wait?: string;
      json?: boolean;
    }) => {
      try {
        const domain = (opts.domain || process.env.CERTBOT_DOMAIN || "").trim();
        const value = (opts.value || process.env.CERTBOT_VALIDATION || "").trim();
        if (!domain || !value) {
          throw new CliApiError(
            "Domain and validation token are required (--domain/--value or CERTBOT_DOMAIN/CERTBOT_VALIDATION).",
            400,
          );
        }

        const subsRes = await api.get<{ subdomains: SubdomainItem[] }>("/api/subdomains");
        const { subdomain, relativeName, challengeFqdn } = normalizeChallengeTarget(
          domain,
          subsRes.subdomains || [],
        );

        const created = await api.post<{ record: DnsRecordItem }>("/api/dns", {
          subdomainId: subdomain.id,
          type: "TXT",
          name: relativeName,
          content: value,
          ttl: 60,
        });

        const statePath = getDefaultHookStatePath(opts.stateFile);
        const state = readHookState(statePath);
        state.push({
          recordId: created.record.id,
          subdomainId: subdomain.id,
          fqdn: challengeFqdn,
          value,
          createdAt: new Date().toISOString(),
        });
        writeHookState(statePath, state);

        const waitSec = Number(opts.wait || 0);
        if (waitSec > 0) {
          await new Promise((r) => setTimeout(r, waitSec * 1000));
        }

        if (opts.json) {
          console.log(
            JSON.stringify(
              {
                recordId: created.record.id,
                subdomainId: subdomain.id,
                fqdn: challengeFqdn,
                name: relativeName,
                value,
              },
              null,
              2,
            ),
          );
          return;
        }
        // Print exact record ID so Certbot passes it in CERTBOT_AUTH_OUTPUT
        console.log(created.record.id);
      } catch (err) {
        handleError(err);
      }
    },
  );

acmeCmd
  .command("cleanup-hook")
  .description("Certbot --manual-cleanup-hook: deletes only the exact _acme-challenge TXT value created by this run")
  .option("-d, --domain <domain>", "Target domain (defaults to CERTBOT_DOMAIN)")
  .option("-v, --value <token>", "TXT validation token (defaults to CERTBOT_VALIDATION)")
  .option("--record-id <id>", "Record ID created by auth-hook (defaults to CERTBOT_AUTH_OUTPUT)")
  .option("--state-file <path>", "State file tracking records created by this run")
  .option("--json", "Output JSON")
  .action(
    async (opts: {
      domain?: string;
      value?: string;
      recordId?: string;
      stateFile?: string;
      json?: boolean;
    }) => {
      try {
        const domain = (opts.domain || process.env.CERTBOT_DOMAIN || "").trim();
        const value = (opts.value || process.env.CERTBOT_VALIDATION || "").trim();
        const explicitId = (opts.recordId || process.env.CERTBOT_AUTH_OUTPUT || "").trim();
        if (!domain || !value) {
          throw new CliApiError(
            "Domain and exact validation token are required to ensure cleanup deletes only the value created by this run.",
            400,
          );
        }

        const subsRes = await api.get<{ subdomains: SubdomainItem[] }>("/api/subdomains");
        const { subdomain, relativeName, challengeFqdn } = normalizeChallengeTarget(
          domain,
          subsRes.subdomains || [],
        );

        const detailRes = await api.get<{ subdomain: SubdomainItem }>(
          `/api/subdomains/${encodeURIComponent(subdomain.id)}`,
        );
        const liveRecords = detailRes.subdomain.dnsRecords || [];

        const statePath = getDefaultHookStatePath(opts.stateFile);
        const state = readHookState(statePath);
        const trackedIds = new Set(
          state
            .filter((e) => e.fqdn === challengeFqdn && e.value === value)
            .map((e) => e.recordId),
        );
        if (explicitId) trackedIds.add(explicitId);

        const matchingChallengeRecords = liveRecords.filter((r) => {
          const isTxt = String(r.type).toUpperCase() === "TXT";
          const recName = String(r.name || "").toLowerCase();
          const isChallengeName =
            recName === challengeFqdn ||
            recName === relativeName ||
            recName === `${relativeName}.${subdomain.name.toLowerCase()}` ||
            recName.startsWith("_acme-challenge");
          const exactValueMatch = r.content === value;
          const idAllowed = trackedIds.size === 0 || trackedIds.has(r.id);
          return isTxt && isChallengeName && exactValueMatch && idAllowed;
        });

        const deletedIds: string[] = [];
        for (const rec of matchingChallengeRecords) {
          await api.delete(`/api/dns/${encodeURIComponent(rec.id)}`);
          deletedIds.push(rec.id);
        }

        if (deletedIds.length > 0 && state.length > 0) {
          const deletedSet = new Set(deletedIds);
          writeHookState(
            statePath,
            state.filter((e) => !deletedSet.has(e.recordId)),
          );
        }

        if (opts.json) {
          console.log(
            JSON.stringify({ fqdn: challengeFqdn, value, deletedIds }, null, 2),
          );
          return;
        }
        console.log(
          deletedIds.length > 0
            ? chalk.green(`Cleaned up _acme-challenge TXT record(s): ${deletedIds.join(", ")}`)
            : chalk.dim(`No matching _acme-challenge TXT record found for that token value.`),
        );
      } catch (err) {
        handleError(err);
      }
    },
  );

program
  .command("logs")
  .description("View recent account activity and audit logs")
  .option("-n, --limit <limit>", "Entries per page", "20")
  .option("-p, --page <page>", "Page number", "1")
  .option("--json", "Output JSON")
  .action(async (opts: { limit?: string; page?: string; json?: boolean }) => {
    try {
      const limit = Number(opts.limit || 20) || 20;
      const page = Number(opts.page || 1) || 1;
      const res = await api.get<{ activities?: ActivityItem[]; logs?: ActivityItem[] }>(
        `/api/activity?page=${page}&limit=${limit}`,
      );
      const entries = res.activities || res.logs || [];

      if (opts.json) {
        console.log(JSON.stringify(res, null, 2));
        return;
      }

      printHeader("Activity Logs", `Page ${page}`);
      if (entries.length === 0) {
        console.log(chalk.dim("  No activity recorded yet."));
        console.log("");
        return;
      }

      renderTable(
        ["Time", "Event", "Metadata"],
        entries.map((e) => {
          const ts = e.createdAt || e.created_at || "";
          const meta =
            typeof e.metadata === "string"
              ? e.metadata
              : e.metadata
                ? JSON.stringify(e.metadata)
                : "";
          return [
            chalk.dim(ts ? new Date(ts).toISOString().replace("T", " ").slice(0, 19) : "-"),
            chalk.cyan(e.event),
            meta.slice(0, 72),
          ];
        }),
      );
      console.log("");
    } catch (err) {
      handleError(err);
    }
  });

const normalizedArgv = process.argv.map((arg) =>
  arg === "-key"
    ? "--key"
    : arg.startsWith("-key=")
      ? `--key=${arg.slice(5)}`
      : arg,
);

program.parseAsync(normalizedArgv).catch(handleError);
