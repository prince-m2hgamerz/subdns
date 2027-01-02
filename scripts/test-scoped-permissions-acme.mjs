import assert from "node:assert/strict";
import crypto from "node:crypto";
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
    plan_configs: [...(seed.plan_configs || [])],
    subscriptions: [...(seed.subscriptions || [])],
    activity_logs: [],
    acme_accounts: [],
    acme_certificates: [],
  };

  function makeBuilder(table) {
    const state = {
      filters: [],
      notFilters: [],
      inFilters: [],
      orderBy: null,
      limitCount: null,
      action: "select",
      head: false,
      countMode: null,
      insertData: null,
      updateData: null,
    };

    function enrichRow(row) {
      const copy = { ...row };
      if (table === "dns_records" && row.subdomain_id) {
        const sub = db.subdomains.find((s) => s.id === row.subdomain_id);
        if (sub) copy.subdomains = { ...sub };
      }
      return copy;
    }

    function readCol(row, col) {
      if (!col.includes(".")) return row[col];
      const [rel, field] = col.split(".");
      const enriched = enrichRow(row);
      const target = enriched[rel];
      return target ? target[field] : undefined;
    }

    function matches(row) {
      for (const f of state.filters) {
        const val = readCol(row, f.col);
        if (f.op === "eq" && val !== f.val) return false;
        if (f.op === "neq" && val === f.val) return false;
        if (f.op === "is" && (val ?? null) !== f.val) return false;
        if (f.op === "ilike" && String(val || "").toLowerCase() !== String(f.val || "").toLowerCase()) return false;
        if (f.op === "gt" && !(String(val || "") > String(f.val))) return false;
        if (f.op === "lt" && !(String(val || "") < String(f.val))) return false;
        if (f.op === "lte" && !(String(val || "") <= String(f.val))) return false;
        if (f.op === "gte" && !(String(val || "") >= String(f.val))) return false;
      }
      for (const f of state.inFilters) {
        if (!f.vals.includes(readCol(row, f.col))) return false;
      }
      return true;
    }

    const builder = {
      select(_cols, opts) {
        if (opts?.count) state.countMode = opts.count;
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
      ilike(col, val) {
        state.filters.push({ op: "ilike", col, val });
        return builder;
      },
      gt(col, val) {
        state.filters.push({ op: "gt", col, val });
        return builder;
      },
      or() {
        return builder;
      },
      lt(col, val) {
        state.filters.push({ op: "lt", col, val });
        return builder;
      },
      lte(col, val) {
        state.filters.push({ op: "lte", col, val });
        return builder;
      },
      gte(col, val) {
        state.filters.push({ op: "gte", col, val });
        return builder;
      },
      in(col, vals) {
        state.inFilters.push({ col, vals });
        return builder;
      },
      order(col, opts) {
        state.orderBy = { col, ascending: opts?.ascending !== false };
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
        const inserted = [];
        for (const item of state.insertData) {
          const rec = {
            id: item.id || crypto.randomUUID(),
            created_at: item.created_at || new Date().toISOString(),
            ...item,
          };
          if (table === "acme_certificates") {
            const clash = rows.find(
              (r) =>
                String(r.common_name).toLowerCase() === String(rec.common_name).toLowerCase() &&
                r.environment === rec.environment &&
                ["PENDING_CHALLENGE", "VERIFYING", "RENEWING"].includes(r.status),
            );
            if (clash) {
              return { data: null, error: { code: "23505", message: "duplicate active order" } };
            }
          }
          rows.push(rec);
          inserted.push({ ...rec });
        }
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
        const remaining = [];
        const removed = [];
        for (const r of rows) {
          if (matches(r)) removed.push(r);
          else remaining.push(r);
        }
        db[table] = remaining;
        return { data: singleMode ? (removed[0] ?? null) : removed, error: null };
      }

      let matched = rows.filter(matches).map((r) => enrichRow(r));
      if (state.orderBy) {
        const { col, ascending } = state.orderBy;
        matched.sort((a, b) => {
          const av = String(a[col] ?? "");
          const bv = String(b[col] ?? "");
          return ascending ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }
      if (typeof state.limitCount === "number") {
        matched = matched.slice(0, state.limitCount);
      }

      if (state.head) {
        return { data: null, count: matched.length, error: null };
      }

      if (singleMode) {
        if (matched.length === 0) {
          return required
            ? { data: null, error: { message: "Not found" } }
            : { data: null, count: 0, error: null };
        }
        return { data: matched[0], count: 1, error: null };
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

function generateSelfSignedCertPem(commonName, validDays = 90) {
  // Valid test-only PEM structure + mock metadata parser in tests
  return [
    "-----BEGIN CERTIFICATE-----",
    Buffer.from(`mock-leaf:${commonName}:${validDays}`).toString("base64"),
    "-----END CERTIFICATE-----",
    "-----BEGIN CERTIFICATE-----",
    Buffer.from("mock-intermediate-ca").toString("base64"),
    "-----END CERTIFICATE-----",
  ].join("\n");
}

async function runTests() {
  const testResults = [];
  let sessionUserId = "user-1";

  const supabase = createInMemorySupabase({
    users: [
      { id: "user-1", email: "alice@example.com", plan: "SILVER", role: "USER", is_banned: false },
      { id: "user-bronze", email: "bob@example.com", plan: "BRONZE", role: "USER", is_banned: false },
      { id: "user-gold", email: "carol@example.com", plan: "GOLD", role: "USER", is_banned: false },
    ],
    root_domains: [
      { id: "rd-1", domain: "example.com", zone_id: "zone-a", is_active: true },
      { id: "rd-2", domain: "other.net", zone_id: "zone-b", is_active: true },
    ],
    subdomains: [
      {
        id: "sub-alpha",
        user_id: "user-1",
        name: "alpha",
        domain: "example.com",
        full_domain: "alpha.example.com",
        type: "A",
        target: "203.0.113.10",
        status: "ACTIVE",
      },
      {
        id: "sub-beta",
        user_id: "user-1",
        name: "beta",
        domain: "example.com",
        full_domain: "beta.example.com",
        type: "A",
        target: "203.0.113.20",
        status: "ACTIVE",
      },
      {
        id: "sub-zoneb",
        user_id: "user-1",
        name: "gamma",
        domain: "other.net",
        full_domain: "gamma.other.net",
        type: "A",
        target: "203.0.113.30",
        status: "ACTIVE",
      },
      {
        id: "sub-bronze",
        user_id: "user-bronze",
        name: "bronzeapp",
        domain: "example.com",
        full_domain: "bronzeapp.example.com",
        type: "A",
        target: "203.0.113.40",
        status: "ACTIVE",
      },
    ],
    dns_records: [
      {
        id: "dns-alpha-existing",
        subdomain_id: "sub-alpha",
        type: "TXT",
        name: "alpha.example.com",
        content: "keep-me-forever",
        ttl: 300,
        proxied: false,
        cloudflare_id: "cf-keep-1",
        status: "ACTIVE",
      },
      {
        id: "dns-beta-existing",
        subdomain_id: "sub-beta",
        type: "A",
        name: "beta.example.com",
        content: "203.0.113.20",
        ttl: 1,
        proxied: false,
        cloudflare_id: "cf-beta-1",
        status: "ACTIVE",
      },
      {
        id: "dns-zoneb-existing",
        subdomain_id: "sub-zoneb",
        type: "A",
        name: "gamma.other.net",
        content: "203.0.113.30",
        ttl: 1,
        proxied: false,
        cloudflare_id: "cf-zoneb-1",
        status: "ACTIVE",
      },
    ],
  });

  const cfCalls = [];
  const webhookEvents = [];

  const mockCloudflare = {
    async createDnsRecord(payload, zoneId) {
      cfCalls.push({ op: "create", payload, zoneId });
      return { result: { id: `cf-rec-${cfCalls.length}`, ...payload } };
    },
    async updateDnsRecord(id, payload, zoneId) {
      cfCalls.push({ op: "update", id, payload, zoneId });
      return { result: { id, ...payload } };
    },
    async deleteDnsRecord(id, zoneId) {
      cfCalls.push({ op: "delete", id, zoneId });
      return { result: { id } };
    },
    async listDnsRecords(params, zoneId) {
      cfCalls.push({ op: "list", params, zoneId });
      return { result: [] };
    },
    validateDnsRecord() {
      return { valid: true };
    },
    async detectDuplicateRecords() {
      return false;
    },
  };

  const loader = createTsLoader({
    "next/server": { NextResponse: MockNextResponse },
    "next-auth": {
      getServerSession: async () =>
        sessionUserId ? { user: { id: sessionUserId, role: "USER" } } : null,
    },
    "@/lib/auth": { authOptions: {} },
    "@/lib/supabase": { supabase },
    "@/lib/cloudflare": mockCloudflare,
    "@/lib/rate-limit": {
      applyRateLimit: async () => ({ allowed: true, remaining: 99, headers: {} }),
      getTrustedClientIp: () => "198.51.100.5",
    },
    "@/lib/activity": {
      logActivity: async (entry) => {
        supabase.db.activity_logs.push({ ...entry, created_at: new Date().toISOString() });
      },
    },
    "@/lib/webhooks": {
      deliverWebhooks: async (userId, event, data) => {
        webhookEvents.push({ userId, event, data });
      },
    },
    "@/lib/notifications": {
      notify: async () => {},
      sendEventNotification: async () => {},
    },
    "@/lib/abuse": {
      checkSubdomainSafety: async () => ({ safe: true }),
    },
    "@/lib/plans-server": {
      getLivePlans: async () => {
        const { PLANS } = loader.loadTs("@/lib/plans");
        return PLANS;
      },
    },
    "@/lib/subscription": {
      getEffectiveUserPlan: async (uid) => {
        const { PLANS } = loader.loadTs("@/lib/plans");
        const u = supabase.db.users.find((x) => x.id === uid);
        const plan = PLANS[(u?.plan || "BRONZE").toUpperCase()] || PLANS.BRONZE;
        return { plan, isExpired: false };
      },
      checkPlanFeature: async (uid, feature) => {
        const { PLANS, planSupportsFeature } = loader.loadTs("@/lib/plans");
        const u = supabase.db.users.find((x) => x.id === uid);
        const plan = PLANS[(u?.plan || "BRONZE").toUpperCase()] || PLANS.BRONZE;
        if (planSupportsFeature(plan, feature)) {
          return { ok: true, plan, status: 200 };
        }
        return {
          ok: false,
          plan,
          status: 403,
          code: "FEATURE_REQUIRES_UPGRADE",
          error: `${feature} requires Silver or Gold`,
          upgradeUrl: "/dashboard/upgrade",
        };
      },
    },
  });

  const apiKeyAuth = loader.loadTs("@/lib/api-key-auth");
  const apiKeysRoute = loader.loadTs("@/app/api/api-keys/route");
  const dnsRoute = loader.loadTs("@/app/api/dns/route");
  const dnsIdRoute = loader.loadTs("@/app/api/dns/[id]/route");
  const dnsBulkDeleteRoute = loader.loadTs("@/app/api/dns/bulk-delete/route");
  const ddnsRoute = loader.loadTs("@/app/api/ddns/update/route");
  const cryptoEnv = loader.loadTs("@/lib/crypto-envelope");
  const acmeSvc = loader.loadTs("@/lib/acme-service");
  const cronCertsRoute = loader.loadTs("@/app/api/cron/certificates/route");

  async function test(name, fn) {
    await fn();
    testResults.push(name);
    console.log(`  PASS  ${name}`);
  }

  console.log("\n=== Priority 1 & Feature A: Scoped DNS Permission Tests ===");

  // Create Application A scoped API key (alpha.example.com only, CRUD, A/TXT only)
  sessionUserId = "user-1";
  let rawAppAKey = "";
  let appAKeyId = "";
  await test("API key creation hashes secret with SHA-256 and masks GET output", async () => {
    const postReq = new Request("http://localhost/api/api-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "App A Token",
        applicationName: "app-a",
        scopes: ["dns:read", "dns:write", "certificates:read", "certificates:write"],
        dnsPolicy: {
          allowedZones: ["zone-a"],
          allowedDomains: ["example.com"],
          allowedPrefixes: ["alpha.example.com"],
          allowedRecordTypes: ["A", "TXT"],
          allowedOperations: ["CREATE", "READ", "UPDATE", "DELETE"],
        },
      }),
    });
    const postRes = await apiKeysRoute.POST(postReq);
    assert.equal(postRes.status, 201);
    const created = await postRes.json();
    rawAppAKey = created.key;
    appAKeyId = created.id;
    assert.ok(rawAppAKey.startsWith("subdns_"));

    const row = supabase.db.api_keys.find((k) => k.id === appAKeyId);
    assert.equal(row.key_hash, apiKeyAuth.hashApiKey(rawAppAKey));
    assert.notEqual(row.key, rawAppAKey, "raw secret must not remain stored plaintext");

    const getRes = await apiKeysRoute.GET(new Request("http://localhost/api/api-keys"));
    assert.equal(getRes.status, 200);
    const listData = await getRes.json();
    assert.ok(!JSON.stringify(listData).includes(rawAppAKey), "GET must never reveal raw key");
  });

  // Create Application B token (beta.example.com only, READ + CREATE only)
  let rawAppBKey = "";
  await test("Create Application B key (CREATE/READ only on beta.example.com)", async () => {
    const res = await apiKeysRoute.POST(
      new Request("http://localhost/api/api-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "App B Token",
          applicationName: "app-b",
          scopes: ["dns:read", "dns:write"],
          dnsPolicy: {
            allowedZones: ["zone-a"],
            allowedDomains: ["example.com"],
            allowedHostnames: ["beta.example.com"],
            allowedOperations: ["CREATE", "READ"],
          },
        }),
      }),
    );
    assert.equal(res.status, 201);
    const data = await res.json();
    rawAppBKey = data.key;
  });

  // Expired and revoked keys
  const rawExpiredKey = "subdns_expired_123456";
  const rawRevokedKey = "subdns_revoked_123456";
  supabase.db.api_keys.push(
    {
      id: "key-expired",
      user_id: "user-1",
      name: "Expired",
      key: "subdns_exp...",
      key_hash: apiKeyAuth.hashApiKey(rawExpiredKey),
      scopes: [],
      expires_at: "2020-01-01T00:00:00.000Z",
      revoked_at: null,
    },
    {
      id: "key-revoked",
      user_id: "user-1",
      name: "Revoked",
      key: "subdns_rev...",
      key_hash: apiKeyAuth.hashApiKey(rawRevokedKey),
      scopes: [],
      expires_at: null,
      revoked_at: new Date().toISOString(),
    },
  );

  // Legacy plaintext unrestricted key transition test
  const rawLegacyKey = "subdns_legacy_plain_token_999";
  supabase.db.api_keys.push({
    id: "key-legacy",
    user_id: "user-1",
    name: "Legacy",
    key: rawLegacyKey,
    key_hash: null,
    scopes: [],
    expires_at: null,
    revoked_at: null,
  });

  await test("Priority 1: POST /api/dns blocks cross-subdomain and root-zone writes before Cloudflare", async () => {
    cfCalls.length = 0;
    sessionUserId = "user-1";

    // Cross-subdomain write via session owning sub-alpha trying to write beta.example.com
    const crossRes = await dnsRoute.POST(
      new Request("http://localhost/api/dns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subdomainId: "sub-alpha",
          type: "A",
          name: "beta.example.com",
          content: "198.51.100.1",
        }),
      }),
    );
    assert.equal(crossRes.status, 403);

    // "@" resolves inside user's owned subdomain (alpha.example.com), NEVER root domain (example.com)
    const apexRes = await dnsRoute.POST(
      new Request("http://localhost/api/dns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subdomainId: "sub-alpha",
          type: "A",
          name: "@",
          content: "198.51.100.1",
        }),
      }),
    );
    assert.equal(apexRes.status, 201);
    const apexJson = await apexRes.json();
    assert.equal(apexJson.record.name, "alpha");
    // Remove that test record so later tests start clean
    cfCalls.length = 0;

    // Embedded "@" still rejected 400
    const embeddedAtRes = await dnsRoute.POST(
      new Request("http://localhost/api/dns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subdomainId: "sub-alpha",
          type: "A",
          name: "bad@alpha",
          content: "198.51.100.1",
        }),
      }),
    );
    assert.equal(embeddedAtRes.status, 400);

    // Root-zone write via root domain FQDN
    const rootRes = await dnsRoute.POST(
      new Request("http://localhost/api/dns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subdomainId: "sub-alpha",
          type: "A",
          name: "example.com",
          content: "198.51.100.1",
        }),
      }),
    );
    assert.equal(rootRes.status, 403);
    assert.equal(cfCalls.length, 0, "No Cloudflare calls permitted on blocked requests");
  });

  await test("Prefix lookalike bypasses (alpha-evil.example.com) and sibling records are denied", async () => {
    cfCalls.length = 0;
    sessionUserId = null;

    // App A trying to target sub-beta via Bearer token
    const crossAppRes = await dnsRoute.POST(
      new Request("http://localhost/api/dns", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${rawAppAKey}`,
        },
        body: JSON.stringify({
          subdomainId: "sub-beta",
          type: "A",
          name: "beta.example.com",
          content: "198.51.100.1",
        }),
      }),
    );
    assert.equal(crossAppRes.status, 403);

    // Prefix lookalike under alpha
    const lookalikeRes = await dnsRoute.POST(
      new Request("http://localhost/api/dns", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${rawAppAKey}`,
        },
        body: JSON.stringify({
          subdomainId: "sub-alpha",
          type: "A",
          name: "alpha-evil.example.com",
          content: "198.51.100.1",
        }),
      }),
    );
    assert.equal(lookalikeRes.status, 403);
    assert.equal(cfCalls.length, 0);
  });

  await test("Cross-zone, disallowed record types, and disallowed operations are rejected + logged", async () => {
    cfCalls.length = 0;

    // Cross-zone: App A allowed zone-a, tries zone-b subdomain sub-zoneb
    const zoneRes = await dnsRoute.POST(
      new Request("http://localhost/api/dns", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${rawAppAKey}`,
        },
        body: JSON.stringify({
          subdomainId: "sub-zoneb",
          type: "A",
          name: "gamma.other.net",
          content: "198.51.100.1",
        }),
      }),
    );
    assert.equal(zoneRes.status, 403);

    // Disallowed record type: App A allows A/TXT, tries CNAME on alpha
    const typeRes = await dnsRoute.POST(
      new Request("http://localhost/api/dns", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${rawAppAKey}`,
        },
        body: JSON.stringify({
          subdomainId: "sub-alpha",
          type: "CNAME",
          name: "www.alpha.example.com",
          content: "target.vercel-dns.com",
        }),
      }),
    );
    assert.equal(typeRes.status, 403);

    // Disallowed UPDATE & DELETE: App B allows CREATE/READ only
    const patchRes = await dnsIdRoute.PATCH(
      new Request("http://localhost/api/dns/dns-beta-existing", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${rawAppBKey}`,
        },
        body: JSON.stringify({ content: "198.51.100.2" }),
      }),
      { params: Promise.resolve({ id: "dns-beta-existing" }) },
    );
    assert.equal(patchRes.status, 403);

    const delRes = await dnsIdRoute.DELETE(
      new Request("http://localhost/api/dns/dns-beta-existing", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${rawAppBKey}` },
      }),
      { params: Promise.resolve({ id: "dns-beta-existing" }) },
    );
    assert.equal(delRes.status, 403);

    // DDNS UPDATE blocked for App B
    const ddnsRes = await ddnsRoute.POST(
      new Request("http://localhost/api/ddns/update", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${rawAppBKey}`,
        },
        body: JSON.stringify({ hostname: "beta.example.com", type: "A", myip: "198.51.100.2" }),
      }),
    );
    assert.equal(ddnsRes.status, 403);

    assert.equal(cfCalls.length, 0);
    const denials = supabase.db.activity_logs.filter(
      (l) => l.type === "API_KEY_PERMISSION_DENIED",
    );
    assert.ok(denials.length >= 4, "Permission failures must be recorded in activity_logs");
  });

  await test("Expired and revoked tokens are rejected", async () => {
    const expRes = await dnsRoute.POST(
      new Request("http://localhost/api/dns", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${rawExpiredKey}`,
        },
        body: JSON.stringify({ subdomainId: "sub-alpha", type: "A", content: "198.51.100.1" }),
      }),
    );
    assert.equal(expRes.status, 401);

    const revRes = await dnsRoute.POST(
      new Request("http://localhost/api/dns", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${rawRevokedKey}`,
        },
        body: JSON.stringify({ subdomainId: "sub-alpha", type: "A", content: "198.51.100.1" }),
      }),
    );
    assert.equal(revRes.status, 401);
  });

  await test("Authorized scoped API key & legacy unrestricted key succeed within boundary", async () => {
    cfCalls.length = 0;

    // App A creates A record for api.alpha.example.com
    const okRes = await dnsRoute.POST(
      new Request("http://localhost/api/dns", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${rawAppAKey}`,
        },
        body: JSON.stringify({
          subdomainId: "sub-alpha",
          type: "A",
          name: "api.alpha.example.com",
          content: "198.51.100.77",
        }),
      }),
    );
    assert.equal(okRes.status, 201);
    const createdCalls = () => cfCalls.filter((c) => c.op === "create");
    assert.equal(createdCalls().length, 1);
    assert.equal(createdCalls()[0].zoneId, "zone-a");
    assert.equal(createdCalls()[0].payload.name, "api.alpha");

    // Legacy plaintext unrestricted token still works for authorized target & resolves zone-b cleanly
    const legRes = await dnsRoute.POST(
      new Request("http://localhost/api/dns", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${rawLegacyKey}`,
        },
        body: JSON.stringify({
          subdomainId: "sub-zoneb",
          type: "TXT",
          name: "_hello",
          content: "world",
        }),
      }),
    );
    assert.equal(legRes.status, 201);
    assert.equal(createdCalls().length, 2);
    assert.equal(createdCalls()[1].zoneId, "zone-b");

    // Bulk delete sends correct per-zone IDs to Cloudflare
    cfCalls.length = 0;
    const bulkRes = await dnsBulkDeleteRoute.POST(
      new Request("http://localhost/api/dns/bulk-delete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${rawLegacyKey}`,
        },
        body: JSON.stringify({ ids: ["dns-zoneb-existing"] }),
      }),
    );
    assert.equal(bulkRes.status, 200);
    assert.equal(cfCalls[0].op, "delete");
    assert.equal(cfCalls[0].zoneId, "zone-b");
  });

  console.log("\n=== Feature B: ACME DNS-01 Certificate Automation Tests ===");

  const encKeyHex = crypto.randomBytes(32).toString("hex");
  const mockCsrGen = async (domains) => ({
    privateKeyPem: `-----BEGIN PRIVATE KEY-----\nMOCK-KEY-${domains[0]}\n-----END PRIVATE KEY-----`,
    csrPem: `-----BEGIN CERTIFICATE REQUEST-----\nMOCK-CSR-${domains[0]}\n-----END CERTIFICATE REQUEST-----`,
  });

  function makeMockAcmeDeps(overrides = {}) {
    let txtPropagated = overrides.txtPropagated ?? true;
    let challengeShouldFail = overrides.challengeShouldFail ?? false;
    let expireDays = overrides.expireDays ?? 90;
    let orderCounter = 0;

    return {
      setTxtPropagated(v) {
        txtPropagated = v;
      },
      deps: {
        supabase,
        encryptionKeyOverride: overrides.encryptionKeyOverride ?? encKeyHex,
        contactEmailOverride: "ssl-test@example.com",
        directoryUrlOverride: overrides.directoryUrlOverride ?? "staging",
        cloudflareTokenOverride: overrides.cloudflareTokenOverride ?? "",
        createDnsRecord: mockCloudflare.createDnsRecord,
        deleteDnsRecord: mockCloudflare.deleteDnsRecord,
        checkTxtPropagation: async () => txtPropagated,
        generateAccountKey: async () => "-----BEGIN PRIVATE KEY-----\nACCOUNT-KEY\n-----END PRIVATE KEY-----",
        generateCsr: mockCsrGen,
        readCertMetadata: () => {
          const now = Date.now();
          return {
            issuedAt: new Date(now).toISOString(),
            expiresAt: new Date(now + expireDays * 24 * 60 * 60 * 1000).toISOString(),
            serialNumber: "01AB",
            fingerprintSha256: "AA:BB:CC:DD",
          };
        },
        logActivity: async (entry) => {
          supabase.db.activity_logs.push({ ...entry, created_at: new Date().toISOString() });
        },
        deliverWebhooks: async (uid, ev, data) => {
          webhookEvents.push({ uid, ev, data });
        },
        checkPlanFeature: async (uid, feature) => {
          const { PLANS, planSupportsFeature } = loader.loadTs("@/lib/plans");
          const u = supabase.db.users.find((x) => x.id === uid);
          const plan = PLANS[(u?.plan || "BRONZE").toUpperCase()] || PLANS.BRONZE;
          if (planSupportsFeature(plan, feature)) {
            return { ok: true, plan, status: 200 };
          }
          return {
            ok: false,
            plan,
            status: 403,
            error: "ACME certificates require Silver or Gold plan.",
          };
        },
        createAcmeClient: () => ({
          getAccountUrl: () => "https://acme-staging-v02.api.letsencrypt.org/acme/acct/1",
          createAccount: async () => ({ status: "valid" }),
          createOrder: async ({ identifiers }) => {
            orderCounter += 1;
            return {
              url: `https://acme-staging.test/order/${orderCounter}`,
              status: "pending",
              identifiers,
              authorizations: identifiers.map(
                (id, idx) => `https://acme-staging.test/authz/${orderCounter}/${idx}`,
              ),
              finalize: `https://acme-staging.test/finalize/${orderCounter}`,
            };
          },
          getOrder: async (o) => o,
          getAuthorizations: async (o) =>
            o.identifiers.map((id, idx) => ({
              url: `https://acme-staging.test/authz/${orderCounter}/${idx}`,
              identifier: id,
              status: "pending",
              challenges: [
                {
                  type: "dns-01",
                  url: `https://acme-staging.test/chall/${orderCounter}/${idx}`,
                  token: `tok-${orderCounter}-${idx}`,
                  status: "pending",
                },
              ],
            })),
          getChallengeKeyAuthorization: async (ch) => `digest-${ch.token}`,
          completeChallenge: async (ch) => {
            if (challengeShouldFail) throw new Error("ACME challenge verification rejected by CA");
            return { ...ch, status: "valid" };
          },
          waitForValidStatus: async (item) => ({ ...item, status: "valid" }),
          finalizeOrder: async (o) => ({ ...o, status: "valid" }),
          getCertificate: async (o) =>
            generateSelfSignedCertPem(o.identifiers?.[0]?.value || "alpha.example.com", expireDays),
        }),
      },
    };
  }

  await test("Crypto envelope fails closed on missing/invalid key & rejects tampering", async () => {
    const prevKey = process.env.ACME_ENCRYPTION_KEY;
    delete process.env.ACME_ENCRYPTION_KEY;
    assert.equal(cryptoEnv.isAcmeEncryptionConfigured(), false);
    assert.throws(() => cryptoEnv.encryptAcmeEnvelopeParts("secret"), /not configured/);
    assert.throws(() => cryptoEnv.resolveAcmeEncryptionKey("too-short"), /32-byte/);

    const enc = cryptoEnv.encryptAcmeEnvelopeParts("PRIVATE-PEM-DATA", "aad-1", encKeyHex);
    assert.equal(cryptoEnv.decryptAcmeEnvelopeParts(enc, "aad-1", encKeyHex), "PRIVATE-PEM-DATA");
    // Tamper AAD or authTag
    assert.throws(() => cryptoEnv.decryptAcmeEnvelopeParts(enc, "wrong-aad", encKeyHex));
    assert.throws(() =>
      cryptoEnv.decryptAcmeEnvelopeParts(
        { ...enc, ciphertextB64: Buffer.from("tampered").toString("base64") },
        "aad-1",
        encKeyHex,
      ),
    );
    if (prevKey !== undefined) process.env.ACME_ENCRYPTION_KEY = prevKey;
  });

  await test("Production Let's Encrypt fails closed unless restricted CLOUDFLARE_API_TOKEN is set", async () => {
    const { deps } = makeMockAcmeDeps({
      directoryUrlOverride: "production",
      cloudflareTokenOverride: "",
    });
    const res = await acmeSvc.requestAcmeCertificate(
      { userId: "user-1", authType: "session", scopes: [], policy: {}, isUnrestricted: true },
      { subdomainId: "sub-alpha", commonName: "alpha.example.com" },
      undefined,
      deps,
    );
    assert.equal(res.ok, false);
    assert.equal(res.status, 503);
    assert.match(res.error, /CLOUDFLARE_API_TOKEN/);
  });

  await test("Bronze plan is denied ACME issuance; Silver/Gold allowed", async () => {
    const { deps } = makeMockAcmeDeps();
    const res = await acmeSvc.requestAcmeCertificate(
      { userId: "user-bronze", authType: "session", scopes: [], policy: {}, isUnrestricted: true },
      { subdomainId: "sub-bronze", commonName: "bronzeapp.example.com" },
      undefined,
      deps,
    );
    assert.equal(res.ok, false);
    assert.equal(res.status, 403);
  });

  await test("Normal DNS-01 issuance -> 202 pending -> propagation -> ISSUED + TXT cleanup (preserving existing records)", async () => {
    cfCalls.length = 0;
    const harness = makeMockAcmeDeps({ txtPropagated: false });
    const ctx = {
      userId: "user-1",
      authType: "session",
      scopes: [],
      policy: {},
      isUnrestricted: true,
    };

    const reqRes = await acmeSvc.requestAcmeCertificate(
      ctx,
      { subdomainId: "sub-alpha", commonName: "alpha.example.com" },
      undefined,
      harness.deps,
    );
    assert.equal(reqRes.ok, true);
    assert.equal(reqRes.status, 202);
    assert.equal(reqRes.certificate.status, "PENDING_CHALLENGE");
    assert.equal(reqRes.certificate.challenges[0].recordName, "_acme-challenge.alpha.example.com");

    const createCall = cfCalls.find((c) => c.op === "create");
    assert.ok(createCall);
    assert.equal(createCall.payload.type, "TXT");
    assert.equal(createCall.payload.name, "_acme-challenge.alpha");
    assert.equal(createCall.zoneId, "zone-a");

    // Not propagated yet -> stays PENDING_CHALLENGE
    const waitRes = await acmeSvc.advanceCertificateOrder(
      reqRes.certificate.id,
      ctx,
      undefined,
      harness.deps,
    );
    assert.equal(waitRes.ok, true);
    assert.equal(waitRes.propagated, false);
    assert.equal(waitRes.certificate.status, "PENDING_CHALLENGE");

    // Duplicate concurrent issuance for same CN returns 409
    const dupRes = await acmeSvc.requestAcmeCertificate(
      ctx,
      { subdomainId: "sub-alpha", commonName: "alpha.example.com" },
      undefined,
      harness.deps,
    );
    assert.equal(dupRes.ok, false);
    assert.equal(dupRes.status, 409);

    // Concurrent lock check
    const rawRow = supabase.db.acme_certificates.find((c) => c.id === reqRes.certificate.id);
    rawRow.locked_until = new Date(Date.now() + 60_000).toISOString();
    const lockRes = await acmeSvc.advanceCertificateOrder(
      reqRes.certificate.id,
      ctx,
      undefined,
      harness.deps,
    );
    assert.equal(lockRes.ok, false);
    assert.equal(lockRes.status, 409);
    rawRow.locked_until = null;

    // Now TXT propagates -> issuance succeeds and cleans up challenge TXT record only
    harness.setTxtPropagated(true);
    const finRes = await acmeSvc.advanceCertificateOrder(
      reqRes.certificate.id,
      ctx,
      undefined,
      harness.deps,
    );
    assert.equal(finRes.ok, true);
    assert.equal(finRes.propagated, true);
    assert.equal(finRes.certificate.status, "ISSUED");
    assert.equal(finRes.certificate.hasCertificate, true);
    assert.equal(finRes.certificate.hasPrivateKey, true);
    assert.equal(finRes.certificate.challenges[0].cleanedUp, true);

    // Unrelated existing TXT record in DB untouched & cf-keep-1 never deleted
    assert.ok(supabase.db.dns_records.some((r) => r.id === "dns-alpha-existing"));
    assert.ok(!cfCalls.some((c) => c.op === "delete" && c.id === "cf-keep-1"));

    // Sanitized response never contains private key PEM or ciphertext fields
    const serialized = JSON.stringify(finRes.certificate);
    assert.ok(!serialized.includes("BEGIN PRIVATE KEY"));
    assert.ok(!("encrypted_private_key" in finRes.certificate));

    // Unauthorized scoped API key WITHOUT certificates:key cannot download private key
    const scopedAuth = await apiKeyAuth.authenticateRawApiKey(rawAppAKey);
    assert.equal(scopedAuth.ok, true);
    const deniedKeyDl = await acmeSvc.getCertificateDownload(
      reqRes.certificate.id,
      scopedAuth.context,
      "private_key",
      undefined,
      harness.deps,
    );
    assert.equal(deniedKeyDl.ok, false);
    assert.equal(deniedKeyDl.status, 403);

    // Authorized owner CAN download private key and triggers audit log
    const okKeyDl = await acmeSvc.getCertificateDownload(
      reqRes.certificate.id,
      ctx,
      "private_key",
      undefined,
      harness.deps,
    );
    assert.equal(okKeyDl.ok, true);
    assert.match(okKeyDl.content, /MOCK-KEY-alpha\.example\.com/);
    assert.ok(
      supabase.db.activity_logs.some((l) => l.type === "ACME_PRIVATE_KEY_DOWNLOADED"),
    );
  });

  await test("Wildcard issuance & scoped wildcard restriction enforced", async () => {
    const { deps } = makeMockAcmeDeps({ txtPropagated: true });
    // App A key does not have allowWildcardCerts -> denied
    const scopedAuth = await apiKeyAuth.authenticateRawApiKey(rawAppAKey);
    const deniedWild = await acmeSvc.requestAcmeCertificate(
      scopedAuth.context,
      { subdomainId: "sub-alpha", commonName: "*.alpha.example.com" },
      undefined,
      deps,
    );
    assert.equal(deniedWild.ok, false);
    assert.equal(deniedWild.status, 403);

    // Session owner issues wildcard cert
    const sessionCtx = {
      userId: "user-1",
      authType: "session",
      scopes: [],
      policy: {},
      isUnrestricted: true,
    };
    const wildReq = await acmeSvc.requestAcmeCertificate(
      sessionCtx,
      { subdomainId: "sub-alpha", commonName: "*.alpha.example.com" },
      undefined,
      deps,
    );
    assert.equal(wildReq.ok, true);
    assert.equal(wildReq.status, 202);

    const wildFin = await acmeSvc.advanceCertificateOrder(
      wildReq.certificate.id,
      sessionCtx,
      undefined,
      deps,
    );
    assert.equal(wildFin.ok, true);
    assert.equal(wildFin.certificate.status, "ISSUED");
    assert.equal(wildFin.certificate.commonName, "*.alpha.example.com");
  });

  await test("Failed challenge response & propagation timeout both clean up challenge TXT records", async () => {
    const { deps: failCaDeps } = makeMockAcmeDeps({
      txtPropagated: true,
      challengeShouldFail: true,
    });
    const ctx = {
      userId: "user-1",
      authType: "session",
      scopes: [],
      policy: {},
      isUnrestricted: true,
    };
    cfCalls.length = 0;

    const failReq = await acmeSvc.requestAcmeCertificate(
      ctx,
      { subdomainId: "sub-beta", commonName: "beta.example.com" },
      undefined,
      failCaDeps,
    );
    assert.equal(failReq.ok, true);

    const failAdv = await acmeSvc.advanceCertificateOrder(
      failReq.certificate.id,
      ctx,
      undefined,
      failCaDeps,
    );
    assert.equal(failAdv.ok, false);
    assert.equal(failAdv.certificate.status, "FAILED");
    assert.ok(cfCalls.some((c) => c.op === "delete"), "Failed challenge must clean up its TXT record");

    // Propagation timeout after retry_count reaches max (12)
    const propTimeoutRow = supabase.db.acme_certificates.find((c) => c.id === failReq.certificate.id);
    propTimeoutRow.status = "PENDING_CHALLENGE";
    propTimeoutRow.retry_count = 11;
    propTimeoutRow.challenge_records[0].cleanedUp = false;
    cfCalls.length = 0;
    const { deps: noPropDeps } = makeMockAcmeDeps({ txtPropagated: false });
    const timeoutRes = await acmeSvc.advanceCertificateOrder(
      propTimeoutRow.id,
      ctx,
      undefined,
      noPropDeps,
    );
    assert.equal(timeoutRes.ok, false);
    assert.equal(timeoutRes.status, 504);
    assert.equal(timeoutRes.certificate.status, "FAILED");
    assert.ok(cfCalls.some((c) => c.op === "delete"), "Timed-out propagation must clean up TXT record");
  });

  await test("Certificate renewal & scheduled expiry/renewal sweep work end-to-end", async () => {
    const { deps } = makeMockAcmeDeps({ txtPropagated: true });
    // Force an existing issued cert to be expired and another to expire in 5 days
    const issuedCerts = supabase.db.acme_certificates.filter((c) => c.status === "ISSUED");
    assert.ok(issuedCerts.length >= 2);
    const id0 = issuedCerts[0].id;
    const id1 = issuedCerts[1].id;
    issuedCerts[0].expires_at = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(); // already expired
    issuedCerts[1].expires_at = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(); // expiring soon

    const sweep = await acmeSvc.runCertificateRenewalSweep(deps);
    assert.equal(sweep.expiredMarked, 1);
    assert.equal(sweep.renewalsStarted, 1);
    assert.equal(supabase.db.acme_certificates.find((c) => c.id === id0).status, "EXPIRED");
    assert.equal(supabase.db.acme_certificates.find((c) => c.id === id1).status, "RENEWING");

    // Second sweep advances the RENEWING certificate to ISSUED
    const sweep2 = await acmeSvc.runCertificateRenewalSweep(deps);
    assert.equal(sweep2.pendingAdvanced, 1);
    assert.equal(supabase.db.acme_certificates.find((c) => c.id === id1).status, "ISSUED");
  });

  await test("Cron endpoint /api/cron/certificates fails closed when CRON_SECRET missing or wrong", async () => {
    const prevSecret = process.env.CRON_SECRET;
    delete process.env.CRON_SECRET;
    const unsetRes = await cronCertsRoute.GET(
      new Request("http://localhost/api/cron/certificates"),
    );
    assert.equal(unsetRes.status, 503);

    process.env.CRON_SECRET = "super-secret-cron-value";
    const badRes = await cronCertsRoute.GET(
      new Request("http://localhost/api/cron/certificates", {
        headers: { Authorization: "Bearer wrong-secret" },
      }),
    );
    assert.equal(badRes.status, 401);

    if (prevSecret !== undefined) process.env.CRON_SECRET = prevSecret;
    else delete process.env.CRON_SECRET;
  });

  console.log(`\nAll ${testResults.length} scoped permission & ACME security checks passed!\n`);
}

runTests().catch((err) => {
  console.error("\nTEST FAILURE:", err);
  process.exit(1);
});
