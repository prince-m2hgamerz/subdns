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
    activities: [],
    abuse_flags: [],
    api_keys: [...(seed.api_keys || [])],
    subscriptions: [],
    plan_configs: [],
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
      const matched = rows.filter(matches).map((r) => enrichRow(r));
      if (state.head) return { data: null, count: matched.length, error: null };
      if (singleMode) {
        if (!matched.length) {
          return required
            ? { data: null, error: { message: "Not found" } }
            : { data: null, error: null };
        }
        return { data: matched[0], error: null };
      }
      return { data: matched, error: null };
    }

    return builder;
  }

  return { db, from: (table) => makeBuilder(table) };
}

const seed = {
  users: [
    { id: "user-1", email: "user1@example.com", role: "USER", is_banned: false },
    { id: "admin-1", email: "admin@example.com", role: "ADMIN", is_banned: false },
  ],
  root_domains: [{ id: "rd-1", domain: "m2hio.in", zone_id: "zone-1", is_active: true }],
  subdomains: [
    {
      id: "sub-1",
      user_id: "user-1",
      name: "app",
      domain: "m2hio.in",
      full_domain: "app.m2hio.in",
      status: "ACTIVE",
      dns_mode: "STANDARD",
    },
    {
      id: "sub-susp",
      user_id: "user-1",
      name: "frozen",
      domain: "m2hio.in",
      full_domain: "frozen.m2hio.in",
      status: "SUSPENDED",
      dns_mode: "STANDARD",
    },
  ],
  api_keys: [],
};

const supabase = createInMemorySupabase(seed);
const cfCalls = [];
let sessionUserId = "user-1";
let currentRole = "USER";

const loader = createTsLoader({
  "next/server": { NextRequest: Request, NextResponse: MockNextResponse },
  "next-auth": {
    getServerSession: async () =>
      sessionUserId ? { user: { id: sessionUserId, role: currentRole } } : null,
  },
  "@/lib/auth": { authOptions: {} },
  "@/lib/supabase": { supabase, supabaseService: supabase },
  "@/lib/admin-auth-guard": {
    requireAdmin: async () =>
      currentRole === "ADMIN"
        ? { allowed: true, userId: "admin-1" }
        : { allowed: false, response: MockNextResponse.json({ error: "Forbidden" }, { status: 403 }) },
  },
  "@/lib/notifications": { notify: async () => {} },
  "@/lib/subscription": {
    getEffectiveUserPlan: async () => ({
      plan: { id: "GOLD", name: "Gold", maxSubdomains: 100, maxDnsRecords: 2500 },
    }),
  },
});

const dnsVal = loader.loadTs("@/lib/dns-validation");

globalThis.fetch = async (url, init = {}) => {
  const urlStr = String(url);
  if (urlStr.startsWith("https://api.cloudflare.com/client/v4/")) {
    const body = init.body ? JSON.parse(init.body) : null;
    cfCalls.push({ method: init.method || "GET", url: urlStr, body });
    if ((!init.method || init.method === "GET") && urlStr.includes("/dns_records")) {
      return new Response(JSON.stringify({ success: true, errors: [], messages: [], result: [] }), { status: 200 });
    }
    if (body && body.proxied === true && body.ttl !== 1) {
      return new Response(
        JSON.stringify({ success: false, errors: [{ code: 1004, message: "TTL must be Auto when proxied" }], messages: [], result: null }),
        { status: 400 },
      );
    }
    if (body && (body.type === "SRV" || body.type === "CAA")) {
      assert.ok(body.data && typeof body.data === "object", `${body.type} must send structured data`);
      assert.equal(body.content, undefined, `${body.type} must not send top-level content`);
    }
    return new Response(
      JSON.stringify({ success: true, errors: [], messages: [], result: { id: `cf-${cfCalls.length}` } }),
      { status: 200 },
    );
  }
  throw new Error(`Unexpected fetch ${urlStr}`);
};

process.env.CLOUDFLARE_API_TOKEN = "test-cf-token";
process.env.CLOUDFLARE_ZONE_ID = "zone-1";

const dnsRoute = loader.loadTs("@/app/api/dns/route");
const dnsIdRoute = loader.loadTs("@/app/api/dns/[id]/route");
const adminDnsRoute = loader.loadTs("@/app/api/admin/dns/route");
const apiKeysMod = loader.loadTs("@/lib/api-key-auth");

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`PASS: ${name}`);
  } catch (err) {
    failures += 1;
    console.error(`FAIL: ${name}\n`, err);
  }
}

await test("Phase 1: Create & edit all 8 record types (A, AAAA, CNAME, TXT, MX, NS, SRV, CAA) + comments & structured data", async () => {
  cfCalls.length = 0;

  const samples = [
    { type: "A", name: "app", content: "203.0.113.10", ttl: 300, proxied: true, comment: "Primary web server" },
    { type: "AAAA", name: "v6.app", content: "2001:db8::1", ttl: 600, proxied: true, comment: "IPv6 edge" },
    { type: "CNAME", name: "dkim.app", content: "selector._domainkey.mail.example.com.", ttl: 300, proxied: false, comment: "DKIM alias" },
    { type: "TXT", name: "spf.app", content: `v=spf1 ${"a ".repeat(160)}~all`, ttl: 3600, proxied: true, comment: "Long SPF" },
    { type: "MX", name: "app", content: "mx1.example.com.", priority: 10, ttl: 3600, comment: "Primary MX" },
    { type: "NS", name: "child.app", content: "ns1.external.example.net.", ttl: 3600, comment: "Child delegation" },
    {
      type: "SRV",
      name: "_sip._tcp.app",
      data: { priority: 10, weight: 5, port: 5060, target: "sip.example.com" },
      ttl: 300,
      comment: "SIP service",
    },
    {
      type: "CAA",
      name: "app",
      data: { flags: 0, tag: "issue", value: "letsencrypt.org" },
      ttl: 300,
      comment: "Allow LE",
    },
  ];

  const created = {};
  for (const s of samples) {
    const res = await dnsRoute.POST(
      new Request("http://localhost/api/dns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subdomainId: "sub-1", ...s }),
      }),
    );
    assert.equal(res.status, 201, `Create ${s.type} failed`);
    const body = await res.json();
    created[s.type] = body.record;
    assert.equal(body.record.comment, s.comment);
    if (s.type === "A" || s.type === "AAAA") {
      assert.equal(body.record.ttl, 1, `${s.type} proxied must force TTL=1`);
      assert.equal(body.record.proxied, true);
    }
    if (s.type === "TXT") {
      assert.equal(body.record.proxied, false, "TXT cannot be proxied");
    }
  }

  // Edit SRV structured data + comment + name
  const srvEdit = await dnsIdRoute.PATCH(
    new Request(`http://localhost/api/dns/${created.SRV.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "_sips._tcp.app",
        data: { priority: 5, weight: 20, port: 5061, target: "sip2.example.com" },
        comment: "Updated TLS SIP",
      }),
    }),
    { params: Promise.resolve({ id: created.SRV.id }) },
  );
  assert.equal(srvEdit.status, 200);
  const srvBody = await srvEdit.json();
  assert.equal(srvBody.record.name, "_sips._tcp.app");
  assert.equal(srvBody.record.comment, "Updated TLS SIP");
  const lastSrvCf = cfCalls.filter((c) => c.method === "PATCH" && c.body?.type === "SRV").pop();
  assert.deepEqual(lastSrvCf.body.data, { priority: 5, weight: 20, port: 5061, target: "sip2.example.com" });
  assert.equal(lastSrvCf.body.comment, "Updated TLS SIP");

  // Edit CAA with iodef
  const caaEdit = await dnsIdRoute.PATCH(
    new Request(`http://localhost/api/dns/${created.CAA.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        data: { flags: 0, tag: "iodef", value: "mailto:sec@example.com" },
        comment: null,
      }),
    }),
    { params: Promise.resolve({ id: created.CAA.id }) },
  );
  assert.equal(caaEdit.status, 200);
  const lastCaaCf = cfCalls.filter((c) => c.method === "PATCH" && c.body?.type === "CAA").pop();
  assert.deepEqual(lastCaaCf.body.data, { flags: 0, tag: "iodef", value: "mailto:sec@example.com" });
  assert.equal(lastCaaCf.body.comment, "");
});

await test("Phase 1: Enforce NS child-only rule, comment <=100 chars, CAA/SRV abuse checks & reject Phase 2 types", async () => {
  // NS at subdomain apex blocked (delegated mode only)
  const nsApex = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subdomainId: "sub-1", type: "NS", name: "app", content: "ns1.example.com" }),
    }),
  );
  assert.equal(nsApex.status, 400);

  // Comment > 100 chars rejected
  const longComment = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subdomainId: "sub-1",
        type: "A",
        name: "web.app",
        content: "203.0.113.15",
        comment: "x".repeat(101),
      }),
    }),
  );
  assert.equal(longComment.status, 400);

  // Abuse safety check on SRV structured data target
  const unsafeSrv = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subdomainId: "sub-1",
        type: "SRV",
        name: "_http._tcp.app",
        data: { priority: 0, weight: 0, port: 80, target: "bit.ly" },
      }),
    }),
  );
  assert.equal(unsafeSrv.status, 403);

  // Truly unsupported & unverified Phase 2 record types rejected cleanly with 400 on /api/dns & /api/admin/dns
  const unsupportedRes = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subdomainId: "sub-1",
        type: "UNSUPPORTED_TYPE",
        name: "_443._tcp.app",
        content: "3 1 1 abcdef",
      }),
    }),
  );
  assert.equal(unsupportedRes.status, 400);

  const phase2CreateDenied = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subdomainId: "sub-1",
        type: "TLSA",
        name: "_443._tcp.app",
        data: { usage: 3, selector: 1, matching_type: 1, certificate: "abcdef" },
      }),
    }),
  );
  assert.equal(phase2CreateDenied.status, 400, "POST /api/dns must reject non-public Phase 2 types with 400");

  // Seed legacy Phase 2 row in DB to verify PATCH rejects editing non-public record types with 400
  supabase.db.dns_records.push({
    id: "rec-legacy-tlsa",
    subdomain_id: "sub-1",
    type: "TLSA",
    name: "_443._tcp.app",
    content: "3 1 1 abcdef",
    ttl: 1,
    proxied: false,
    cloudflare_id: "cf-legacy-tlsa",
    status: "ACTIVE",
  });
  const phase2EditDenied = await dnsIdRoute.PATCH(
    new Request("http://localhost/api/dns/rec-legacy-tlsa", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ comment: "Should fail 400" }),
    }),
    { params: Promise.resolve({ id: "rec-legacy-tlsa" }) },
  );
  assert.equal(phase2EditDenied.status, 400, "PATCH /api/dns/[id] must reject non-public Phase 2 types with 400");

  currentRole = "ADMIN";
  const adminPhase2CreateDenied = await adminDnsRoute.POST(
    new Request("http://localhost/api/admin/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subdomainId: "sub-1",
        type: "HTTPS",
        name: "app",
        data: { priority: 1, target: ".", value: 'alpn="h2"' },
      }),
    }),
  );
  assert.equal(adminPhase2CreateDenied.status, 400, "POST /api/admin/dns must reject non-public Phase 2 types with 400");

  const adminPhase2EditDenied = await adminDnsRoute.PATCH(
    new Request("http://localhost/api/admin/dns", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "rec-legacy-tlsa", comment: "Should fail 400" }),
    }),
  );
  assert.equal(adminPhase2EditDenied.status, 400, "PATCH /api/admin/dns must reject non-public Phase 2 types with 400");
  currentRole = "USER";

  // Suspended subdomain blocked
  const suspRes = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subdomainId: "sub-susp", type: "A", name: "frozen", content: "203.0.113.20" }),
    }),
  );
  assert.equal(suspRes.status, 403);
});

await test("Phase 1: Scoped API key type restrictions & Admin DNS PATCH + POST with structured data", async () => {
  const rawKey = "subdns_phase1_scoped_key";
  supabase.db.api_keys.push({
    id: "key-mx-only",
    user_id: "user-1",
    key: "subdns_phase1__hashed",
    key_hash: apiKeysMod.hashApiKey(rawKey),
    scopes: ["dns:write"],
    dns_policy: {
      allowedDomains: ["m2hio.in"],
      allowedHostnames: ["app.m2hio.in"],
      allowedRecordTypes: ["MX"],
      allowedOperations: ["CREATE", "UPDATE"],
    },
  });

  // Allowed MX create with scoped key
  const mxAllowed = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${rawKey}`,
      },
      body: JSON.stringify({
        subdomainId: "sub-1",
        type: "MX",
        name: "app",
        content: "mx2.example.com",
        priority: 20,
      }),
    }),
  );
  assert.equal(mxAllowed.status, 201);

  // Disallowed CAA rejected with 403
  const caaDenied = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${rawKey}`,
      },
      body: JSON.stringify({
        subdomainId: "sub-1",
        type: "CAA",
        name: "app",
        data: { flags: 0, tag: "issue", value: "digicert.com" },
      }),
    }),
  );
  assert.equal(caaDenied.status, 403);

  // Admin DNS create + patch structured CAA
  currentRole = "ADMIN";
  const adminCreate = await adminDnsRoute.POST(
    new Request("http://localhost/api/admin/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subdomainId: "sub-1",
        type: "CAA",
        name: "admin-caa.app",
        data: { flags: 0, tag: "issuewild", value: "letsencrypt.org" },
        comment: "Admin CAA",
      }),
    }),
  );
  assert.equal(adminCreate.status, 201);
  const { record: adminRec } = await adminCreate.json();
  const adminPatch = await adminDnsRoute.PATCH(
    new Request("http://localhost/api/admin/dns", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: adminRec.id,
        data: { flags: 128, tag: "issue", value: "pki.goog" },
        comment: "Critical CA",
      }),
    }),
  );
  assert.equal(adminPatch.status, 200);
  const patchedAdmin = await adminPatch.json();
  assert.equal(patchedAdmin.record.comment, "Critical CA");
  currentRole = "USER";

  // UI lists ONLY working Phase 1 types (8)
  const typesList = dnsVal.PHASE_1_RECORD_TYPES;
  assert.deepEqual([...typesList], ["A", "AAAA", "CNAME", "TXT", "MX", "NS", "SRV", "CAA"]);
});

if (failures > 0) process.exit(1);
console.log("\nALL PHASE 1 DNS TESTS PASSED!");
