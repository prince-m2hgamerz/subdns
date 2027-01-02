import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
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
    let fn;
    try {
      fn = new Function(
        "exports",
        "require",
        "module",
        "__filename",
        "__dirname",
        transpiled.outputText,
      );
    } catch (e) {
      throw new Error(`Transpiled syntax error in ${filePath}: ${e.message}`);
    }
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
    activities: [...(seed.activities || [])],
    abuse_flags: [...(seed.abuse_flags || [])],
    api_keys: [...(seed.api_keys || [])],
    subscriptions: [...(seed.subscriptions || [])],
    plan_configs: [...(seed.plan_configs || [])],
    acme_certificates: [...(seed.acme_certificates || [])],
    acme_accounts: [...(seed.acme_accounts || [])],
  };

  function makeBuilder(table) {
    const state = {
      filters: [],
      inFilters: [],
      action: "select",
      head: false,
      insertData: null,
      updateData: null,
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
      limit() {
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
      const rows = (db[table] || []).filter(matches);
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
        db[table] = db[table].filter((r) => !matches(r));
        return { data: rows.map(enrichRow), error: null };
      }
      if (state.head) {
        return { data: null, count: rows.length, error: null };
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
  console.log("Running Strict Zone Guard & Phase 2 Hiding Tests...");

  // 1) Direct cloudflare.ts check: never fall back to CLOUDFLARE_ZONE_ID
  process.env.CLOUDFLARE_ZONE_ID = "fallback-zone-must-never-be-used";
  process.env.CLOUDFLARE_API_TOKEN = "cf_test_token";

  let fetchCalls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    fetchCalls += 1;
    throw new Error(`Unexpected fetch to ${url}`);
  };

  try {
    const directLoader = createTsLoader({});
    const cfDirect = directLoader.loadTs("@/lib/cloudflare");

    for (const [label, fn] of [
      ["createDnsRecord", () => cfDirect.createDnsRecord({ type: "A", name: "app", content: "1.2.3.4" })],
      ["updateDnsRecord", () => cfDirect.updateDnsRecord("cf-1", { type: "A", name: "app", content: "1.2.3.4" }, "")],
      ["deleteDnsRecord", () => cfDirect.deleteDnsRecord("cf-1")],
      ["listDnsRecords", () => cfDirect.listDnsRecords({ type: "A", name: "app" })],
      ["getDnsRecord", () => cfDirect.getDnsRecord("cf-1", "   ")],
      ["detectDuplicateRecords", () => cfDirect.detectDuplicateRecords("A", "app", "1.2.3.4")],
    ]) {
      await assert.rejects(fn, /zone.?id/i, `${label} must reject when zoneId is omitted or blank`);
    }
    assert.equal(fetchCalls, 0, "cloudflare.ts must never invoke fetch when zoneId is missing even with CLOUDFLARE_ZONE_ID set");
  } finally {
    globalThis.fetch = origFetch;
  }

  // 2) Route-level & service-level tests: root_domains has zone_id: "" or null
  const mem = createInMemorySupabase({
    users: [
      { id: "user-1", name: "Owner", email: "owner@example.com", role: "USER", plan: "GOLD", kyc_verified: true, is_banned: false },
      { id: "admin-1", name: "Admin", email: "admin@example.com", role: "ADMIN", plan: "GOLD", kyc_verified: true, is_banned: false },
    ],
    root_domains: [
      { id: "rd-nozone", domain: "nozone.in", zone_id: "", is_active: true, is_default: false },
      { id: "rd-nullzone", domain: "nullzone.in", zone_id: null, is_active: true, is_default: false },
    ],
    subdomains: [
      {
        id: "sub-1",
        user_id: "user-1",
        name: "app",
        domain: "nozone.in",
        full_domain: "app.nozone.in",
        type: "A",
        target: "93.184.216.34",
        dns_mode: "STANDARD",
        status: "ACTIVE",
        cloudflare_id: "cf-sub-1",
      },
      {
        id: "sub-suspended",
        user_id: "user-1",
        name: "bad",
        domain: "nullzone.in",
        full_domain: "bad.nullzone.in",
        type: "A",
        target: "93.184.216.34",
        dns_mode: "STANDARD",
        status: "SUSPENDED",
        cloudflare_id: "cf-sub-susp",
      },
    ],
    dns_records: [
      {
        id: "rec-1",
        subdomain_id: "sub-1",
        type: "A",
        name: "app",
        content: "93.184.216.34",
        ttl: 1,
        proxied: false,
        status: "ACTIVE",
        cloudflare_id: "cf-rec-1",
        managed_by_subdns: true,
        last_seen_at: new Date(Date.now() - 20 * 86400_000).toISOString(),
        lease_expires_at: new Date(Date.now() - 5 * 86400_000).toISOString(),
        auto_delete_stale: true,
        pre_delete_notified_at: new Date(Date.now() - 80 * 3600_000).toISOString(),
      },
    ],
    abuse_flags: [
      {
        id: "flag-1",
        subdomain_name: "app",
        target_domain: "nozone.in",
        target: "93.184.216.34",
        review_status: "pending",
      },
    ],
    acme_certificates: [
      {
        id: "cert-1",
        user_id: "user-1",
        subdomain_id: "sub-1",
        domain: "nozone.in",
        zone_id: null,
        common_name: "app.nozone.in",
        san_domains: ["app.nozone.in"],
        environment: "staging",
        status: "FAILED",
        challenge_records: [{ txtRecordId: "cf-txt-1", cleanedUp: false, zoneId: "" }],
        retry_count: 0,
      },
    ],
  });

  let cfCalls = 0;
  const countCfCall = () => {
    cfCalls += 1;
    throw new Error("Cloudflare must NOT be called when root domain lacks zone_id!");
  };

  let sessionRole = "USER";
  let sessionUserId = "user-1";

  const mockCloudflare = {
    createDnsRecord: async () => countCfCall(),
    updateDnsRecord: async () => countCfCall(),
    deleteDnsRecord: async () => countCfCall(),
    listDnsRecords: async () => countCfCall(),
    getDnsRecord: async () => countCfCall(),
    detectDuplicateRecords: async () => countCfCall(),
    findZoneIdByDomain: async () => countCfCall(),
    validateDnsRecord: async () => ({ valid: true }),
    checkDnsPropagation: async () => ({ resolved: true, ips: ["93.184.216.34"], cloudflare: false }),
  };

  const plansMod = createTsLoader({
    "@/lib/supabase": { supabase: mem.supabase },
  }).loadTs("@/lib/plans");

  const loader = createTsLoader({
    "next/server": { NextRequest: MockNextRequest, NextResponse: MockNextResponse },
    "@/lib/supabase": { supabase: mem.supabase },
    "./supabase": { supabase: mem.supabase },
    "@/lib/cloudflare": mockCloudflare,
    "./cloudflare": mockCloudflare,
    "@/lib/get-user-id": {
      resolveAuthContext: async () => ({
        ok: true,
        context: { userId: sessionUserId, authType: "session", tokenRecord: null },
      }),
      authorizeTokenScope: async () => ({ allowed: true }),
    },
    "@/lib/admin-auth-guard": {
      requireAdmin: async () =>
        sessionRole === "ADMIN"
          ? { allowed: true, userId: sessionUserId, role: "ADMIN" }
          : { allowed: false, response: MockNextResponse.json({ error: "Forbidden" }, { status: 403 }) },
    },
    "@/lib/activity": { logActivity: async () => {} },
    "./activity": { logActivity: async () => {} },
    "@/lib/notifications": { notify: async () => {} },
    "@/lib/webhooks": { deliverWebhooks: async () => {} },
    "@/lib/abuse-detection": {
      checkSubdomainSafety: async () => ({ score: 0, flagged: false, verdict: "allow", reasons: [] }),
      inspectDnsTargetSafety: async () => ({ score: 0, flagged: false, verdict: "allow", reasons: [] }),
    },
    "@/lib/rate-limit": {
      applyRateLimit: async () => ({ allowed: true }),
      enforceRateLimit: async () => null,
      getTrustedClientIp: () => "127.0.0.1",
    },
    "@/lib/api-key-auth": {
      authenticateRawApiKey: async () => ({
        ok: true,
        context: { userId: "user-1", authType: "api_key", tokenRecord: null },
      }),
      authorizeTokenScope: async () => ({ allowed: true }),
    },
    "@/lib/settings-store": {
      getSettings: async () => ({ registrationOpen: "true", maxSubdomainLength: "63" }),
      updateSetting: async () => {},
    },
    "@/lib/plans-server": {
      getLivePlan: async () => plansMod.PLANS.GOLD,
      getLivePlans: async () => Object.values(plansMod.PLANS),
    },
    "@/lib/subscription": {
      getEffectiveUserPlan: async () => ({ plan: plansMod.PLANS.GOLD, planId: "GOLD", activeSubscription: null, isPaidActive: true }),
      checkPlanFeature: async () => ({ ok: true, plan: plansMod.PLANS.GOLD, status: 200 }),
    },
    "@/lib/email": {
      sendNotificationEmail: async () => true,
    },
    "@/lib/subdomain-delete": {
      deleteSubdomainRows: async () => {
        throw new Error("DB subdomain delete must not run when zone_id is missing");
      },
    },
  });

  const dnsRoute = loader.loadTs("@/app/api/dns/route");
  const dnsIdRoute = loader.loadTs("@/app/api/dns/[id]/route");
  const dnsBulkRoute = loader.loadTs("@/app/api/dns/bulk-delete/route");
  const dnsStaleRoute = loader.loadTs("@/app/api/dns/stale/route");
  const subRoute = loader.loadTs("@/app/api/subdomains/route");
  const subIdRoute = loader.loadTs("@/app/api/subdomains/[id]/route");
  const subBulkRoute = loader.loadTs("@/app/api/subdomains/bulk-delete/route");
  const ddnsRoute = loader.loadTs("@/app/api/ddns/update/route");
  const adminDnsRoute = loader.loadTs("@/app/api/admin/dns/route");
  const adminSubIdRoute = loader.loadTs("@/app/api/admin/subdomains/[id]/route");
  const adminAbuseRoute = loader.loadTs("@/app/api/admin/abuse/route");
  const acmeService = loader.loadTs("@/lib/acme-service");
  const urlReputation = loader.loadTs("@/lib/url-reputation");
  const staleRecords = loader.loadTs("@/lib/stale-records");
  const userAccount = loader.loadTs("@/lib/user-account");

  // User DNS write routes
  const rPostDns = await dnsRoute.POST(
    new MockNextRequest("http://localhost/api/dns", {
      method: "POST",
      body: JSON.stringify({ subdomainId: "sub-1", type: "A", name: "www", content: "93.184.216.34" }),
    }),
  );
  assert.equal(rPostDns.status, 422, "POST /api/dns must refuse 422 without zone_id");

  const rPatchDns = await dnsIdRoute.PATCH(
    new MockNextRequest("http://localhost/api/dns/rec-1", {
      method: "PATCH",
      body: JSON.stringify({ content: "93.184.216.35" }),
    }),
    { params: Promise.resolve({ id: "rec-1" }) },
  );
  assert.equal(rPatchDns.status, 422, "PATCH /api/dns/[id] must refuse 422 without zone_id");

  const rDelDns = await dnsIdRoute.DELETE(
    new MockNextRequest("http://localhost/api/dns/rec-1", { method: "DELETE" }),
    { params: Promise.resolve({ id: "rec-1" }) },
  );
  assert.equal(rDelDns.status, 422, "DELETE /api/dns/[id] must refuse 422 without zone_id");

  const rBulkDns = await dnsBulkRoute.POST(
    new MockNextRequest("http://localhost/api/dns/bulk-delete", {
      method: "POST",
      body: JSON.stringify({ ids: ["rec-1"] }),
    }),
  );
  assert.equal(rBulkDns.status, 422, "POST /api/dns/bulk-delete must refuse 422 without zone_id");

  const rStaleDel = await dnsStaleRoute.POST(
    new MockNextRequest("http://localhost/api/dns/stale", {
      method: "POST",
      body: JSON.stringify({ action: "delete", recordIds: ["rec-1"] }),
    }),
  );
  assert.equal(rStaleDel.status, 422, "POST /api/dns/stale (delete) must refuse 422 without zone_id");

  // User subdomain write routes
  const rPostSub = await subRoute.POST(
    new MockNextRequest("http://localhost/api/subdomains", {
      method: "POST",
      body: JSON.stringify({ name: "newapp", domain: "nozone.in", type: "A", target: "93.184.216.34" }),
    }),
  );
  assert.equal(rPostSub.status, 422, "POST /api/subdomains must refuse 422 without zone_id");

  const rPatchSub = await subIdRoute.PATCH(
    new MockNextRequest("http://localhost/api/subdomains/sub-1", {
      method: "PATCH",
      body: JSON.stringify({ target: "93.184.216.35" }),
    }),
    { params: Promise.resolve({ id: "sub-1" }) },
  );
  assert.equal(rPatchSub.status, 422, "PATCH /api/subdomains/[id] must refuse 422 without zone_id");

  const rDelSub = await subIdRoute.DELETE(
    new MockNextRequest("http://localhost/api/subdomains/sub-1", { method: "DELETE" }),
    { params: Promise.resolve({ id: "sub-1" }) },
  );
  assert.equal(rDelSub.status, 422, "DELETE /api/subdomains/[id] must refuse 422 without zone_id");

  const rBulkSub = await subBulkRoute.POST(
    new MockNextRequest("http://localhost/api/subdomains/bulk-delete", {
      method: "POST",
      body: JSON.stringify({ ids: ["sub-1"] }),
    }),
  );
  assert.equal(rBulkSub.status, 422, "POST /api/subdomains/bulk-delete must refuse 422 without zone_id");

  // DDNS GET & POST
  const rDdnsGet = await ddnsRoute.GET(
    new MockNextRequest("http://localhost/api/ddns/update?hostname=app.nozone.in&myip=93.184.216.34", {
      headers: { authorization: "Bearer subdns_sdns_test_token" },
    }),
  );
  assert.equal(rDdnsGet.status, 422, "GET /api/ddns/update must refuse 422 without zone_id");

  const rDdnsPost = await ddnsRoute.POST(
    new MockNextRequest("http://localhost/api/ddns/update", {
      method: "POST",
      headers: { authorization: "Bearer subdns_sdns_test_token" },
      body: JSON.stringify({ hostname: "app.nozone.in", myip: "93.184.216.34" }),
    }),
  );
  assert.equal(rDdnsPost.status, 422, "POST /api/ddns/update must refuse 422 without zone_id");

  // Admin routes
  sessionRole = "ADMIN";
  sessionUserId = "admin-1";

  const rAdminPostDns = await adminDnsRoute.POST(
    new MockNextRequest("http://localhost/api/admin/dns", {
      method: "POST",
      body: JSON.stringify({ subdomainId: "sub-1", type: "A", name: "www", content: "93.184.216.34" }),
    }),
  );
  assert.equal(rAdminPostDns.status, 422, "POST /api/admin/dns must refuse 422 without zone_id");

  const rAdminPatchDns = await adminDnsRoute.PATCH(
    new MockNextRequest("http://localhost/api/admin/dns", {
      method: "PATCH",
      body: JSON.stringify({ id: "rec-1", content: "93.184.216.35" }),
    }),
  );
  assert.equal(rAdminPatchDns.status, 422, "PATCH /api/admin/dns must refuse 422 without zone_id");

  const rAdminDelDns = await adminDnsRoute.DELETE(
    new MockNextRequest("http://localhost/api/admin/dns?id=rec-1", { method: "DELETE" }),
  );
  assert.equal(rAdminDelDns.status, 422, "DELETE /api/admin/dns must refuse 422 without zone_id");

  const rAdminDelSub = await adminSubIdRoute.DELETE(
    new MockNextRequest("http://localhost/api/admin/subdomains/sub-1", { method: "DELETE" }),
    { params: Promise.resolve({ id: "sub-1" }) },
  );
  assert.equal(rAdminDelSub.status, 422, "DELETE /api/admin/subdomains/[id] must refuse 422 without zone_id");

  const rAdminAbuse = await adminAbuseRoute.PATCH(
    new MockNextRequest("http://localhost/api/admin/abuse", {
      method: "PATCH",
      body: JSON.stringify({ id: "flag-1", reviewStatus: "rejected", takedown: true }),
    }),
  );
  assert.equal(rAdminAbuse.status, 422, "PATCH /api/admin/abuse takedown must refuse 422 without zone_id");

  // Service functions
  sessionRole = "USER";
  sessionUserId = "user-1";
  process.env.ACME_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

  const rAcmeReq = await acmeService.requestAcmeCertificate(
    { userId: "user-1", authType: "session", tokenRecord: null },
    { subdomainId: "sub-1", commonName: "app.nozone.in" },
  );
  assert.equal(rAcmeReq.ok, false);
  assert.equal(rAcmeReq.status, 422, "requestAcmeCertificate must refuse 422 without zone_id");

  const rAcmeRetry = await acmeService.renewOrRetryCertificate("cert-1", null, "retry");
  assert.equal(rAcmeRetry.ok, false);
  assert.equal(rAcmeRetry.status, 422, "renewOrRetryCertificate must refuse 422 without zone_id");

  const rAcmeCleanup = await acmeService.cleanupChallengeRecords(mem.db.acme_certificates[0]);
  assert.equal(rAcmeCleanup[0].cleanedUp, false, "cleanupChallengeRecords must not delete without zone_id");

  const rRestore = await urlReputation.restoreSubdomainFromSuspension("sub-suspended");
  assert.equal(rRestore.ok, false, "restoreSubdomainFromSuspension must refuse without zone_id");

  const rTakedown = await urlReputation.takedownSubdomainRecords({ subdomainId: "sub-1" });
  assert.equal(rTakedown.ok, false, "takedownSubdomainRecords must refuse without zone_id");

  const rStaleSweep = await staleRecords.runStaleRecordsSweep({
    now: () => new Date(),
  });
  assert.equal(rStaleSweep.reaped, 0, "runStaleRecordsSweep must not delete when zone_id is missing");

  const rDelAccount = await userAccount.deleteUserAccount("user-1");
  assert.equal(rDelAccount.success, false, "deleteUserAccount must refuse when owned subdomain lacks zone_id");

  assert.equal(cfCalls, 0, "Zero Cloudflare API calls should occur across all missing-zone_id write paths");

  // 3) Phase 2 record type hiding verification
  const dnsValidation = loader.loadTs("@/lib/dns-validation");
  assert.deepEqual(
    [...dnsValidation.PUBLIC_RECORD_TYPES],
    ["A", "AAAA", "CNAME", "TXT", "MX", "NS", "SRV", "CAA"],
    "PUBLIC_RECORD_TYPES must expose only Phase 1 types until Phase 2 types pass real Cloudflare tests",
  );
  for (const hiddenType of dnsValidation.PHASE_2_RECORD_TYPES) {
    assert.equal(
      dnsValidation.PUBLIC_RECORD_TYPES.includes(hiddenType),
      false,
      `Phase 2 type ${hiddenType} must stay hidden`,
    );
  }

  const recordTypesFile = fs.readFileSync(path.join(ROOT, "src/components/dns/dns-record-types.ts"), "utf-8");
  assert.ok(recordTypesFile.includes("PUBLIC_RECORD_TYPES"), "dns-record-types.ts must export PUBLIC_RECORD_TYPES");

  const modalFile = fs.readFileSync(path.join(ROOT, "src/components/dns/dns-record-form-modal.tsx"), "utf-8");
  assert.ok(modalFile.includes("PUBLIC_RECORD_TYPES.map") || modalFile.includes("PUBLIC_RECORD_TYPES,"), "dns-record-form-modal.tsx must use PUBLIC_RECORD_TYPES in selector");
  assert.equal(modalFile.includes("ALL_RECORD_TYPES"), false, "dns-record-form-modal.tsx must not use ALL_RECORD_TYPES");

  const adminDnsPage = fs.readFileSync(path.join(ROOT, "src/app/admin/dns/page.tsx"), "utf-8");
  assert.equal(adminDnsPage.includes("ALL_RECORD_TYPES"), false, "admin/dns/page.tsx must not use ALL_RECORD_TYPES");

  const apiKeysPage = fs.readFileSync(path.join(ROOT, "src/app/dashboard/api-keys/page.tsx"), "utf-8");
  assert.equal(apiKeysPage.includes("ALL_RECORD_TYPES"), false, "dashboard/api-keys/page.tsx must not use ALL_RECORD_TYPES");

  const sdkTypes = fs.readFileSync(path.join(ROOT, "packages/sdk/src/types.ts"), "utf-8");
  assert.equal(/\b(CERT|DNSKEY|OPENPGPKEY|SMIMEA|TLSA)\b/.test(sdkTypes), false, "packages/sdk/src/types.ts must hide Phase 2 types");

  const cliIndex = fs.readFileSync(path.join(ROOT, "cli/src/index.ts"), "utf-8");
  assert.equal(cliIndex.includes("OPENPGPKEY"), false, "cli/src/index.ts must hide Phase 2 types from dns add description");

  console.log("ALL STRICT ZONE GUARD & PHASE 2 HIDING TESTS PASSED!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
