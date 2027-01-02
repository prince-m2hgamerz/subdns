import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const ROOT = process.cwd();

class MockNextResponse extends Response {
  static json(body, init = {}) {
    return new Response(JSON.stringify(body), {
      status: init.status || 200,
      headers: {
        "Content-Type": "application/json",
        ...(init.headers || {}),
      },
    });
  }
}

function createTsLoader(mocks = {}) {
  const cache = new Map();

  function resolveModulePath(request, fromDir) {
    if (mocks[request]) return { mock: mocks[request] };
    if (request === "server-only") return { mock: {} };
    const candidate = request.startsWith("@/")
      ? path.join(ROOT, "src", request.slice(2))
      : request.startsWith(".")
        ? path.resolve(fromDir, request)
        : null;

    if (!candidate) return { external: require(request) };

    const relFromSrc = path.relative(path.join(ROOT, "src"), candidate).replace(/\\/g, "/");
    const aliasKey = `@/${relFromSrc}`;
    if (mocks[aliasKey]) return { mock: mocks[aliasKey] };

    for (const ext of ["", ".ts", ".tsx", ".js"]) {
      const p = candidate + ext;
      if (fs.existsSync(p) && fs.statSync(p).isFile()) return { file: p };
    }
    throw new Error(`Cannot resolve module "${request}" from ${fromDir}`);
  }

  function loadTs(request, fromDir = ROOT) {
    const resolved = resolveModulePath(request, fromDir);
    if ("mock" in resolved) return resolved.mock;
    if ("external" in resolved) return resolved.external;

    const filePath = resolved.file;
    if (cache.has(filePath)) return cache.get(filePath).exports;

    const src = fs.readFileSync(filePath, "utf-8");
    const transpiled = ts.transpileModule(src, {
      fileName: filePath,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    });

    const mod = { exports: {} };
    cache.set(filePath, mod);

    const localRequire = (spec) => loadTs(spec, path.dirname(filePath));
    const fn = new Function(
      "exports",
      "require",
      "module",
      "__filename",
      "__dirname",
      transpiled.outputText,
    );
    fn(mod.exports, localRequire, mod, filePath, path.dirname(filePath));
    return mod.exports;
  }

  return { loadTs };
}

function createInMemorySupabase(seed) {
  const db = {
    users: [...(seed.users || [])],
    root_domains: [...(seed.root_domains || [])],
    subdomains: [...(seed.subdomains || [])],
    dns_records: [...(seed.dns_records || [])],
    api_keys: [...(seed.api_keys || [])],
    abuse_flags: [...(seed.abuse_flags || [])],
    reports: [...(seed.reports || [])],
    activities: [],
  };

  function makeBuilder(table) {
    const state = {
      filters: [],
      inFilters: [],
      limitCount: null,
      action: "select",
      head: false,
      insertData: null,
      updateData: null,
    };

    function enrichRow(row) {
      const copy = { ...row };
      if (table === "dns_records" && row.subdomain_id) {
        const sub = db.subdomains.find((s) => s.id === row.subdomain_id);
        if (sub) copy.subdomains = { ...sub };
      }
      if (table === "subdomains") {
        copy.dns_records = db.dns_records.filter((d) => d.subdomain_id === row.id);
      }
      return copy;
    }

    function readCol(row, col) {
      if (!col.includes(".")) return row[col];
      const [rel, field] = col.split(".");
      const enriched = enrichRow(row);
      return enriched[rel]?.[field];
    }

    function matches(row) {
      for (const f of state.filters) {
        const val = readCol(row, f.col);
        if (f.op === "eq" && val !== f.val) return false;
        if (f.op === "neq" && val === f.val) return false;
        if (f.op === "is" && (val ?? null) !== f.val) return false;
      }
      for (const f of state.inFilters) {
        if (!f.vals.includes(readCol(row, f.col))) return false;
      }
      return true;
    }

    const builder = {
      select(_c, opts) {
        if (opts?.head) state.head = true;
        return builder;
      },
      insert(payload) {
        state.action = "insert";
        state.insertData = Array.isArray(payload) ? payload : [payload];
        return builder;
      },
      update(payload) {
        state.action = "update";
        state.updateData = payload;
        return builder;
      },
      delete() {
        state.action = "delete";
        return builder;
      },
      eq(col, val) {
        state.filters.push({ op: "eq", col, val });
        return builder;
      },
      neq(col, val) {
        state.filters.push({ op: "neq", col, val });
        return builder;
      },
      is(col, val) {
        state.filters.push({ op: "is", col, val });
        return builder;
      },
      in(col, vals) {
        state.inFilters.push({ col, vals });
        return builder;
      },
      order() {
        return builder;
      },
      range() {
        return builder;
      },
      limit(n) {
        state.limitCount = n;
        return builder;
      },
      single() {
        return exec(true, true);
      },
      maybeSingle() {
        return exec(true, false);
      },
      then(resolve, reject) {
        return exec(false, false).then(resolve, reject);
      },
    };

    async function exec(singleMode, required) {
      const rows = db[table] || (db[table] = []);
      if (state.action === "insert") {
        const inserted = state.insertData.map((item) => {
          const rec = {
            id: item.id || crypto.randomUUID(),
            created_at: new Date().toISOString(),
            ...item,
          };
          rows.push(rec);
          return { ...rec };
        });
        return { data: singleMode ? inserted[0] : inserted, error: null };
      }
      if (state.action === "update") {
        const updated = [];
        for (let i = 0; i < rows.length; i += 1) {
          if (matches(rows[i])) {
            rows[i] = { ...rows[i], ...state.updateData };
            updated.push({ ...rows[i] });
          }
        }
        return { data: singleMode ? (updated[0] ?? null) : updated, error: null };
      }
      if (state.action === "delete") {
        const kept = [];
        const removed = [];
        for (const r of rows) {
          if (matches(r)) removed.push(r);
          else kept.push(r);
        }
        db[table] = kept;
        return { data: singleMode ? (removed[0] ?? null) : removed, error: null };
      }
      let matched = rows.filter(matches).map((r) => enrichRow(r));
      if (typeof state.limitCount === "number") matched = matched.slice(0, state.limitCount);
      if (state.head) return { data: null, count: matched.length, error: null };
      if (singleMode) {
        if (!matched.length) {
          return required ? { data: null, error: { message: "Not found" } } : { data: null, error: null };
        }
        return { data: matched[0], error: null };
      }
      return { data: matched, count: matched.length, error: null };
    }

    return builder;
  }

  return {
    db,
    from(table) {
      return makeBuilder(table);
    },
  };
}

function runCli(args, envExtra = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [path.join(ROOT, "cli/dist/index.js"), ...args],
      {
        env: { ...process.env, ...envExtra },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    child.on("error", reject);
  });
}

async function main() {
  let sessionUserId = "user-1";
  const rateCounts = new Map();
  const cfCalls = [];
  const cfRecords = [
    { id: "cf-alpha-root", type: "A", name: "alpha.example.com", content: "198.51.100.10", ttl: 1, proxied: false },
    { id: "cf-bad-1", type: "CNAME", name: "badhost.example.com", content: "evil-c2.bad.example", ttl: 1, proxied: false },
    { id: "cf-clean-1", type: "A", name: "alpha.example.com", content: "198.51.100.10", ttl: 1, proxied: false },
  ];
  const sentEmails = [];
  const adminAlerts = [];
  const sentWebhooks = [];

  const supabase = createInMemorySupabase({
    users: [
      { id: "user-1", email: "owner@example.com", plan: "GOLD", role: "USER", is_banned: false },
      { id: "admin-1", email: "secops@example.com", plan: "GOLD", role: "ADMIN", is_banned: false },
    ],
    root_domains: [{ id: "rd-1", domain: "example.com", zone_id: "zone-1", is_active: true }],
    subdomains: [
      {
        id: "sub-alpha",
        user_id: "user-1",
        name: "alpha",
        domain: "example.com",
        full_domain: "alpha.example.com",
        type: "A",
        target: "198.51.100.10",
        status: "ACTIVE",
        dns_mode: "STANDARD",
        proxied: false,
        cloudflare_id: "cf-alpha-root",
      },
      {
        id: "sub-beta",
        user_id: "user-1",
        name: "beta",
        domain: "example.com",
        full_domain: "beta.example.com",
        type: "A",
        target: "198.51.100.20",
        status: "ACTIVE",
        dns_mode: "STANDARD",
        proxied: false,
        cloudflare_id: "cf-beta-root",
      },
      {
        id: "sub-bad",
        user_id: "user-1",
        name: "badhost",
        domain: "example.com",
        full_domain: "badhost.example.com",
        type: "CNAME",
        target: "evil-c2.bad.example",
        status: "ACTIVE",
        dns_mode: "STANDARD",
        proxied: false,
        cloudflare_id: "cf-bad-1",
      },
    ],
    dns_records: [
      {
        id: "dns-keep-txt",
        subdomain_id: "sub-alpha",
        type: "TXT",
        name: "alpha",
        content: "v=spf1 -all",
        ttl: 300,
        proxied: false,
        status: "ACTIVE",
        cloudflare_id: "cf-keep-spf",
        managed_by_subdns: true,
      },
      {
        id: "dns-bad-rec",
        subdomain_id: "sub-bad",
        type: "CNAME",
        name: "badhost",
        content: "evil-c2.bad.example",
        ttl: 1,
        proxied: false,
        status: "ACTIVE",
        cloudflare_id: "cf-bad-1",
        managed_by_subdns: true,
      },
    ],
  });

    const settingsMap = { blockedTargetDomains: "", blockedTargetIps: "" };
    const notifyCalls = [];
    const loader = createTsLoader({
    "next/server": { NextResponse: MockNextResponse },
    "next-auth": {
      getServerSession: async () =>
        sessionUserId
          ? {
              user: {
                id: sessionUserId,
                role: sessionUserId === "admin-1" ? "ADMIN" : "USER",
              },
            }
          : null,
    },
    "@/lib/auth": { authOptions: {} },
    "@/lib/admin-auth-guard": {
      requireAdmin: async () =>
        sessionUserId === "admin-1"
          ? { allowed: true, userId: "admin-1" }
          : { allowed: false, response: MockNextResponse.json({ error: "Forbidden" }, { status: 403 }) },
    },
    "@/lib/supabase": { supabase },
    "@/lib/cloudflare": {
      listDnsRecords: async (params) => ({
        result: cfRecords.filter(
          (r) => (!params?.type || r.type === params.type) && (!params?.name || r.name === params.name),
        ),
      }),
      createDnsRecord: async (payload, zoneId) => {
        cfCalls.push({ op: "create", payload, zoneId });
        const rec = {
          id: `cf-new-${cfCalls.length}`,
          ...payload,
          name: payload.name.includes("example.com") ? payload.name : `${payload.name}.example.com`,
        };
        cfRecords.push(rec);
        return { result: rec };
      },
      updateDnsRecord: async (id, payload, zoneId) => {
        cfCalls.push({ op: "update", id, payload, zoneId });
        const existing = cfRecords.find((r) => r.id === id);
        if (existing) Object.assign(existing, payload);
        return { result: existing || { id, ...payload } };
      },
      deleteDnsRecord: async (id, zoneId) => {
        cfCalls.push({ op: "delete", id, zoneId });
        const idx = cfRecords.findIndex((r) => r.id === id);
        if (idx >= 0) cfRecords.splice(idx, 1);
        return { result: { id } };
      },
      validateDnsRecord: () => ({ valid: true }),
      detectDuplicateRecords: async () => false,
    },
    "@/lib/rate-limit": {
      applyRateLimit: async (_req, keyPrefix, max, _win, suffix = "") => {
        const key = `${keyPrefix}:${suffix}`;
        const next = (rateCounts.get(key) || 0) + 1;
        rateCounts.set(key, next);
        return {
          allowed: next <= max,
          remaining: Math.max(0, max - next),
          headers: { "Retry-After": "60" },
        };
      },
      getTrustedClientIp: () => "198.51.100.7",
    },
    "@/lib/activity": {
      logActivity: async (entry) => {
        supabase.db.activities.push({ ...entry, created_at: new Date().toISOString() });
      },
    },
    "@/lib/notifications": {
      notify: async (uid, template, payload) => {
        notifyCalls.push({ uid, template, payload });
      },
    },
    "@/lib/email": {
      sendCustomAdminEmail: async (p) => {
        adminAlerts.push(p);
        return true;
      },
      sendNotificationEmail: async (to, template, data) => {
        sentEmails.push({ to, template, data });
        return true;
      },
    },
    "@/lib/webhooks": {
      deliverWebhooks: async (uid, ev, data) => {
        sentWebhooks.push({ uid, ev, data });
      },
    },
    "@/lib/settings-store": {
      getSettings: async () => ({ ...settingsMap }),
      updateSetting: async (k, v) => {
        settingsMap[k] = v;
        return { ...settingsMap };
      },
    },
    "@/lib/subscription": {
      getEffectiveUserPlan: async () => {
        const { PLANS } = loader.loadTs("@/lib/plans");
        return { plan: PLANS.GOLD, isExpired: false };
      },
      checkPlanFeature: async () => ({ ok: true, status: 200 }),
    },
    "@/lib/billing-engine": {
      processSubscriptionLifecycle: async () => ({ processed: 0 }),
    },
    "@/lib/crypto-envelope": {
      isAcmeEncryptionConfigured: () => false,
    },
    "@/lib/acme-service": {
      runCertificateRenewalSweep: async () => ({ checked: 0 }),
    },
  });

  const subIdRoute = loader.loadTs("@/app/api/subdomains/[id]/route");
  const subRoute = loader.loadTs("@/app/api/subdomains/route");
  const dnsRoute = loader.loadTs("@/app/api/dns/route");
  const dnsIdRoute = loader.loadTs("@/app/api/dns/[id]/route");
  const apiKeysRoute = loader.loadTs("@/app/api/api-keys/route");
  const abuseReportRoute = loader.loadTs("@/app/api/abuse-report/route");
  const adminSubIdRoute = loader.loadTs("@/app/api/admin/subdomains/[id]/route");
  const adminAbuseRoute = loader.loadTs("@/app/api/admin/abuse/route");
  const reportRoute = loader.loadTs("@/app/api/report/route");
  const reportIdRoute = loader.loadTs("@/app/api/report/[id]/route");
  const cronRoute = loader.loadTs("@/app/api/cron/subscriptions/route");
  const repMod = loader.loadTs("@/lib/url-reputation");
  const staleMod = loader.loadTs("@/lib/stale-records");

  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  }

  console.log("\n=== Gap 1: Abuse Prevention Tests ===");

  await test("PATCH /api/subdomains/[id] runs inspectDnsTargetSafety and blocks malicious target swap", async () => {
    cfCalls.length = 0;
    sessionUserId = "user-1";

    // Block metadata/private IP swap
    const badIpRes = await subIdRoute.PATCH(
      new Request("http://localhost/api/subdomains/sub-alpha", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: "169.254.169.254" }),
      }),
      { params: Promise.resolve({ id: "sub-alpha" }) },
    );
    assert.equal(badIpRes.status, 403);

    // Block CNAME shortener malware forwarder swap
    const badCnameRes = await subIdRoute.PATCH(
      new Request("http://localhost/api/subdomains/sub-alpha", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "CNAME", target: "bit.ly" }),
      }),
    { params: Promise.resolve({ id: "sub-alpha" }) },
    );
    assert.equal(badCnameRes.status, 403);
    assert.equal(cfCalls.filter((c) => c.op === "update").length, 0);

    // Clean target edit still works (200)
    const okRes = await subIdRoute.PATCH(
      new Request("http://localhost/api/subdomains/sub-alpha", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: "198.51.100.11" }),
      }),
      { params: Promise.resolve({ id: "sub-alpha" }) },
    );
    assert.equal(okRes.status, 200);
    assert.equal(cfCalls.filter((c) => c.op === "update").length, 1);
  });

  await test("Daily URL reputation rescan suspends confirmed matches, deletes CF records, and alerts admins", async () => {
    cfCalls.length = 0;
    adminAlerts.length = 0;
    sentEmails.length = 0;

    const scan = await repMod.runTargetReputationRescan({
      supabase,
      deleteDnsRecord: async (id) => {
        cfCalls.push({ op: "delete", id });
        return { result: { id } };
      },
      logActivity: async () => {},
      sendAdminAlert: async (p) => {
        adminAlerts.push(p);
      },
      sendOwnerNotice: async (to, fqdn, reason) => {
        sentEmails.push({ to, template: "account_banned", data: { fqdn, reason } });
      },
      getSettings: async () => ({}),
      checkHostReputation: async (host) =>
        host === "evil-c2.bad.example"
          ? { malicious: true, urlStatus: "online", provider: "urlhaus-mock", reason: "Confirmed C2 host" }
          : { malicious: false, provider: "clean" },
    });

    assert.equal(scan.matches, 1);
    assert.equal(scan.suspendedSubdomains, 1);
    assert.equal(scan.removedRecords, 1);
    assert.equal(scan.alertedAdmins, 1);
    assert.equal(supabase.db.subdomains.find((s) => s.id === "sub-bad").status, "SUSPENDED");
    assert.equal(supabase.db.dns_records.find((r) => r.id === "dns-bad-rec").status, "SUSPENDED");
    assert.ok(cfCalls.some((c) => c.op === "delete" && c.id === "cf-bad-1"));
    assert.equal(adminAlerts[0].to, "secops@example.com");
    assert.equal(sentEmails[0].to, "owner@example.com");

    // Clean subdomain stays ACTIVE
    assert.equal(supabase.db.subdomains.find((s) => s.id === "sub-alpha").status, "ACTIVE");
  });

  await test("Public anonymous abuse report works without login and enforces rate limits", async () => {
    sessionUserId = null;
    adminAlerts.length = 0;
    process.env.ADMIN_EMAIL = "abuse-desk@example.com";

    const okReport = await abuseReportRoute.POST(
      new Request("http://localhost/api/abuse-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domain: "https://alpha.example.com/phish",
          category: "PHISHING",
          details: "Fake login portal impersonating banking credentials at /phish.",
          reporterEmail: "watcher@security.org",
        }),
      }),
    );
    assert.equal(okReport.status, 201);
    const repData = await okReport.json();
    assert.equal(repData.success, true);
    assert.equal(repData.matchedSubdomain, true);
    assert.ok(adminAlerts.some((a) => a.to === "abuse-desk@example.com"));

    // Hit per-domain rate limit (3 max) -> 4th returns 429
    for (let i = 0; i < 2; i += 1) {
      await abuseReportRoute.POST(
        new Request("http://localhost/api/abuse-report", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            domain: "alpha.example.com",
            category: "PHISHING",
            details: "Duplicate follow up report with full evidence payload.",
          }),
        }),
      );
    }
    const rateLimited = await abuseReportRoute.POST(
      new Request("http://localhost/api/abuse-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domain: "alpha.example.com",
          category: "PHISHING",
          details: "4th report exceeds domain hourly limit.",
        }),
      }),
    );
    assert.equal(rateLimited.status, 429);
  });

  console.log("\n=== Gap 2: Certbot CLI Auth & Cleanup Hooks Tests ===");

  await test("Certbot scoped key + CLI auth-hook & cleanup-hook manage only exact _acme-challenge TXT values", async () => {
    sessionUserId = "user-1";
    const keyRes = await apiKeysRoute.POST(
      new Request("http://localhost/api/api-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Certbot Host Key",
          scopes: ["subdomains:read", "dns:read", "dns:write"],
          dnsPolicy: {
            allowedDomains: ["example.com"],
            allowedPrefixes: ["alpha.example.com"],
            allowedRecordTypes: ["TXT"],
            allowedOperations: ["CREATE", "READ", "DELETE"],
            lockSubdomainApex: true,
            acmeChallengeOnly: true,
          },
        }),
      }),
    );
    assert.equal(keyRes.status, 201);
    const certbotKey = (await keyRes.json()).key;

    // Spin up lightweight local HTTP server forwarding to our Next route handlers
    sessionUserId = null;
    const server = http.createServer(async (req, res) => {
      const chunks = [];
      for await (const ch of req) chunks.push(ch);
      const rawBody = Buffer.concat(chunks).toString("utf8");
      const url = `http://127.0.0.1:${server.address().port}${req.url}`;
      const webReq = new Request(url, {
        method: req.method,
        headers: req.headers,
        body: ["GET", "HEAD", "DELETE"].includes(req.method) ? undefined : rawBody,
      });

      let webRes;
      if (req.url === "/api/subdomains" && req.method === "GET") {
        webRes = await subRoute.GET(webReq);
      } else if (req.url.startsWith("/api/subdomains/") && req.method === "GET") {
        const sid = req.url.split("/").pop();
        webRes = await subIdRoute.GET(webReq, { params: Promise.resolve({ id: sid }) });
      } else if (req.url === "/api/dns" && req.method === "POST") {
        webRes = await dnsRoute.POST(webReq);
      } else if (req.url.startsWith("/api/dns/") && req.method === "DELETE") {
        const did = req.url.split("/").pop();
        webRes = await dnsIdRoute.DELETE(webReq, { params: Promise.resolve({ id: did }) });
      } else {
        webRes = MockNextResponse.json({ error: "Not found" }, { status: 404 });
      }

      res.writeHead(webRes.status, Object.fromEntries(webRes.headers.entries()));
      res.end(await webRes.text());
    });

    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const apiBase = `http://127.0.0.1:${server.address().port}`;
    const stateFile = path.join(os.tmpdir(), `subdns-certbot-test-${Date.now()}.json`);

    try {
      // Scoped key CANNOT touch apex, non-challenge TXT, or beta.example.com
      const apexTry = await dnsRoute.POST(
        new Request("http://localhost/api/dns", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${certbotKey}` },
          body: JSON.stringify({
            subdomainId: "sub-alpha",
            type: "TXT",
            name: "alpha.example.com",
            content: "hijack",
          }),
        }),
      );
      assert.equal(apexTry.status, 403);

      const nonChallengeTry = await dnsRoute.POST(
        new Request("http://localhost/api/dns", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${certbotKey}` },
          body: JSON.stringify({
            subdomainId: "sub-alpha",
            type: "TXT",
            name: "_custom.alpha.example.com",
            content: "not-acme",
          }),
        }),
      );
      assert.equal(nonChallengeTry.status, 403);

      const otherProjTry = await dnsRoute.POST(
        new Request("http://localhost/api/dns", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${certbotKey}` },
          body: JSON.stringify({
            subdomainId: "sub-beta",
            type: "TXT",
            name: "_acme-challenge.beta.example.com",
            content: "cross-project",
          }),
        }),
      );
      assert.equal(otherProjTry.status, 403);

      // Run Certbot auth-hook for two parallel challenge values on alpha.example.com (e.g. apex + wildcard)
      const hook1 = await runCli(
        ["acme", "auth-hook", "--state-file", stateFile, "--wait", "0"],
        {
          SUBDNS_API_KEY: certbotKey,
          SUBDNS_API_URL: apiBase,
          CERTBOT_DOMAIN: "alpha.example.com",
          CERTBOT_VALIDATION: "tok-run-111",
        },
      );
      assert.equal(hook1.code, 0, hook1.stderr);
      const id1 = hook1.stdout.trim();

      const hook2 = await runCli(
        ["acme", "auth-hook", "--state-file", stateFile, "--wait", "0"],
        {
          SUBDNS_API_KEY: certbotKey,
          SUBDNS_API_URL: apiBase,
          CERTBOT_DOMAIN: "*.alpha.example.com",
          CERTBOT_VALIDATION: "tok-run-222",
        },
      );
      assert.equal(hook2.code, 0, hook2.stderr);
      const id2 = hook2.stdout.trim();

      assert.ok(supabase.db.dns_records.some((r) => r.id === id1 && r.content === "tok-run-111"));
      assert.ok(supabase.db.dns_records.some((r) => r.id === id2 && r.content === "tok-run-222"));

      // Verify both TXT records simultaneously coexist in Cloudflare at _acme-challenge.alpha.example.com
      const cfChallenges = cfRecords.filter(
        (r) => r.type === "TXT" && r.name === "_acme-challenge.alpha.example.com",
      );
      assert.equal(cfChallenges.length, 2);
      assert.deepEqual(
        cfChallenges.map((c) => c.content).sort(),
        ["tok-run-111", "tok-run-222"],
      );

      // Cleanup ONLY run 1 -> tok-run-222 AND pre-existing SPF TXT must remain untouched!
      const clean1 = await runCli(
        ["acme", "cleanup-hook", "--state-file", stateFile],
        {
          SUBDNS_API_KEY: certbotKey,
          SUBDNS_API_URL: apiBase,
          CERTBOT_DOMAIN: "alpha.example.com",
          CERTBOT_VALIDATION: "tok-run-111",
          CERTBOT_AUTH_OUTPUT: id1,
        },
      );
      assert.equal(clean1.code, 0, clean1.stderr);

      assert.ok(!supabase.db.dns_records.some((r) => r.id === id1), "Run 1 record deleted");
      assert.ok(supabase.db.dns_records.some((r) => r.id === id2 && r.content === "tok-run-222"), "Run 2 value preserved");
      assert.ok(supabase.db.dns_records.some((r) => r.id === "dns-keep-txt"), "Pre-existing TXT preserved");

      // Cleanup run 2 (*.alpha.example.com) -> both challenge records gone cleanly
      const clean2 = await runCli(
        ["acme", "cleanup-hook", "--state-file", stateFile],
        {
          SUBDNS_API_KEY: certbotKey,
          SUBDNS_API_URL: apiBase,
          CERTBOT_DOMAIN: "*.alpha.example.com",
          CERTBOT_VALIDATION: "tok-run-222",
          CERTBOT_AUTH_OUTPUT: id2,
        },
      );
      assert.equal(clean2.code, 0, clean2.stderr);
      assert.ok(!supabase.db.dns_records.some((r) => r.id === id2), "Run 2 record deleted");
      assert.ok(supabase.db.dns_records.some((r) => r.id === "dns-keep-txt"), "Pre-existing TXT still preserved");
    } finally {
      server.close();
      if (fs.existsSync(stateFile)) fs.unlinkSync(stateFile);
    }
  });

  console.log("\n=== Gap 3: Stale Record Emails & Opt-In Auto-Delete Tests ===");

  await test("Emails owner when stale and sends pre-delete email before opt-in auto-delete; keeps opt-out safe", async () => {
    sentEmails.length = 0;
    sentWebhooks.length = 0;
    const now = new Date();
    const tenDaysAgo = new Date(now.getTime() - 10 * 86400_000).toISOString();
    const pastExpiry = new Date(now.getTime() - 3600_000).toISOString();

    supabase.db.dns_records.push(
      {
        id: "rec-optout",
        subdomain_id: "sub-alpha",
        type: "A",
        name: "keep.alpha",
        content: "198.51.100.140",
        ttl: 1,
        proxied: false,
        status: "ACTIVE",
        cloudflare_id: "cf-optout-1",
        managed_by_subdns: true,
        last_seen_at: tenDaysAgo,
        lease_expires_at: pastExpiry,
        stale_warn_days: 3,
        auto_delete_stale: false, // Opt-out by default!
      },
      {
        id: "rec-optin",
        subdomain_id: "sub-alpha",
        type: "A",
        name: "ephem.alpha",
        content: "198.51.100.141",
        ttl: 1,
        proxied: false,
        status: "ACTIVE",
        cloudflare_id: "cf-optin-1",
        managed_by_subdns: true,
        last_seen_at: tenDaysAgo,
        lease_expires_at: pastExpiry,
        stale_warn_days: 3,
        auto_delete_stale: true, // Opted-in!
      },
    );

    let clockMs = now.getTime();

    // If warning email delivery fails, pre_delete_notified_at must NOT be set and record cannot be deleted
    const failedEmailSweep = await staleMod.runStaleRecordsSweep({
      supabase,
      deleteDnsRecord: async (id) => ({ result: { id } }),
      logActivity: async () => {},
      deliverWebhooks: async () => {},
      sendNotificationEmail: async () => false,
      now: () => new Date(clockMs),
    });
    assert.equal(failedEmailSweep.warned, 0);
    assert.equal(failedEmailSweep.preDeleteWarned, 0);
    assert.equal(failedEmailSweep.reaped, 0);
    assert.ok(!supabase.db.dns_records.find((r) => r.id === "rec-optin").pre_delete_notified_at);

    const sweep1 = await staleMod.runStaleRecordsSweep({
      supabase,
      deleteDnsRecord: async (id) => ({ result: { id } }),
      logActivity: async () => {},
      deliverWebhooks: async (uid, ev, data) => sentWebhooks.push({ uid, ev, data }),
      sendNotificationEmail: async (to, template, data) => {
        sentEmails.push({ to, template, data });
        return true;
      },
      now: () => new Date(clockMs),
    });

    // Sweep 1 warns BOTH records via dns_stale_warning + sends dns_auto_delete_warning for opt-in WITHOUT deleting yet!
    assert.equal(sweep1.warned, 2);
    assert.equal(sweep1.preDeleteWarned, 1);
    assert.equal(sweep1.reaped, 0);
    assert.equal(sentEmails.filter((e) => e.template === "dns_stale_warning").length, 2);
    assert.equal(sentEmails.filter((e) => e.template === "dns_auto_delete_warning").length, 1);
    assert.ok(supabase.db.dns_records.some((r) => r.id === "rec-optin"), "Must wait 72h before auto-delete");

    // 71 hours later: still inside mandatory 72h notice window -> MUST NOT delete!
    clockMs = now.getTime() + 71 * 3600_000;
    const earlySweep = await staleMod.runStaleRecordsSweep({
      supabase,
      deleteDnsRecord: async (id) => ({ result: { id } }),
      logActivity: async () => {},
      deliverWebhooks: async () => {},
      sendNotificationEmail: async () => true,
      now: () => new Date(clockMs),
    });
    assert.equal(earlySweep.reaped, 0);
    assert.ok(supabase.db.dns_records.some((r) => r.id === "rec-optin"), "Blocked before 72h");

    // 72h+1s later -> deletes ONLY rec-optin; rec-optout MUST stay intact because auto_delete_stale=false!
    clockMs = now.getTime() + 72 * 3600_000 + 1000;
    const sweep2 = await staleMod.runStaleRecordsSweep({
      supabase,
      deleteDnsRecord: async (id) => ({ result: { id } }),
      logActivity: async () => {},
      deliverWebhooks: async (uid, ev, data) => sentWebhooks.push({ uid, ev, data }),
      sendNotificationEmail: async (to, template, data) => {
        sentEmails.push({ to, template, data });
        return true;
      },
      now: () => new Date(clockMs),
    });

    assert.equal(sweep2.reaped, 1);
    assert.ok(!supabase.db.dns_records.some((r) => r.id === "rec-optin"), "Opt-in expired record deleted after >=72h");
    assert.ok(supabase.db.dns_records.some((r) => r.id === "rec-optout"), "Opt-out record never auto-deleted");
  });

  console.log("\n=== Review Hardening Tests (Items 1-7) ===");

  await test("Missing URLHAUS_AUTH_KEY or failed lookup logs warning & never records target as clean", async () => {
    const prevKey = process.env.URLHAUS_AUTH_KEY;
    const prevWebRisk = process.env.GOOGLE_WEB_RISK_API_KEY;
    delete process.env.URLHAUS_AUTH_KEY;
    delete process.env.GOOGLE_WEB_RISK_API_KEY;

    const warnings = [];
    const uncheckedRes = await repMod.checkTargetReputation("alpha-check.example", "A", {
      getSettings: async () => ({}),
      warnLog: (m) => warnings.push(m),
    });
    assert.equal(uncheckedRes.checked, false);
    assert.equal(uncheckedRes.status, "unchecked");
    assert.notEqual(uncheckedRes.status, "clean");
    assert.ok(warnings.some((w) => w.includes("URLHAUS_AUTH_KEY")));

    // Lookup error returns error / checked=false without caching clean
    process.env.URLHAUS_AUTH_KEY = "test-urlhaus-key";
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response("upstream error", { status: 503 });
    try {
      const errWarnings = [];
      const errRes = await repMod.checkTargetReputation("fail-lookup.example", "A", {
        getSettings: async () => ({}),
        warnLog: (m) => errWarnings.push(m),
      });
      assert.equal(errRes.checked, false);
      assert.equal(errRes.status, "error");
      assert.ok(errWarnings.some((w) => w.includes("HTTP 503")));
    } finally {
      globalThis.fetch = origFetch;
      if (prevKey !== undefined) process.env.URLHAUS_AUTH_KEY = prevKey;
      else delete process.env.URLHAUS_AUTH_KEY;
      if (prevWebRisk !== undefined) process.env.GOOGLE_WEB_RISK_API_KEY = prevWebRisk;
    }
  });

  await test("Shared hosts (github.io, vercel.app) queue for manual review instead of auto-suspending, and admin restore reverses suspensions", async () => {
    supabase.db.subdomains.push({
      id: "sub-shared-gh",
      user_id: "user-1",
      name: "docs",
      domain: "example.com",
      full_domain: "docs.example.com",
      type: "CNAME",
      target: "tenant.github.io",
      status: "ACTIVE",
      dns_mode: "STANDARD",
      proxied: false,
      cloudflare_id: "cf-shared-gh",
    });
    supabase.db.subdomains.push({
      id: "sub-shared-vercel",
      user_id: "user-1",
      name: "app",
      domain: "example.com",
      full_domain: "app.example.com",
      type: "CNAME",
      target: "my-preview.vercel.app",
      status: "ACTIVE",
      dns_mode: "STANDARD",
      proxied: false,
      cloudflare_id: "cf-shared-vercel",
    });

    const scanRes = await repMod.runTargetReputationRescan({
      supabase,
      getSettings: async () => ({}),
      updateSetting: async () => ({}),
      sendAdminAlert: async () => {},
      logActivity: async () => {},
      checkHostReputation: async (host) =>
        host.endsWith("github.io") || host.endsWith("vercel.app")
          ? { malicious: true, urlStatus: "online", provider: "urlhaus", reason: "Shared host matched" }
          : { malicious: false, provider: "clean" },
    });

    assert.equal(scanRes.suspendedSubdomains, 0);
    assert.equal(scanRes.flaggedForReview, 2);
    assert.equal(supabase.db.subdomains.find((s) => s.id === "sub-shared-gh").status, "ACTIVE");
    assert.equal(supabase.db.subdomains.find((s) => s.id === "sub-shared-vercel").status, "ACTIVE");

    // Admin restores sub-bad via PATCH /api/admin/subdomains/[id]
    sessionUserId = "admin-1";
    cfCalls.length = 0;
    const restoreRes = await adminSubIdRoute.PATCH(
      new Request("http://localhost/api/admin/subdomains/sub-bad", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "ACTIVE", reason: "False positive verified" }),
      }),
      { params: Promise.resolve({ id: "sub-bad" }) },
    );
    assert.equal(restoreRes.status, 200);
    assert.equal(supabase.db.subdomains.find((s) => s.id === "sub-bad").status, "ACTIVE");
    assert.equal(supabase.db.dns_records.find((r) => r.id === "dns-bad-rec").status, "ACTIVE");
    assert.ok(cfCalls.some((c) => c.op === "create" && c.payload.name === "badhost"));

    // Admin takedown & restore round-trip via /api/admin/abuse
    const badFlag = supabase.db.abuse_flags.find((f) => f.subdomain_name === "badhost");
    assert.ok(badFlag);
    const takedownRes = await adminAbuseRoute.PATCH(
      new Request("http://localhost/api/admin/abuse", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: badFlag.id, reviewStatus: "rejected", takedown: true }),
      }),
    );
    assert.equal(takedownRes.status, 200);
    assert.equal(supabase.db.subdomains.find((s) => s.id === "sub-bad").status, "SUSPENDED");

    const abuseRestoreRes = await adminAbuseRoute.PATCH(
      new Request("http://localhost/api/admin/abuse", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: badFlag.id, reviewStatus: "approved", restore: true }),
      }),
    );
    assert.equal(abuseRestoreRes.status, 200);
    assert.equal((await abuseRestoreRes.json()).restoredSubdomain, true);
    assert.equal(supabase.db.subdomains.find((s) => s.id === "sub-bad").status, "ACTIVE");

    const flagsListRes = await adminAbuseRoute.GET(
      new Request("http://localhost/api/admin/abuse?status=all"),
    );
    assert.equal(flagsListRes.status, 200);
  });

  await test("Batched rescan rotates cursor and runDailyCronJobs isolates individual job failures", async () => {
    settingsMap.reputation_scan_cursor = "0";
    const batch1 = await repMod.runTargetReputationRescan({
      supabase,
      getSettings: async () => ({ ...settingsMap }),
      updateSetting: async (k, v) => {
        settingsMap[k] = v;
        return { ...settingsMap };
      },
      batchSize: 1,
      maxItems: 2,
      checkHostReputation: async () => ({ malicious: false, checked: true, provider: "mock" }),
      logActivity: async () => {},
    });
    assert.equal(batch1.batchesProcessed, 2);
    assert.equal(settingsMap.reputation_scan_cursor, "2");

    // Failing subscription lifecycle job must NOT stop staleRecords or reputationScan jobs
    let staleRan = false;
    let repRan = false;
    const cronSummary = await cronRoute.runDailyCronJobs({
      processSubscriptionLifecycle: async () => {
        throw new Error("Simulated billing DB blip");
      },
      isAcmeEncryptionConfigured: () => false,
      runStaleRecordsSweep: async () => {
        staleRan = true;
        return { checked: 1, warned: 0, preDeleteWarned: 0, reaped: 0 };
      },
      runTargetReputationRescan: async () => {
        repRan = true;
        return { scanned: 1, verifiedClean: 1, unchecked: 0, failed: 0, matches: 0, flaggedForReview: 0, suspendedSubdomains: 0, removedRecords: 0, alertedAdmins: 0, batchesProcessed: 1, timedOut: false };
      },
    });
    assert.equal(staleRan, true);
    assert.equal(repRan, true);
    assert.equal(cronSummary.ok, false);
    assert.ok(cronSummary.errors.subscriptions.includes("Simulated billing DB blip"));
  });

  await test("Admin report endpoints handle null user_id safely without throwing or calling notify(null)", async () => {
    sessionUserId = null;
    notifyCalls.length = 0;

    // Submit public report for an unowned host -> inserts report with user_id = undefined/null
    const anonRes = await abuseReportRoute.POST(
      new Request("http://localhost/api/abuse-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domain: "orphan.unknown.example",
          category: "SCAM",
          details: "Anonymous report targeting non-owned hostname without user_id.",
          reporterEmail: "tip@anon.example",
        }),
      }),
    );
    assert.equal(anonRes.status, 201);
    const anonReport = supabase.db.reports.find((r) => r.reported_domain === "orphan.unknown.example");
    assert.ok(anonReport);
    assert.equal(anonReport.user_id ?? null, null);

    // Admin fetches GET /api/report and updates status on null user_id report
    sessionUserId = "admin-1";
    const listRes = await reportRoute.GET(new Request("http://localhost/api/report"));
    assert.equal(listRes.status, 200);
    const listed = await listRes.json();
    const matched = listed.reports.find((r) => r.id === anonReport.id);
    assert.ok(matched);
    assert.equal(matched.reporterEmail, "tip@anon.example");

    const patchRes = await reportIdRoute.PATCH(
      new Request(`http://localhost/api/report/${anonReport.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "RESOLVED" }),
      }),
      { params: Promise.resolve({ id: anonReport.id }) },
    );
    assert.equal(patchRes.status, 200);
    assert.equal(notifyCalls.length, 0, "Must never call notify(null, ...)");
  });

  console.log(`\nAll ${passed} gap-closure tests passed cleanly!\n`);
}

main().catch((err) => {
  console.error("\nTEST FAILURE:", err);
  process.exit(1);
});
