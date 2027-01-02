import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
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

class MockNextRequest extends Request {
  constructor(url, init = {}) {
    super(url, init);
    this.nextUrl = new URL(url);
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
        target: ts.ModuleKind.ES2022,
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
    domain_verifications: [...(seed.domain_verifications || [])],
    activities: [...(seed.activities || [])],
    abuse_flags: [...(seed.abuse_flags || [])],
    api_keys: [...(seed.api_keys || [])],
    subscriptions: [...(seed.subscriptions || [])],
    plan_configs: [...(seed.plan_configs || [])],
    app_settings: [...(seed.app_settings || [])],
  };

  function makeBuilder(table) {
    const state = {
      filters: [],
      inFilters: [],
      action: "select",
      head: false,
      insertData: null,
      updateData: null,
      limitCount: null,
    };

    function enrichRow(row) {
      const copy = { ...row };
      if (table === "dns_records" && row.subdomain_id) {
        const sub = db.subdomains.find((s) => s.id === row.subdomain_id);
        if (sub) {
          copy.subdomains = { ...sub };
          copy.subdomain = { ...sub };
        }
      }
      if (table === "subdomains") {
        copy.dns_records = db.dns_records.filter((d) => d.subdomain_id === row.id);
      }
      if (table === "domain_verifications") {
        copy.user = db.users.find((u) => u.id === row.user_id) ?? null;
        copy.subdomain = db.subdomains.find((s) => s.id === row.subdomain_id) ?? null;
      }
      return copy;
    }

    function readCol(row, col) {
      if (!col.includes(".")) return row[col];
      const [rel, field] = col.split(".");
      return enrichRow(row)[rel]?.[field];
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
      limit(n) {
        state.limitCount = n;
        return builder;
      },
      range() {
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
      let rows = (db[table] || []).filter(matches);
      if (state.action === "insert") {
        const inserted = state.insertData.map((r, i) => {
          const item = { id: r.id || `${table}-${db[table].length + i + 1}`, ...r };
          db[table].push(item);
          return enrichRow(item);
        });
        return { data: singleMode ? inserted[0] : inserted, error: null };
      }
      if (state.action === "update") {
        const updated = rows.map((r) => {
          Object.assign(r, state.updateData);
          return enrichRow(r);
        });
        return { data: singleMode ? (updated[0] ?? null) : updated, error: null };
      }
      if (state.action === "delete") {
        db[table] = (db[table] || []).filter((r) => !matches(r));
        return { data: rows.map(enrichRow), error: null };
      }
      if (state.head) {
        return { data: null, count: rows.length, error: null };
      }
      if (typeof state.limitCount === "number") {
        rows = rows.slice(0, state.limitCount);
      }
      const enriched = rows.map(enrichRow);
      if (singleMode) {
        if (required && enriched.length === 0) {
          return { data: null, error: { message: "Not found" } };
        }
        return { data: enriched[0] ?? null, error: null };
      }
      return { data: enriched, error: null };
    }

    return builder;
  }

  return {
    db,
    supabase: {
      from: (table) => makeBuilder(table),
    },
  };
}

async function main() {
  console.log("Running Platform DNS Onboarding & Verification Tests...");

  const mem = createInMemorySupabase({
    users: [
      { id: "u-alice", name: "Alice", email: "alice@example.com", role: "USER", plan: "GOLD", is_banned: false },
      { id: "u-bob", name: "Bob", email: "bob@example.com", role: "USER", plan: "GOLD", is_banned: false },
      { id: "u-admin", name: "Admin", email: "admin@example.com", role: "ADMIN", plan: "GOLD", is_banned: false },
    ],
    root_domains: [
      { id: "rd-1", domain: "m2hio.in", zone_id: "zone-m2h", is_active: true, is_default: true },
      { id: "rd-nozone", domain: "unconfigured.in", zone_id: "", is_active: true, is_default: false },
    ],
    subdomains: [
      {
        id: "sub-alpha",
        user_id: "u-alice",
        name: "alpha",
        domain: "m2hio.in",
        full_domain: "alpha.m2hio.in",
        type: "A",
        target: "203.0.113.10",
        proxied: false,
        dns_mode: "STANDARD",
        status: "ACTIVE",
        cloudflare_id: "cf-alpha-apex-a",
      },
      {
        id: "sub-beta",
        user_id: "u-bob",
        name: "beta",
        domain: "m2hio.in",
        full_domain: "beta.m2hio.in",
        type: "A",
        target: "203.0.113.20",
        proxied: false,
        dns_mode: "STANDARD",
        status: "ACTIVE",
        cloudflare_id: "cf-beta-apex-a",
      },
      {
        id: "sub-nozone",
        user_id: "u-alice",
        name: "alpha",
        domain: "unconfigured.in",
        full_domain: "alpha.unconfigured.in",
        type: "A",
        target: "203.0.113.30",
        proxied: false,
        dns_mode: "STANDARD",
        status: "ACTIVE",
        cloudflare_id: "cf-nozone-1",
      },
      {
        id: "sub-bulk",
        user_id: "u-alice",
        name: "staging",
        domain: "m2hio.in",
        full_domain: "staging.m2hio.in",
        type: "A",
        target: "203.0.113.40",
        proxied: false,
        dns_mode: "STANDARD",
        status: "ACTIVE",
        cloudflare_id: "cf-staging-1",
      },
      {
        id: "sub-adm-susp",
        user_id: "u-alice",
        name: "demo",
        domain: "m2hio.in",
        full_domain: "demo.m2hio.in",
        type: "A",
        target: "203.0.113.50",
        proxied: false,
        dns_mode: "STANDARD",
        status: "ACTIVE",
        cloudflare_id: "cf-demo-1",
      },
    ],
    dns_records: [
      {
        id: "rec-alpha-apex-a",
        subdomain_id: "sub-alpha",
        type: "A",
        name: "alpha",
        content: "203.0.113.10",
        ttl: 1,
        proxied: false,
        status: "ACTIVE",
        cloudflare_id: "cf-alpha-apex-a",
        managed_by_subdns: true,
      },
    ],
  });

  // Live Cloudflare mock zone state
  const cfLive = [
    { id: "cf-alpha-apex-a", type: "A", name: "alpha.m2hio.in", content: "203.0.113.10", ttl: 1, proxied: false },
    { id: "cf-beta-apex-a", type: "A", name: "beta.m2hio.in", content: "203.0.113.20", ttl: 1, proxied: false },
    // Pre-existing third-party _vercel TXT belonging to another owner that must NEVER be overwritten or deleted
    { id: "cf-other-vercel", type: "TXT", name: "_vercel.m2hio.in", content: "vc-domain-verify=beta.m2hio.in,existingtok123", ttl: 1, proxied: false },
  ];
  const cfOps = [];
  let cfSeq = 100;

  const mockCloudflare = {
    async listDnsRecords(params = {}, zoneId) {
      cfOps.push({ op: "list", params, zoneId });
      const results = cfLive.filter((r) => {
        if (params.type && r.type !== params.type) return false;
        if (params.name) {
          const want = params.name.toLowerCase();
          if (r.name.toLowerCase() !== want && r.name.toLowerCase() !== `${want}.m2hio.in`) {
            return false;
          }
        }
        return true;
      });
      return { success: true, result: results };
    },
    async detectDuplicateRecords(type, name, content) {
      const fqdn = name.endsWith(".m2hio.in") ? name : `${name}.m2hio.in`;
      return cfLive.some(
        (r) => r.type === type && r.name.toLowerCase() === fqdn.toLowerCase() && r.content === content,
      );
    },
    async createDnsRecord(params, zoneId) {
      cfOps.push({ op: "create", params, zoneId });
      cfSeq += 1;
      const fqdn = params.name.endsWith(".m2hio.in") ? params.name : `${params.name}.m2hio.in`;
      const row = {
        id: `cf-gen-${cfSeq}`,
        type: params.type,
        name: fqdn,
        content: params.content,
        ttl: params.ttl || 1,
        proxied: Boolean(params.proxied),
      };
      cfLive.push(row);
      return { success: true, result: row };
    },
    async updateDnsRecord(recordId, params, zoneId) {
      cfOps.push({ op: "update", recordId, params, zoneId });
      const idx = cfLive.findIndex((r) => r.id === recordId);
      if (idx >= 0) {
        cfLive[idx] = { ...cfLive[idx], ...params };
      }
      return { success: true, result: cfLive[idx] };
    },
    async deleteDnsRecord(recordId, zoneId) {
      cfOps.push({ op: "delete", recordId, zoneId });
      const idx = cfLive.findIndex((r) => r.id === recordId);
      if (idx >= 0) cfLive.splice(idx, 1);
      return { success: true, result: { id: recordId } };
    },
    async validateDnsRecord() {
      return { valid: true };
    },
    async checkDnsPropagation(domain) {
      return { resolved: true, domain, ips: ["203.0.113.10"], cloudflare: false };
    },
  };

  // Override global validateDnsRecord via real dns-validation in loader
  const plansBase = createTsLoader({ "@/lib/supabase": { supabase: mem.supabase } }).loadTs("@/lib/plans");

  let sessionUserId = "u-alice";
  let sessionRole = "USER";

  const loader = createTsLoader({
    "next/server": { NextRequest: MockNextRequest, NextResponse: MockNextResponse },
    "next-auth": {
      getServerSession: async () =>
        sessionUserId ? { user: { id: sessionUserId, role: sessionRole } } : null,
    },
    "@/lib/auth": { authOptions: {} },
    "@/lib/supabase": { supabase: mem.supabase, supabaseService: mem.supabase },
    "./supabase": { supabase: mem.supabase, supabaseService: mem.supabase },
    "@/lib/cloudflare": mockCloudflare,
    "./cloudflare": mockCloudflare,
    "@/lib/rate-limit": {
      applyRateLimit: async () => ({ allowed: true }),
      enforceRateLimit: async () => null,
      getTrustedClientIp: () => "127.0.0.1",
    },
    "@/lib/activity": { logActivity: async () => {} },
    "./activity": { logActivity: async () => {} },
    "@/lib/notifications": { notify: async () => {} },
    "@/lib/email": {
      sendCustomAdminEmail: async () => true,
      sendNotificationEmail: async () => true,
    },
    "@/lib/settings-store": {
      getSettings: async () => ({ registrationOpen: "true", maxSubdomainLength: "63" }),
      updateSetting: async () => {},
    },
    "@/lib/plans-server": {
      getLivePlan: async () => plansBase.PLANS.GOLD,
      getLivePlans: async () => Object.values(plansBase.PLANS),
    },
    "@/lib/subscription": {
      getEffectiveUserPlan: async () => ({ plan: plansBase.PLANS.GOLD, planId: "GOLD", activeSubscription: null, isPaidActive: true }),
      checkPlanFeature: async () => ({ ok: true, plan: plansBase.PLANS.GOLD, status: 200 }),
    },
  });

  // Patch mockCloudflare.validateDnsRecord to use real validateDnsRecordInput
  const dnsVal = loader.loadTs("@/lib/dns-validation");
  mockCloudflare.validateDnsRecord = async (type, content, opts) =>
    dnsVal.validateDnsRecordInput(type, content, opts);

  const apiKeysLib = loader.loadTs("@/lib/api-key-auth");
  const dnsRoute = loader.loadTs("@/app/api/dns/route");
  const dnsIdRoute = loader.loadTs("@/app/api/dns/[id]/route");
  const subIdRoute = loader.loadTs("@/app/api/subdomains/[id]/route");
  const subBulkDeleteRoute = loader.loadTs("@/app/api/subdomains/bulk-delete/route");
  const adminSubIdRoute = loader.loadTs("@/app/api/admin/subdomains/[id]/route");
  const verRoute = loader.loadTs("@/app/api/subdomains/[id]/verifications/route");
  const verItemRoute = loader.loadTs("@/app/api/subdomains/[id]/verifications/[verId]/route");
  const adminVerRoute = loader.loadTs("@/app/api/admin/verifications/route");
  const urlReputation = loader.loadTs("@/lib/url-reputation");
  const platformGuides = loader.loadTs("@/lib/platform-guides");

  // --- 1. Host name resolution & @ support & security boundaries ---
  assert.deepEqual(
    dnsVal.resolveOwnedSubdomainTarget("@", "alpha", "m2hio.in"),
    { ok: true, relativeName: "alpha", fqdn: "alpha.m2hio.in" },
  );
  assert.deepEqual(
    dnsVal.resolveOwnedSubdomainTarget("resend._domainkey", "alpha", "m2hio.in"),
    { ok: true, relativeName: "resend._domainkey.alpha", fqdn: "resend._domainkey.alpha.m2hio.in" },
  );
  assert.deepEqual(
    dnsVal.resolveOwnedSubdomainTarget("resend._domainkey.alpha", "alpha", "m2hio.in"),
    { ok: true, relativeName: "resend._domainkey.alpha", fqdn: "resend._domainkey.alpha.m2hio.in" },
  );
  assert.deepEqual(
    dnsVal.resolveOwnedSubdomainTarget("resend._domainkey.alpha.m2hio.in", "alpha", "m2hio.in"),
    { ok: true, relativeName: "resend._domainkey.alpha", fqdn: "resend._domainkey.alpha.m2hio.in" },
  );

  for (const badRootOrSibling of ["m2hio.in", "beta.m2hio.in", "alpha-evil.m2hio.in", "_vercel.m2hio.in", "verified-for-netlify.m2hio.in"]) {
    const res = dnsVal.resolveOwnedSubdomainTarget(badRootOrSibling, "alpha", "m2hio.in");
    assert.equal(res.ok, false, `Must block ${badRootOrSibling}`);
    assert.equal(res.status, 403);
  }

  // Create Resend records (DKIM short name, SPF, Bounce MX, DMARC) + GitHub Pages + Railway
  const rDkim = await dnsRoute.POST(
    new MockNextRequest("http://localhost/api/dns", {
      method: "POST",
      body: JSON.stringify({
        subdomainId: "sub-alpha",
        type: "TXT",
        name: "resend._domainkey",
        content: "p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAv1",
      }),
    }),
  );
  assert.equal(rDkim.status, 201, "Resend DKIM short name resend._domainkey must succeed");
  assert.equal((await rDkim.json()).record.name, "resend._domainkey.alpha");

  const rSpf = await dnsRoute.POST(
    new MockNextRequest("http://localhost/api/dns", {
      method: "POST",
      body: JSON.stringify({
        subdomainId: "sub-alpha",
        type: "TXT",
        name: "send",
        content: "v=spf1 include:amazonses.com ~all",
      }),
    }),
  );
  assert.equal(rSpf.status, 201);

  const rMx = await dnsRoute.POST(
    new MockNextRequest("http://localhost/api/dns", {
      method: "POST",
      body: JSON.stringify({
        subdomainId: "sub-alpha",
        type: "MX",
        name: "send.alpha",
        content: "feedback-smtp.us-east-1.amazonses.com",
        priority: 10,
      }),
    }),
  );
  assert.equal(rMx.status, 201);

  const rRailwayTxt = await dnsRoute.POST(
    new MockNextRequest("http://localhost/api/dns", {
      method: "POST",
      body: JSON.stringify({
        subdomainId: "sub-alpha",
        type: "TXT",
        name: "_railway-verify.alpha.m2hio.in",
        content: "railway-verify=rw_tok_123456",
      }),
    }),
  );
  assert.equal(rRailwayTxt.status, 201);

  // Direct _vercel write via normal /api/dns MUST be rejected 403
  cfOps.length = 0;
  const rDirectVercelDenied = await dnsRoute.POST(
    new MockNextRequest("http://localhost/api/dns", {
      method: "POST",
      body: JSON.stringify({
        subdomainId: "sub-alpha",
        type: "TXT",
        name: "_vercel.m2hio.in",
        content: "vc-domain-verify=alpha.m2hio.in,hacker",
      }),
    }),
  );
  assert.equal(rDirectVercelDenied.status, 403);
  assert.equal(cfOps.length, 0);

  // --- 2. CNAME conflicts (plain words, no auto-delete!) ---
  const rConflictCname = await dnsRoute.POST(
    new MockNextRequest("http://localhost/api/dns", {
      method: "POST",
      body: JSON.stringify({
        subdomainId: "sub-alpha",
        type: "CNAME",
        name: "@",
        content: "cname.vercel-dns.com",
      }),
    }),
  );
  assert.equal(rConflictCname.status, 409, "CNAME at @ with existing A record must return 409");
  const conflictJson = await rConflictCname.json();
  assert.equal(conflictJson.code, "CNAME_CONFLICT");
  assert.ok(conflictJson.plainExplanation.includes("alias"));
  assert.ok(Array.isArray(conflictJson.conflicts) && conflictJson.conflicts.length === 1);
  assert.equal(conflictJson.conflicts[0].id, "rec-alpha-apex-a");
  assert.equal(
    cfOps.some((o) => o.op === "delete"),
    false,
    "Must NEVER auto-delete conflicting records on 409!",
  );

  // Child CNAME at www succeeds without touching @
  const rChildCname = await dnsRoute.POST(
    new MockNextRequest("http://localhost/api/dns", {
      method: "POST",
      body: JSON.stringify({
        subdomainId: "sub-alpha",
        type: "CNAME",
        name: "www",
        content: "cname.vercel-dns.com",
      }),
    }),
  );
  assert.equal(rChildCname.status, 201);
  const childCnameJson = await rChildCname.json();
  assert.equal(childCnameJson.record.proxied, false);

  // Adding TXT at www where CNAME already exists -> 409 CNAME_CONFLICT
  const rConflictTxtOnCname = await dnsRoute.POST(
    new MockNextRequest("http://localhost/api/dns", {
      method: "POST",
      body: JSON.stringify({
        subdomainId: "sub-alpha",
        type: "TXT",
        name: "www",
        content: "hosting-site=demo",
      }),
    }),
  );
  assert.equal(rConflictTxtOnCname.status, 409);
  assert.equal((await rConflictTxtOnCname.json()).code, "CNAME_CONFLICT");

  // Editing an existing TXT onto www -> 409 CNAME_CONFLICT
  const spfId = (await rSpf.clone?.()) || null;
  void spfId;
  const spfDbRow = mem.db.dns_records.find((r) => r.name === "send.alpha" && r.type === "TXT");
  const rPatchConflict = await dnsIdRoute.PATCH(
    new MockNextRequest(`http://localhost/api/dns/${spfDbRow.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name: "www" }),
    }),
    { params: Promise.resolve({ id: spfDbRow.id }) },
  );
  assert.equal(rPatchConflict.status, 409);
  assert.equal((await rPatchConflict.json()).code, "CNAME_CONFLICT");

  // Explicit user deletion of conflicting A record -> clears subdomains.cloudflare_id -> CNAME at @ now succeeds!
  const rUserDelConflict = await dnsIdRoute.DELETE(
    new MockNextRequest("http://localhost/api/dns/rec-alpha-apex-a", { method: "DELETE" }),
    { params: Promise.resolve({ id: "rec-alpha-apex-a" }) },
  );
  assert.equal(rUserDelConflict.status, 200);
  assert.equal(mem.db.subdomains.find((s) => s.id === "sub-alpha").cloudflare_id, "");

  const rApexCnameNow = await dnsRoute.POST(
    new MockNextRequest("http://localhost/api/dns", {
      method: "POST",
      body: JSON.stringify({
        subdomainId: "sub-alpha",
        type: "CNAME",
        name: "@",
        content: "cname.vercel-dns.com",
      }),
    }),
  );
  assert.equal(rApexCnameNow.status, 201);

  // --- 3. Vercel _vercel.<root> verification (multi-value coexistence + ownership check) ---
  // Sibling hostname in vc-domain-verify rejected 403
  cfOps.length = 0;
  const vSibling = await verRoute.POST(
    new MockNextRequest("http://localhost/api/subdomains/sub-alpha/verifications", {
      method: "POST",
      body: JSON.stringify({
        provider: "vercel",
        value: "vc-domain-verify=beta.m2hio.in,tok12345678",
      }),
    }),
    { params: Promise.resolve({ id: "sub-alpha" }) },
  );
  assert.equal(vSibling.status, 403);
  assert.equal(cfOps.length, 0);

  // Root domain in vc-domain-verify rejected 403
  const vRoot = await verRoute.POST(
    new MockNextRequest("http://localhost/api/subdomains/sub-alpha/verifications", {
      method: "POST",
      body: JSON.stringify({
        provider: "vercel",
        value: "vc-domain-verify=m2hio.in,tok12345678",
      }),
    }),
    { params: Promise.resolve({ id: "sub-alpha" }) },
  );
  assert.equal(vRoot.status, 403);

  // Missing zone_id refused 422
  const vNoZone = await verRoute.POST(
    new MockNextRequest("http://localhost/api/subdomains/sub-nozone/verifications", {
      method: "POST",
      body: JSON.stringify({
        provider: "vercel",
        value: "vc-domain-verify=alpha.unconfigured.in,tok12345678",
      }),
    }),
    { params: Promise.resolve({ id: "sub-nozone" }) },
  );
  assert.equal(vNoZone.status, 422);

  // Valid exact subdomain Vercel token -> published at _vercel.m2hio.in alongside cf-other-vercel
  const vExact = await verRoute.POST(
    new MockNextRequest("http://localhost/api/subdomains/sub-alpha/verifications", {
      method: "POST",
      body: JSON.stringify({
        provider: "vercel",
        value: "vc-domain-verify=alpha.m2hio.in,alice_tok_1",
      }),
    }),
    { params: Promise.resolve({ id: "sub-alpha" }) },
  );
  assert.equal(vExact.status, 201);
  const vExactBody = await vExact.json();
  assert.equal(vExactBody.verification.fqdn, "_vercel.m2hio.in");

  // Valid child host Vercel token -> adds SECOND value at _vercel.m2hio.in without overwriting existing ones!
  const vChild = await verRoute.POST(
    new MockNextRequest("http://localhost/api/subdomains/sub-alpha/verifications", {
      method: "POST",
      body: JSON.stringify({
        provider: "vercel",
        value: "vc-domain-verify=app.alpha.m2hio.in,alice_tok_2",
      }),
    }),
    { params: Promise.resolve({ id: "sub-alpha" }) },
  );
  assert.equal(vChild.status, 201);
  const allVercelLive = cfLive.filter((r) => r.name === "_vercel.m2hio.in" && r.type === "TXT");
  assert.equal(allVercelLive.length, 3, "Existing third-party + 2 Alice _vercel values must all coexist");

  // --- 4. Netlify parent-level token -> admin approval queue, NEVER auto-published ---
  cfOps.length = 0;
  const nQueue = await verRoute.POST(
    new MockNextRequest("http://localhost/api/subdomains/sub-alpha/verifications", {
      method: "POST",
      body: JSON.stringify({
        provider: "netlify",
        value: "netlify_token_alpha_abc123",
      }),
    }),
    { params: Promise.resolve({ id: "sub-alpha" }) },
  );
  assert.equal(nQueue.status, 202);
  const nQueueJson = await nQueue.json();
  assert.equal(nQueueJson.verification.status, "PENDING_APPROVAL");
  assert.equal(nQueueJson.verification.cloudflareId, null);
  assert.equal(cfOps.length, 0, "Netlify token must NEVER call Cloudflare automatically");

  // User cannot approve via admin endpoint (403)
  const nUserApprove = await adminVerRoute.PATCH(
    new MockNextRequest("http://localhost/api/admin/verifications", {
      method: "PATCH",
      body: JSON.stringify({ id: nQueueJson.verification.id, action: "approve" }),
    }),
  );
  assert.equal(nUserApprove.status, 403);

  // Admin approves -> publishes TXT at verified-for-netlify.m2hio.in
  sessionUserId = "u-admin";
  sessionRole = "ADMIN";
  const nAdminApprove = await adminVerRoute.PATCH(
    new MockNextRequest("http://localhost/api/admin/verifications", {
      method: "PATCH",
      body: JSON.stringify({ id: nQueueJson.verification.id, action: "approve", reviewNote: "Verified owner" }),
    }),
  );
  assert.equal(nAdminApprove.status, 200);
  const nApprovedJson = await nAdminApprove.json();
  assert.equal(nApprovedJson.verification.status, "ACTIVE");
  assert.ok(nApprovedJson.verification.cloudflareId);
  assert.ok(
    cfLive.some((r) => r.name === "verified-for-netlify.m2hio.in" && r.content === "netlify_token_alpha_abc123"),
  );

  // --- 5. Users can delete ONLY their own verification records + cleanup on delete & suspend ---
  sessionUserId = "u-bob";
  sessionRole = "USER";
  const bobDeleteAliceVer = await verItemRoute.DELETE(
    new MockNextRequest(`http://localhost/api/subdomains/sub-alpha/verifications/${vExactBody.verification.id}`, {
      method: "DELETE",
    }),
    { params: Promise.resolve({ id: "sub-alpha", verId: vExactBody.verification.id }) },
  );
  assert.equal(bobDeleteAliceVer.status, 404, "Bob must NOT delete Alice's verification record");

  // Alice deletes her first Vercel verification -> removes ONLY hers, leaves cf-other-vercel + second Alice record intact
  sessionUserId = "u-alice";
  const aliceDeleteOwn = await verItemRoute.DELETE(
    new MockNextRequest(`http://localhost/api/subdomains/sub-alpha/verifications/${vExactBody.verification.id}`, {
      method: "DELETE",
    }),
    { params: Promise.resolve({ id: "sub-alpha", verId: vExactBody.verification.id }) },
  );
  assert.equal(aliceDeleteOwn.status, 200);
  assert.equal(cfLive.some((r) => r.id === "cf-other-vercel"), true);
  assert.equal(cfLive.filter((r) => r.name === "_vercel.m2hio.in").length, 2);

  // Suspend sub-alpha -> MUST remove Alice's remaining Vercel & Netlify verification records from Cloudflare!
  await urlReputation.takedownSubdomainRecords({
    subdomainId: "sub-alpha",
    zoneId: "zone-m2h",
    deleteDnsRecord: mockCloudflare.deleteDnsRecord,
    listDnsRecords: mockCloudflare.listDnsRecords,
  });
  const remainingVercel = cfLive.filter((r) => r.name === "_vercel.m2hio.in");
  assert.equal(
    remainingVercel.length,
    1,
    "Only cf-other-vercel remains at _vercel.m2hio.in after Alice's subdomain suspension",
  );
  assert.equal(remainingVercel[0].id, "cf-other-vercel");
  assert.equal(
    cfLive.some((r) => r.content === "netlify_token_alpha_abc123"),
    false,
    "Netlify root verification TXT must be removed on subdomain suspension",
  );

  // Subdomain deletion cleanup test on sub-staging
  const vStaging = await verRoute.POST(
    new MockNextRequest("http://localhost/api/subdomains/sub-bulk/verifications", {
      method: "POST",
      body: JSON.stringify({
        provider: "vercel",
        value: "vc-domain-verify=staging.m2hio.in,staging_tok_1",
      }),
    }),
    { params: Promise.resolve({ id: "sub-bulk" }) },
  );
  assert.equal(vStaging.status, 201);
  assert.equal(cfLive.some((r) => r.content === "vc-domain-verify=staging.m2hio.in,staging_tok_1"), true);

  const delStagingRes = await subIdRoute.DELETE(
    new MockNextRequest("http://localhost/api/subdomains/sub-bulk", { method: "DELETE" }),
    { params: Promise.resolve({ id: "sub-bulk" }) },
  );
  assert.equal(delStagingRes.status, 200);
  assert.equal(
    cfLive.some((r) => r.content === "vc-domain-verify=staging.m2hio.in,staging_tok_1"),
    false,
    "Subdomain delete must remove associated _vercel TXT record from Cloudflare",
  );

  // Admin suspend via PATCH /api/admin/subdomains/[id] cleans up verifications
  const vDemo = await verRoute.POST(
    new MockNextRequest("http://localhost/api/subdomains/sub-adm-susp/verifications", {
      method: "POST",
      body: JSON.stringify({
        provider: "vercel",
        value: "vc-domain-verify=demo.m2hio.in,demo_tok_1",
      }),
    }),
    { params: Promise.resolve({ id: "sub-adm-susp" }) },
  );
  assert.equal(vDemo.status, 201);

  sessionUserId = "u-admin";
  sessionRole = "ADMIN";
  const admSusp = await adminSubIdRoute.PATCH(
    new MockNextRequest("http://localhost/api/admin/subdomains/sub-adm-susp", {
      method: "PATCH",
      body: JSON.stringify({ status: "SUSPENDED" }),
    }),
    { params: Promise.resolve({ id: "sub-adm-susp" }) },
  );
  assert.equal(admSusp.status, 200);
  assert.equal(
    cfLive.some((r) => r.content === "vc-domain-verify=demo.m2hio.in,demo_tok_1"),
    false,
    "Admin subdomain suspension must also remove verification TXT record",
  );

  // --- 6. Scoped API key boundary enforcement on verification routes ---
  sessionUserId = null;
  sessionRole = "USER";
  const bobKey = "subdns_sdns_bob_scoped_ver";
  mem.db.api_keys.push({
    id: "key-bob-scope",
    user_id: "u-bob",
    key: "subdns_sdns__hashed_bob",
    key_hash: apiKeysLib.hashApiKey(bobKey),
    scopes: ["dns:write"],
    dns_policy: {
      allowedDomains: ["m2hio.in"],
      allowedHostnames: ["beta.m2hio.in"],
      allowedRecordTypes: ["TXT"],
      allowedOperations: ["CREATE", "READ", "DELETE"],
    },
  });
  const scopedCrossAttempt = await verRoute.POST(
    new MockNextRequest("http://localhost/api/subdomains/sub-beta/verifications", {
      method: "POST",
      headers: { Authorization: `Bearer ${bobKey}` },
      body: JSON.stringify({
        provider: "vercel",
        // Child host even though key is restricted only to exact beta.m2hio.in -> 403 by scope!
        value: "vc-domain-verify=child.beta.m2hio.in,scoped_tok_1",
      }),
    }),
    { params: Promise.resolve({ id: "sub-beta" }) },
  );
  assert.equal(scopedCrossAttempt.status, 403);

  // Exact allowed beta.m2hio.in succeeds with Bob's scoped key
  const scopedExactAttempt = await verRoute.POST(
    new MockNextRequest("http://localhost/api/subdomains/sub-beta/verifications", {
      method: "POST",
      headers: { Authorization: `Bearer ${bobKey}` },
      body: JSON.stringify({
        provider: "vercel",
        value: "vc-domain-verify=beta.m2hio.in,scoped_tok_2",
      }),
    }),
    { params: Promise.resolve({ id: "sub-beta" }) },
  );
  assert.equal(scopedExactAttempt.status, 201);

  // Keep bulk-delete referenced so tree checks stay healthy
  assert.equal(typeof subBulkDeleteRoute.POST, "function");

  // --- 7. Verify all 8 platform guides & Proxy OFF default in UI presets ---
  assert.deepEqual(
    platformGuides.PLATFORM_GUIDES.map((g) => g.id),
    ["vercel", "netlify", "github-pages", "render", "railway", "cloudflare-pages", "firebase", "resend"],
  );
  const typesTs = fs.readFileSync(path.join(ROOT, "src/components/dns/types.ts"), "utf-8");
  assert.equal(/proxied:\s*true/.test(typesTs), false, "All DNS_PRESETS must default proxied: false");

  // CLI help mentions @ and short names like resend._domainkey
  const cliTs = fs.readFileSync(path.join(ROOT, "cli/src/index.ts"), "utf-8");
  assert.ok(cliTs.includes("resend._domainkey"), "CLI must document @ and short names");

  console.log("ALL PLATFORM DNS ONBOARDING & VERIFICATION TESTS PASSED!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
