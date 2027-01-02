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
    fn(mod.exports, localRequire, mod, filePath, path.dirname(path.dirname(filePath)));
    return mod.exports;
  }

  return { loadTs };
}

function createInMemorySupabase(seed, opts = {}) {
  const db = {
    users: [...(seed.users || [])],
    root_domains: [...(seed.root_domains || [])],
    subdomains: [...(seed.subdomains || [])],
    dns_records: [...(seed.dns_records || [])],
    api_keys: [...(seed.api_keys || [])],
    abuse_flags: [...(seed.abuse_flags || [])],
    reports: [...(seed.reports || [])],
    acme_accounts: [...(seed.acme_accounts || [])],
    acme_certificates: [...(seed.acme_certificates || [])],
    activities: [],
  };
  const queryLog = [];

  function makeBuilder(table) {
    const state = {
      filters: [],
      inFilters: [],
      limitCount: null,
      rangeSlice: null,
      orderCol: null,
      orderAsc: true,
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
      if (table === "reports" && row.user_id) {
        const u = db.users.find((usr) => usr.id === row.user_id);
        copy.user = u ? { name: u.name || null, email: u.email } : null;
      } else if (table === "reports") {
        copy.user = null;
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
      select(_c, selOpts) {
        if (selOpts?.head) state.head = true;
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
      order(col, o) {
        state.orderCol = col;
        state.orderAsc = o?.ascending !== false;
        return builder;
      },
      limit(n) {
        state.limitCount = n;
        return builder;
      },
      range(from, to) {
        state.rangeSlice = [from, to];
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
      if (state.orderCol) {
        matched.sort((a, b) => {
          const av = String(a[state.orderCol] ?? "");
          const bv = String(b[state.orderCol] ?? "");
          return state.orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }
      queryLog.push({ table, rangeSlice: state.rangeSlice, totalBeforeSlice: matched.length });

      if (state.rangeSlice) {
        const [from, to] = state.rangeSlice;
        const maxPerPage = opts.maxPageSize ?? 1000;
        const cappedTo = Math.min(to, from + maxPerPage - 1);
        matched = matched.slice(from, cappedTo + 1);
      } else if (typeof state.limitCount === "number") {
        matched = matched.slice(0, state.limitCount);
      } else if (!singleMode && !state.head && opts.enforceRangeOnScan && (table === "dns_records" || table === "subdomains")) {
        // Simulates PostgREST hard cap when range() pagination is omitted
        matched = matched.slice(0, opts.maxUnpaginatedRows ?? 5);
      }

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
    queryLog,
    from(table) {
      return makeBuilder(table);
    },
  };
}

async function main() {
  let sessionUserId = "owner-1";
  const settingsMap = { blockedTargetDomains: "", blockedTargetIps: "" };
  const cfRecords = [
    { id: "cf-susp-root", type: "A", name: "susp.example.com", content: "198.51.100.10", ttl: 1, proxied: false },
    { id: "cf-alpha-root", type: "A", name: "alpha.example.com", content: "198.51.100.11", ttl: 1, proxied: false },
    { id: "cf-multi-primary", type: "CNAME", name: "multi.example.com", content: "live-evil.bad.example", ttl: 1, proxied: false },
    { id: "cf-multi-child-ok", type: "TXT", name: "txt.multi.example.com", content: "hello", ttl: 60, proxied: false },
    { id: "cf-multi-child-fail", type: "A", name: "api.multi.example.com", content: "198.51.100.50", ttl: 1, proxied: false },
    { id: "cf-multi-live-untracked", type: "TXT", name: "_acme-challenge.multi.example.com", content: "stale-tok", ttl: 60, proxied: false },
    { id: "cf-multi-live-only-fail", type: "TXT", name: "liveonly.multi.example.com", content: "orphan", ttl: 60, proxied: false },
  ];
  const cfCalls = [];
  const failDeleteIds = new Set(["cf-multi-child-fail", "cf-multi-live-only-fail"]);
  const sentEmails = [];
  const adminAlerts = [];

  const supabase = createInMemorySupabase({
    users: [
      { id: "owner-1", name: "Owner One", email: "owner@example.com", plan: "GOLD", role: "USER", is_banned: false },
      { id: "admin-1", name: "Admin One", email: "secops@example.com", plan: "GOLD", role: "ADMIN", is_banned: false },
    ],
    root_domains: [{ id: "rd-1", domain: "example.com", zone_id: "zone-1", is_active: true }],
    subdomains: [
      {
        id: "sub-susp",
        user_id: "owner-1",
        name: "susp",
        domain: "example.com",
        full_domain: "susp.example.com",
        type: "A",
        target: "198.51.100.10",
        status: "SUSPENDED",
        dns_mode: "STANDARD",
        proxied: false,
        cloudflare_id: "",
      },
      {
        id: "sub-alpha",
        user_id: "owner-1",
        name: "alpha",
        domain: "example.com",
        full_domain: "alpha.example.com",
        type: "A",
        target: "198.51.100.11",
        status: "ACTIVE",
        dns_mode: "STANDARD",
        proxied: false,
        cloudflare_id: "cf-alpha-root",
      },
      {
        id: "sub-multi",
        user_id: "owner-1",
        name: "multi",
        domain: "example.com",
        full_domain: "multi.example.com",
        type: "CNAME",
        target: "live-evil.bad.example",
        status: "ACTIVE",
        dns_mode: "STANDARD",
        proxied: false,
        cloudflare_id: "cf-multi-primary",
      },
    ],
    dns_records: [
      {
        id: "rec-susp-1",
        subdomain_id: "sub-susp",
        type: "A",
        name: "www.susp",
        content: "198.51.100.10",
        ttl: 1,
        proxied: false,
        status: "SUSPENDED",
        cloudflare_id: "",
        managed_by_subdns: true,
      },
      {
        id: "rec-multi-primary",
        subdomain_id: "sub-multi",
        type: "CNAME",
        name: "multi",
        content: "live-evil.bad.example",
        ttl: 1,
        proxied: false,
        status: "ACTIVE",
        cloudflare_id: "cf-multi-primary",
        managed_by_subdns: true,
      },
      {
        id: "rec-multi-child-ok",
        subdomain_id: "sub-multi",
        type: "TXT",
        name: "txt.multi",
        content: "hello",
        ttl: 60,
        proxied: false,
        status: "ACTIVE",
        cloudflare_id: "cf-multi-child-ok",
        managed_by_subdns: true,
      },
      {
        id: "rec-multi-child-fail",
        subdomain_id: "sub-multi",
        type: "A",
        name: "api.multi",
        content: "198.51.100.50",
        ttl: 1,
        proxied: false,
        status: "ACTIVE",
        cloudflare_id: "cf-multi-child-fail",
        managed_by_subdns: true,
      },
    ],
  });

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
        result: cfRecords.filter((r) => {
          if (params?.type && r.type !== params.type) return false;
          if (params?.name && r.name !== params.name) return false;
          return true;
        }),
      }),
      createDnsRecord: async (payload, zoneId) => {
        cfCalls.push({ op: "create", payload, zoneId });
        const rec = {
          id: `cf-created-${cfCalls.length}`,
          ...payload,
          name: payload.name.includes("example.com") ? payload.name : `${payload.name}.example.com`,
        };
        cfRecords.push(rec);
        return { result: rec };
      },
      updateDnsRecord: async (id, payload, zoneId) => {
        cfCalls.push({ op: "update", id, payload, zoneId });
        return { result: { id, ...payload } };
      },
      deleteDnsRecord: async (id, zoneId) => {
        cfCalls.push({ op: "delete", id, zoneId });
        if (failDeleteIds.has(id)) {
          throw new Error(`Cloudflare upstream 503 deleting ${id}`);
        }
        const idx = cfRecords.findIndex((r) => r.id === id);
        if (idx >= 0) cfRecords.splice(idx, 1);
        return { result: { id } };
      },
      validateDnsRecord: () => ({ valid: true }),
      detectDuplicateRecords: async () => false,
    },
    "@/lib/rate-limit": {
      applyRateLimit: async () => ({ allowed: true, remaining: 99, headers: {} }),
      getTrustedClientIp: () => "198.51.100.77",
    },
    "@/lib/activity": {
      logActivity: async (entry) => {
        supabase.db.activities.push({ ...entry, created_at: new Date().toISOString() });
      },
    },
    "@/lib/notifications": { notify: async () => {} },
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
    "@/lib/abuse-llm": { classifyAbuse: async () => null },
  });

  const subRoute = loader.loadTs("@/app/api/subdomains/route");
  const subIdRoute = loader.loadTs("@/app/api/subdomains/[id]/route");
  const subBulkDeleteRoute = loader.loadTs("@/app/api/subdomains/bulk-delete/route");
  const dnsRoute = loader.loadTs("@/app/api/dns/route");
  const dnsIdRoute = loader.loadTs("@/app/api/dns/[id]/route");
  const dnsBulkDeleteRoute = loader.loadTs("@/app/api/dns/bulk-delete/route");
  const ddnsRoute = loader.loadTs("@/app/api/ddns/update/route");
  const apiKeysRoute = loader.loadTs("@/app/api/api-keys/route");
  const abuseReportRoute = loader.loadTs("@/app/api/abuse-report/route");
  const reportRoute = loader.loadTs("@/app/api/report/route");
  const adminSubIdRoute = loader.loadTs("@/app/api/admin/subdomains/[id]/route");
  const repMod = loader.loadTs("@/lib/url-reputation");
  const acmeMod = loader.loadTs("@/lib/acme-service");
  const staleMod = loader.loadTs("@/lib/stale-records");

  let failures = 0;
  let passes = 0;
  async function check(name, fn) {
    try {
      await fn();
      passes += 1;
      console.log(`  PASS  ${name}`);
    } catch (err) {
      failures += 1;
      console.log(`  FAIL  ${name}\n        -> ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  console.log("\n=== Review Items 1-7 Verification ===");

  // 1. Block DNS and subdomain writes (including DDNS and delete-then-recreate) for suspended subdomains
  await check("1. Block DNS, subdomain writes, DDNS, and delete-then-recreate on suspended subdomains", async () => {
    sessionUserId = "owner-1";
    const keyRes = await apiKeysRoute.POST(
      new Request("http://localhost/api/api-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Owner Key", scopes: [] }),
      }),
    );
    const ownerKey = (await keyRes.json()).key;

    const rDnsPost = await dnsRoute.POST(
      new Request("http://localhost/api/dns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subdomainId: "sub-susp", type: "A", name: "a.susp", content: "198.51.100.12" }),
      }),
    );
    assert.equal(rDnsPost.status, 403, `POST /api/dns expected 403, got ${rDnsPost.status}`);

    const rDnsPatch = await dnsIdRoute.PATCH(
      new Request("http://localhost/api/dns/rec-susp-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "198.51.100.13" }),
      }),
      { params: Promise.resolve({ id: "rec-susp-1" }) },
    );
    assert.equal(rDnsPatch.status, 403, `PATCH /api/dns/[id] expected 403, got ${rDnsPatch.status}`);

    const rDnsDel = await dnsIdRoute.DELETE(
      new Request("http://localhost/api/dns/rec-susp-1", { method: "DELETE" }),
      { params: Promise.resolve({ id: "rec-susp-1" }) },
    );
    assert.equal(rDnsDel.status, 403, `DELETE /api/dns/[id] expected 403, got ${rDnsDel.status}`);

    const rDnsBulk = await dnsBulkDeleteRoute.POST(
      new Request("http://localhost/api/dns/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: ["rec-susp-1"] }),
      }),
    );
    assert.equal(rDnsBulk.status, 403, `POST /api/dns/bulk-delete expected 403, got ${rDnsBulk.status}`);

    const rSubPatch = await subIdRoute.PATCH(
      new Request("http://localhost/api/subdomains/sub-susp", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: "198.51.100.14" }),
      }),
      { params: Promise.resolve({ id: "sub-susp" }) },
    );
    assert.equal(rSubPatch.status, 403, `PATCH /api/subdomains/[id] expected 403, got ${rSubPatch.status}`);

    const rDdnsPost = await ddnsRoute.POST(
      new Request("http://localhost/api/ddns/update", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerKey}` },
        body: JSON.stringify({ hostname: "susp.example.com", type: "A", myip: "198.51.100.15" }),
      }),
    );
    assert.equal(rDdnsPost.status, 403, `POST /api/ddns/update expected 403, got ${rDdnsPost.status}`);

    const rDdnsGet = await ddnsRoute.GET(
      new Request("http://localhost/api/ddns/update?hostname=susp.example.com&myip=198.51.100.15", {
        headers: { Authorization: `Bearer ${ownerKey}` },
      }),
    );
    assert.equal(rDdnsGet.status, 403, `GET /api/ddns/update expected 403, got ${rDdnsGet.status}`);

    const rSubDel = await subIdRoute.DELETE(
      new Request("http://localhost/api/subdomains/sub-susp", { method: "DELETE" }),
      { params: Promise.resolve({ id: "sub-susp" }) },
    );
    assert.equal(rSubDel.status, 403, `DELETE /api/subdomains/[id] expected 403, got ${rSubDel.status}`);

    const rSubBulkDel = await subBulkDeleteRoute.POST(
      new Request("http://localhost/api/subdomains/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: ["sub-susp"] }),
      }),
    );
    assert.equal(rSubBulkDel.status, 403, `POST /api/subdomains/bulk-delete expected 403, got ${rSubBulkDel.status}`);

    // Even if subdomain row was previously deleted while rejected flag remains -> block recreate!
    supabase.db.abuse_flags.push({
      id: "flag-del-recreate",
      subdomain_name: "gone-bad",
      target_domain: "example.com",
      user_id: "owner-1",
      score: 100,
      verdict: "block",
      review_status: "rejected",
    });
    const rRecreate = await subRoute.POST(
      new Request("http://localhost/api/subdomains", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "gone-bad", domain: "example.com", type: "A", target: "198.51.100.99" }),
      }),
    );
    assert.equal(rRecreate.status, 403, `Recreating rejected subdomain expected 403, got ${rRecreate.status}`);
  });

  // 2. Never set reports.user_id to reported owner; keep reporter details admin-only
  await check("2. Never set reports.user_id to reported owner and keep reporter details admin-only", async () => {
    sessionUserId = null;
    const preActCount = supabase.db.activities.length;
    const postRes = await abuseReportRoute.POST(
      new Request("http://localhost/api/abuse-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domain: "alpha.example.com",
          category: "PHISHING",
          details: "Confidential whistleblower evidence report details.",
          reporterEmail: "whistleblower@secret.example",
        }),
      }),
    );
    assert.equal(postRes.status, 201);

    const createdRep = supabase.db.reports.find((r) => r.reported_domain === "alpha.example.com");
    assert.ok(createdRep, "Report should exist");
    assert.equal(createdRep.user_id ?? null, null, `reports.user_id must stay null, got ${createdRep.user_id}`);

    // Reported owner (owner-1) must NOT see reporterEmail or the abuse report via GET /api/report or /api/activity
    sessionUserId = "owner-1";
    const ownerReportsRes = await reportRoute.GET(new Request("http://localhost/api/report"));
    const ownerReports = (await ownerReportsRes.json()).reports || [];
    assert.equal(
      ownerReports.some((r) => r.reporterEmail === "whistleblower@secret.example" || String(r.description || "").includes("whistleblower@secret.example")),
      false,
      "Owner must not see reporter details in /api/report",
    );

    const newActs = supabase.db.activities.slice(preActCount);
    assert.equal(
      newActs.some((a) => JSON.stringify(a).includes("whistleblower@secret.example") && a.userId === "owner-1"),
      false,
      "Owner activity must not leak reporter email",
    );

    // Admin sees full reporter details
    sessionUserId = "admin-1";
    const adminReportsRes = await reportRoute.GET(new Request("http://localhost/api/report"));
    const adminReports = (await adminReportsRes.json()).reports || [];
    assert.ok(adminReports.some((r) => r.reporterEmail === "whistleblower@secret.example"));
  });

  // 3 & 7. Takedown deletes EVERY Cloudflare record, clears ID only on success, retries failures, sends subdomain_suspended
  await check("3 & 7. Takedown deletes all CF records for subdomain, keeps failed ID for retry, sends subdomain_suspended", async () => {
    cfCalls.length = 0;
    sentEmails.length = 0;
    const prevKey = process.env.URLHAUS_AUTH_KEY;
    process.env.URLHAUS_AUTH_KEY = "test-urlhaus-key";
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (_url, init) => {
      const bodyStr = String(init?.body || "");
      const host = new URLSearchParams(bodyStr).get("host");
      if (host === "live-evil.bad.example") {
        return new Response(
          JSON.stringify({
            query_status: "ok",
            urls_count: 1,
            urls: [{ url: "https://live-evil.bad.example/drop.exe", url_status: "online" }],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ query_status: "no_results" }), { status: 200 });
    };

    try {
      const pass1 = await repMod.runTargetReputationRescan({
        supabase,
        deleteDnsRecord: async (id) => {
          cfCalls.push({ op: "delete", id });
          if (failDeleteIds.has(id)) throw new Error("503");
          const idx = cfRecords.findIndex((r) => r.id === id);
          if (idx >= 0) cfRecords.splice(idx, 1);
          return { result: { id } };
        },
        listDnsRecords: async (params) => ({
          result: cfRecords.filter((r) => !params?.name || r.name === params.name || r.name.endsWith(`.${params.name}`)),
        }),
        getSettings: async () => ({ ...settingsMap }),
        updateSetting: async (k, v) => {
          settingsMap[k] = v;
          return { ...settingsMap };
        },
        sendAdminAlert: async () => {},
        logActivity: async () => {},
        sendNotificationEmail: async (to, template, data) => {
          sentEmails.push({ to, template, data });
          return true;
        },
      });

      assert.equal(pass1.suspendedSubdomains, 1);
      // All 4 CF records must have been attempted (primary + 2 DB children + untracked _acme-challenge)
      assert.equal(cfRecords.some((r) => r.id === "cf-multi-primary"), false, "primary CF deleted");
      assert.equal(cfRecords.some((r) => r.id === "cf-multi-child-ok"), false, "child ok CF deleted");
      assert.equal(cfRecords.some((r) => r.id === "cf-multi-live-untracked"), false, "untracked CF deleted");

      // Failed CF delete ID MUST still remain in DB for retry!
      const failedRow1 = supabase.db.dns_records.find((r) => r.id === "rec-multi-child-fail");
      assert.equal(failedRow1.cloudflare_id, "cf-multi-child-fail", "Failed deletion must preserve cloudflare_id");

      // Email template MUST be subdomain_suspended, NEVER account_banned
      assert.ok(sentEmails.some((e) => e.template === "subdomain_suspended"), "Expected subdomain_suspended email");
      assert.equal(sentEmails.some((e) => e.template === "account_banned"), false, "Must never send account_banned");

      // Now Cloudflare recovers -> retry on pass 2 must delete BOTH cf-multi-child-fail AND live-only cf-multi-live-only-fail
      // even when listDnsRecords returns [] (because its failed live ID must have been persisted for retry)!
      failDeleteIds.clear();
      await repMod.runTargetReputationRescan({
        supabase,
        deleteDnsRecord: async (id) => {
          cfCalls.push({ op: "delete", id });
          const idx = cfRecords.findIndex((r) => r.id === id);
          if (idx >= 0) cfRecords.splice(idx, 1);
          return { result: { id } };
        },
        listDnsRecords: async () => ({ result: [] }),
        getSettings: async () => ({ ...settingsMap }),
        updateSetting: async (k, v) => {
          settingsMap[k] = v;
          return { ...settingsMap };
        },
        sendAdminAlert: async () => {},
        logActivity: async () => {},
        sendNotificationEmail: async (to, template, data) => {
          sentEmails.push({ to, template, data });
          return true;
        },
      });
      const failedRow2 = supabase.db.dns_records.find((r) => r.id === "rec-multi-child-fail");
      assert.equal(failedRow2.cloudflare_id, "", "Retried deletion clears cloudflare_id only after success");
      assert.equal(cfRecords.some((r) => r.id === "cf-multi-child-fail"), false);
      assert.equal(cfRecords.some((r) => r.id === "cf-multi-live-only-fail"), false, "Live-only failed CF record must be retried and deleted");
    } finally {
      globalThis.fetch = origFetch;
      if (prevKey !== undefined) process.env.URLHAUS_AUTH_KEY = prevKey;
      else delete process.env.URLHAUS_AUTH_KEY;
    }
  });

  // 4. Admin restore adds target-specific exemption respected by scanner
  await check("4. Admin restore adds target-specific exemption; different malicious target is still caught", async () => {
    sessionUserId = "admin-1";
    const restoreRes = await adminSubIdRoute.PATCH(
      new Request("http://localhost/api/admin/subdomains/sub-multi", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "ACTIVE", reason: "Verified false positive" }),
      }),
      { params: Promise.resolve({ id: "sub-multi" }) },
    );
    assert.equal(restoreRes.status, 200);
    assert.equal(supabase.db.subdomains.find((s) => s.id === "sub-multi").status, "ACTIVE");

    const prevKey = process.env.URLHAUS_AUTH_KEY;
    process.env.URLHAUS_AUTH_KEY = "test-urlhaus-key";
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (_url, init) => {
      const host = new URLSearchParams(String(init?.body || "")).get("host");
      if (host === "live-evil.bad.example" || host === "new-malware.bad.example") {
        return new Response(
          JSON.stringify({
            query_status: "ok",
            urls_count: 1,
            urls: [{ url: `https://${host}/payload`, url_status: "online" }],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ query_status: "no_results" }), { status: 200 });
    };

    try {
      // Rescan while pointing to exempted target -> stays ACTIVE!
      await repMod.runTargetReputationRescan({
        supabase,
        getSettings: async () => ({ ...settingsMap }),
        updateSetting: async (k, v) => {
          settingsMap[k] = v;
          return { ...settingsMap };
        },
        sendAdminAlert: async () => {},
        logActivity: async () => {},
        sendNotificationEmail: async () => true,
      });
      assert.equal(
        supabase.db.subdomains.find((s) => s.id === "sub-multi").status,
        "ACTIVE",
        "Exempted target must stay ACTIVE across rescans",
      );

      // Owner switches target to a DIFFERENT malicious host -> NOT exempted, MUST suspend!
      const subRow = supabase.db.subdomains.find((s) => s.id === "sub-multi");
      subRow.target = "new-malware.bad.example";
      const recRow = supabase.db.dns_records.find((r) => r.id === "rec-multi-primary");
      recRow.content = "new-malware.bad.example";

      await repMod.runTargetReputationRescan({
        supabase,
        deleteDnsRecord: async (id) => ({ result: { id } }),
        getSettings: async () => ({ ...settingsMap }),
        updateSetting: async (k, v) => {
          settingsMap[k] = v;
          return { ...settingsMap };
        },
        sendAdminAlert: async () => {},
        logActivity: async () => {},
        sendNotificationEmail: async () => true,
      });
      assert.equal(
        supabase.db.subdomains.find((s) => s.id === "sub-multi").status,
        "SUSPENDED",
        "New un-exempted malicious target must be suspended",
      );
    } finally {
      globalThis.fetch = origFetch;
      if (prevKey !== undefined) process.env.URLHAUS_AUTH_KEY = prevKey;
      else delete process.env.URLHAUS_AUTH_KEY;
    }
  });

  // 5. Shared-IP & shared-CNAME (*.vercel-dns.com) -> manual review; auto-suspend ONLY on online URLhaus entries
  await check("5. Shared-IP & *.vercel-dns.com go to manual review; offline URLhaus entries never auto-suspend", async () => {
    supabase.db.subdomains.push(
      {
        id: "sub-vdns",
        user_id: "owner-1",
        name: "vdns",
        domain: "example.com",
        full_domain: "vdns.example.com",
        type: "CNAME",
        target: "cname.vercel-dns.com",
        status: "ACTIVE",
        cloudflare_id: "cf-vdns",
      },
      {
        id: "sub-shared-ip",
        user_id: "owner-1",
        name: "vip",
        domain: "example.com",
        full_domain: "vip.example.com",
        type: "A",
        target: "76.76.21.21",
        status: "ACTIVE",
        cloudflare_id: "cf-vip",
      },
      {
        id: "sub-offline",
        user_id: "owner-1",
        name: "old",
        domain: "example.com",
        full_domain: "old.example.com",
        type: "CNAME",
        target: "cleaned-host.example",
        status: "ACTIVE",
        cloudflare_id: "cf-old",
      },
    );

    const prevKey = process.env.URLHAUS_AUTH_KEY;
    process.env.URLHAUS_AUTH_KEY = "test-urlhaus-key";
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (_url, init) => {
      const host = new URLSearchParams(String(init?.body || "")).get("host");
      if (host === "cname.vercel-dns.com" || host === "76.76.21.21") {
        return new Response(
          JSON.stringify({
            query_status: "ok",
            urls_count: 1,
            urls: [{ url: `https://${host}/tenant-bad`, url_status: "online" }],
          }),
          { status: 200 },
        );
      }
      if (host === "cleaned-host.example") {
        return new Response(
          JSON.stringify({
            query_status: "ok",
            urls_count: 5,
            urls: [{ url: "https://cleaned-host.example/old", url_status: "offline" }],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ query_status: "no_results" }), { status: 200 });
    };

    try {
      const scanRes = await repMod.runTargetReputationRescan({
        supabase,
        getSettings: async () => ({ ...settingsMap }),
        updateSetting: async (k, v) => {
          settingsMap[k] = v;
          return { ...settingsMap };
        },
        sendAdminAlert: async () => {},
        logActivity: async () => {},
        sendNotificationEmail: async () => true,
      });

      assert.equal(supabase.db.subdomains.find((s) => s.id === "sub-vdns").status, "ACTIVE", "*.vercel-dns.com must not auto-suspend");
      assert.equal(supabase.db.subdomains.find((s) => s.id === "sub-shared-ip").status, "ACTIVE", "Shared IP 76.76.21.21 must not auto-suspend");
      assert.equal(supabase.db.subdomains.find((s) => s.id === "sub-offline").status, "ACTIVE", "Offline-only URLhaus entry must not auto-suspend");
      assert.ok(scanRes.flaggedForReview >= 2, "Shared CNAME and shared IP must queue for manual review");
    } finally {
      globalThis.fetch = origFetch;
      if (prevKey !== undefined) process.env.URLHAUS_AUTH_KEY = prevKey;
      else delete process.env.URLHAUS_AUTH_KEY;
    }
  });

  // 6. Paginate all scan queries and report full-pass duration
  await check("6. Scan paginates DB queries across >pageSize rows and reports full-pass timing", async () => {
    const bulkSubdomains = [
      {
        id: "p-sub-1",
        user_id: "owner-1",
        name: "bulk",
        domain: "example.com",
        full_domain: "bulk.example.com",
        type: "A",
        target: "198.51.100.1",
        status: "ACTIVE",
        cloudflare_id: "cf-p1",
      },
    ];
    const bulkRecords = Array.from({ length: 12 }, (_, idx) => ({
      id: `p-rec-${idx}`,
      subdomain_id: "p-sub-1",
      type: "A",
      name: `h${idx}.bulk`,
      content: `198.51.100.${10 + idx}`,
      ttl: 1,
      proxied: false,
      status: "ACTIVE",
      cloudflare_id: `cf-pr-${idx}`,
    }));
    const pagedSb = createInMemorySupabase(
      {
        users: [{ id: "owner-1", email: "owner@example.com", role: "USER" }],
        root_domains: [{ id: "rd-1", domain: "example.com", zone_id: "zone-1" }],
        subdomains: bulkSubdomains,
        dns_records: bulkRecords,
      },
      { enforceRangeOnScan: true, maxUnpaginatedRows: 4, maxPageSize: 4 },
    );

    const pSettings = {};
    const prevKey = process.env.URLHAUS_AUTH_KEY;
    process.env.URLHAUS_AUTH_KEY = "test-urlhaus-key";
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ query_status: "no_results" }), { status: 200 });

    try {
      const r = await repMod.runTargetReputationRescan({
        supabase: pagedSb,
        queryPageSize: 4,
        batchSize: 5,
        maxItems: 50,
        getSettings: async () => ({ ...pSettings }),
        updateSetting: async (k, v) => {
          pSettings[k] = v;
          return { ...pSettings };
        },
        logActivity: async () => {},
      });
      // 12 dns_records + 1 subdomain = 13 total scan tasks; unpaginated would stop at 4+1=5!
      assert.equal(r.scanned, 13, `Expected all 13 paginated rows scanned, got ${r.scanned}`);
      assert.equal(r.fullPassCompleted, true, "Expected fullPassCompleted=true");
      assert.equal(typeof r.durationMs, "number", "Expected numeric durationMs");
      assert.equal(typeof r.fullPassDurationMs, "number", "Expected numeric fullPassDurationMs");
    } finally {
      globalThis.fetch = origFetch;
      if (prevKey !== undefined) process.env.URLHAUS_AUTH_KEY = prevKey;
      else delete process.env.URLHAUS_AUTH_KEY;
    }
  });

  // 7. Block ACME requests, verification, and renewal for SUSPENDED subdomains
  await check("7. Block ACME certificate request, verification (advance), and renewal on SUSPENDED subdomains", async () => {
    const encKey = crypto.randomBytes(32).toString("base64");
    const mockAcmeDeps = {
      supabase,
      encryptionKeyOverride: encKey,
      directoryUrlOverride: "staging",
      checkPlanFeature: async () => ({
        ok: true,
        plan: { name: "Gold", maxAcmeCertificates: 25, allowAcme: true },
      }),
      createDnsRecord: async (payload) => ({ result: { id: `cf-acme-${Math.random()}`, ...payload } }),
      deleteDnsRecord: async (id) => ({ result: { id } }),
      createAcmeClient: () => ({
        getAccountUrl: () => "https://acme.example/acct/1",
        createAccount: async () => ({}),
        createOrder: async () => ({ url: "https://acme.example/order/1", authorizations: [] }),
        getOrder: async (o) => o,
        getAuthorizations: async () => [],
        getChallengeKeyAuthorization: async () => "authz-tok",
        completeChallenge: async () => ({}),
        waitForValidStatus: async (x) => x,
        finalizeOrder: async (o) => o,
        getCertificate: async () => "-----BEGIN CERTIFICATE-----\nMII=\n-----END CERTIFICATE-----",
      }),
      generateAccountKey: async () => "acct-key-pem",
      checkTxtPropagation: async () => true,
      logActivity: async () => {},
      deliverWebhooks: async () => {},
    };

    const ownerAuth = {
      userId: "owner-1",
      role: "USER",
      isAdmin: false,
      authType: "session",
      isUnrestricted: true,
      apiKeyId: null,
      dnsPolicy: null,
    };

    // a) Request on suspended subdomain sub-susp -> 403
    const reqSusp = await acmeMod.requestAcmeCertificate(
      ownerAuth,
      { subdomainId: "sub-susp", commonName: "susp.example.com" },
      undefined,
      mockAcmeDeps,
    );
    assert.equal(reqSusp.ok, false);
    assert.equal(reqSusp.status, 403, `Expected 403 on suspended ACME request, got ${reqSusp.status}`);

    // b) Seed pending + expiring certs for suspended subdomain -> advanceCertificateOrder & renewOrRetryCertificate must return 403
    const futureSoon = new Date(Date.now() + 5 * 86400_000).toISOString();
    supabase.db.acme_certificates.push(
      {
        id: "cert-susp-pending",
        user_id: "owner-1",
        subdomain_id: "sub-susp",
        domain: "example.com",
        zone_id: "zone-1",
        common_name: "susp.example.com",
        san_domains: ["susp.example.com"],
        environment: "staging",
        status: "PENDING_CHALLENGE",
        acme_order_url: "https://acme.example/order/susp1",
        challenge_records: [],
        retry_count: 0,
      },
      {
        id: "cert-susp-expiring",
        user_id: "owner-1",
        subdomain_id: "sub-susp",
        domain: "example.com",
        zone_id: "zone-1",
        common_name: "susp.example.com",
        san_domains: ["susp.example.com"],
        environment: "staging",
        status: "ISSUED",
        expires_at: futureSoon,
        issued_at: new Date().toISOString(),
        challenge_records: [],
        retry_count: 0,
      },
    );

    const advSusp = await acmeMod.advanceCertificateOrder(
      "cert-susp-pending",
      ownerAuth,
      undefined,
      mockAcmeDeps,
    );
    assert.equal(advSusp.ok, false);
    assert.equal(advSusp.status, 403, `Expected 403 on suspended ACME advance, got ${advSusp.status}`);

    const renSusp = await acmeMod.renewOrRetryCertificate(
      "cert-susp-expiring",
      ownerAuth,
      "renew",
      undefined,
      mockAcmeDeps,
    );
    assert.equal(renSusp.ok, false);
    assert.equal(renSusp.status, 403, `Expected 403 on suspended ACME renew, got ${renSusp.status}`);
  });

  // 8. runStaleRecordsSweep paginates past default 1,000-row Supabase cap
  await check("8. runStaleRecordsSweep paginates DB queries across >pageSize rows", async () => {
    const staleDate = new Date(Date.now() - 10 * 86400_000).toISOString();
    const expiredDate = new Date(Date.now() - 3600_000).toISOString();
    const preNotified80h = new Date(Date.now() - 80 * 3600_000).toISOString();

    const pagedStaleSb = createInMemorySupabase(
      {
        users: [{ id: "owner-1", email: "owner@example.com", role: "USER" }],
        root_domains: [{ id: "rd-1", domain: "example.com", zone_id: "zone-1" }],
        subdomains: [
          {
            id: "stale-sub-1",
            user_id: "owner-1",
            name: "stalebulk",
            domain: "example.com",
            full_domain: "stalebulk.example.com",
            type: "A",
            target: "198.51.100.1",
            status: "ACTIVE",
            cloudflare_id: "cf-sb-1",
          },
        ],
        dns_records: Array.from({ length: 11 }, (_, idx) => ({
          id: `st-rec-${idx}`,
          subdomain_id: "stale-sub-1",
          type: "A",
          name: `s${idx}.stalebulk`,
          content: `198.51.100.${20 + idx}`,
          ttl: 1,
          proxied: false,
          status: "ACTIVE",
          cloudflare_id: `cf-sr-${idx}`,
          managed_by_subdns: true,
          last_seen_at: staleDate,
          lease_expires_at: expiredDate,
          auto_delete_stale: true,
          stale_notified_at: staleDate,
          pre_delete_notified_at: preNotified80h,
        })),
      },
      { enforceRangeOnScan: true, maxUnpaginatedRows: 4, maxPageSize: 4 },
    );

    const sweepRes = await staleMod.runStaleRecordsSweep({
      supabase: pagedStaleSb,
      queryPageSize: 4,
      deleteDnsRecord: async (id) => ({ result: { id } }),
      logActivity: async () => {},
      deliverWebhooks: async () => {},
      sendNotificationEmail: async () => true,
    });
    assert.equal(sweepRes.checked, 11, `Expected all 11 paginated stale rows checked, got ${sweepRes.checked}`);
    assert.equal(sweepRes.reaped, 11, `Expected all 11 paginated expired rows reaped, got ${sweepRes.reaped}`);
  });

  // 9. CLI acme auth-hook defaults --wait to 30 seconds for DNS propagation
  await check("9. CLI acme auth-hook defaults --wait to 30s", async () => {
    const cliSrc = fs.readFileSync(path.join(ROOT, "cli/src/index.ts"), "utf8");
    assert.match(cliSrc, /\.option\("--wait <seconds>",[^\n]*"30"\)/, "Expected auth-hook --wait default to be \"30\"");
  });

  // 10. Scanner local-policy hits on existing records must go to manual review, never auto-suspend
  await check("10. Daily rescan routes local-policy hits on existing records to manual review (never auto-suspend)", async () => {
    const lpCheck = await repMod.checkTargetReputation("127.0.0.1", "A", {
      getSettings: async () => ({}),
    });
    assert.equal(lpCheck.malicious, false, "local-policy hit must not auto-suspend");
    assert.equal(lpCheck.requiresManualReview, true, "local-policy hit must queue for manual review");
    assert.equal(lpCheck.status, "review");

    const localSb = createInMemorySupabase({
      users: [{ id: "u-lp", email: "lp@example.com", role: "USER" }],
      root_domains: [{ id: "rd-1", domain: "example.com", zone_id: "zone-1" }],
      subdomains: [
        {
          id: "sub-lp",
          user_id: "u-lp",
          name: "loopbackbox",
          domain: "example.com",
          full_domain: "loopbackbox.example.com",
          type: "A",
          target: "127.0.0.1",
          status: "ACTIVE",
          cloudflare_id: "cf-lp-1",
        },
      ],
      dns_records: [
        {
          id: "rec-lp",
          subdomain_id: "sub-lp",
          type: "A",
          name: "loopbackbox",
          content: "127.0.0.1",
          ttl: 1,
          proxied: false,
          status: "ACTIVE",
          cloudflare_id: "cf-lp-1",
        },
      ],
    });
    const lpCfDeletes = [];
    const scanRes = await repMod.runTargetReputationRescan({
      supabase: localSb,
      getSettings: async () => ({}),
      updateSetting: async () => ({}),
      deleteDnsRecord: async (id) => {
        lpCfDeletes.push(id);
        return { result: { id } };
      },
      sendAdminAlert: async () => {},
      logActivity: async () => {},
    });

    assert.equal(scanRes.suspendedSubdomains, 0, "Existing record hitting local-policy must NOT auto-suspend");
    assert.equal(scanRes.removedRecords, 0, "No CF records may be deleted for local-policy review hit");
    assert.equal(lpCfDeletes.length, 0);
    assert.equal(scanRes.flaggedForReview, 1);
    assert.equal(localSb.db.subdomains[0].status, "ACTIVE");
    assert.ok(
      localSb.db.abuse_flags.some(
        (f) => f.subdomain_name === "loopbackbox" && f.review_status === "pending",
      ),
      "Expected pending abuse_flag created for manual admin review",
    );
  });

  console.log(`\nSummary: ${passes} passed, ${failures} failed\n`);
  if (failures > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
