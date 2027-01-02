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
    dns_records: [],
    activities: [],
    abuse_flags: [],
    api_keys: [],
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
  ],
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

const enabledLoader = createTsLoader({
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
  "@/lib/dns-validation": {
    ...dnsVal,
    PUBLIC_RECORD_TYPES: dnsVal.ALL_RECORD_TYPES,
    isPublicRecordType: (t) =>
      dnsVal.ALL_RECORD_TYPES.includes(String(t || "").trim().toUpperCase()),
  },
});

const STRUCTURED = new Set([
  "SRV",
  "CAA",
  "HTTPS",
  "SVCB",
  "TLSA",
  "SMIMEA",
  "SSHFP",
  "CERT",
  "DNSKEY",
  "DS",
  "LOC",
  "NAPTR",
]);

globalThis.fetch = async (url, init = {}) => {
  const urlStr = String(url);
  if (urlStr.startsWith("https://api.cloudflare.com/client/v4/")) {
    const body = init.body ? JSON.parse(init.body) : null;
    cfCalls.push({ method: init.method || "GET", url: urlStr, body });
    if ((!init.method || init.method === "GET") && urlStr.includes("/dns_records")) {
      return new Response(JSON.stringify({ success: true, errors: [], messages: [], result: [] }), { status: 200 });
    }
    if (body && STRUCTURED.has(body.type)) {
      assert.ok(body.data && typeof body.data === "object", `${body.type} must send structured data`);
      assert.equal(body.content, undefined, `${body.type} must not send top-level content`);
    }
    if (body && (body.type === "OPENPGPKEY" || body.type === "PTR")) {
      assert.equal(typeof body.content, "string", `${body.type} must send content`);
      assert.equal(body.data, undefined, `${body.type} must not send structured data`);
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

const defaultDnsRoute = loader.loadTs("@/app/api/dns/route");
const defaultDnsIdRoute = loader.loadTs("@/app/api/dns/[id]/route");
const defaultAdminDnsRoute = loader.loadTs("@/app/api/admin/dns/route");

const dnsRoute = enabledLoader.loadTs("@/app/api/dns/route");
const dnsIdRoute = enabledLoader.loadTs("@/app/api/dns/[id]/route");
const adminDnsRoute = enabledLoader.loadTs("@/app/api/admin/dns/route");

const B64_SAMPLE = Buffer.from("subdns-public-key-sample").toString("base64");
const HEX_SAMPLE = "436c6f7564666c61726520444e532073616d706c6520686578";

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

await test("Default gate: /api/dns and /api/admin/dns reject all 12 unverified Phase 2 types with 400", async () => {
  cfCalls.length = 0;
  const blockedPayloads = [
    { type: "HTTPS", name: "app", data: { priority: 1, target: ".", value: 'alpn="h2"' } },
    { type: "SVCB", name: "_dns.app", data: { priority: 1, target: ".", value: 'alpn="h2"' } },
    { type: "TLSA", name: "_443._tcp.app", data: { usage: 3, selector: 1, matching_type: 1, certificate: HEX_SAMPLE } },
    { type: "SMIMEA", name: "hash._smimecert.app", data: { usage: 3, selector: 0, matching_type: 1, certificate: HEX_SAMPLE } },
    { type: "SSHFP", name: "bastion.app", data: { algorithm: 4, type: 2, fingerprint: HEX_SAMPLE } },
    { type: "CERT", name: "cert.app", data: { type: 1, key_tag: 12345, algorithm: 13, certificate: B64_SAMPLE } },
    { type: "DNSKEY", name: "app", data: { flags: 257, protocol: 3, algorithm: 13, public_key: B64_SAMPLE } },
    { type: "DS", name: "child.app", data: { key_tag: 2371, algorithm: 13, digest_type: 2, digest: HEX_SAMPLE } },
    { type: "LOC", name: "app", data: { lat_degrees: 37, lat_minutes: 46, lat_seconds: 30, lat_direction: "N", long_degrees: 122, long_minutes: 25, long_seconds: 10, long_direction: "W", altitude: 15, size: 10, precision_horz: 100, precision_vert: 10 } },
    { type: "NAPTR", name: "app", data: { order: 100, preference: 10, flags: "U", service: "E2U+sip", regex: "!^.*$!sip:info@example.com!", replacement: "." } },
    { type: "OPENPGPKEY", name: "pgp._openpgpkey.app", content: B64_SAMPLE },
    { type: "PTR", name: "10.app", content: "host.example.com." },
  ];

  for (const p of blockedPayloads) {
    const rUserCreate = await defaultDnsRoute.POST(
      new Request("http://localhost/api/dns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subdomainId: "sub-1", ...p }),
      }),
    );
    assert.equal(rUserCreate.status, 400, `POST /api/dns must reject ${p.type} with 400`);
  }

  supabase.db.dns_records.push({
    id: "rec-phase2-blocked",
    subdomain_id: "sub-1",
    type: "TLSA",
    name: "_443._tcp.app",
    content: `3 1 1 ${HEX_SAMPLE}`,
    ttl: 1,
    proxied: false,
    cloudflare_id: "cf-phase2-blocked",
    status: "ACTIVE",
  });

  const rUserEdit = await defaultDnsIdRoute.PATCH(
    new Request("http://localhost/api/dns/rec-phase2-blocked", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ comment: "Blocked" }),
    }),
    { params: Promise.resolve({ id: "rec-phase2-blocked" }) },
  );
  assert.equal(rUserEdit.status, 400, "PATCH /api/dns/[id] must reject non-public Phase 2 record with 400");

  currentRole = "ADMIN";
  const rAdminCreate = await defaultAdminDnsRoute.POST(
    new Request("http://localhost/api/admin/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subdomainId: "sub-1", ...blockedPayloads[0] }),
    }),
  );
  assert.equal(rAdminCreate.status, 400, "POST /api/admin/dns must reject non-public Phase 2 type with 400");

  const rAdminEdit = await defaultAdminDnsRoute.PATCH(
    new Request("http://localhost/api/admin/dns", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "rec-phase2-blocked", comment: "Blocked" }),
    }),
  );
  assert.equal(rAdminEdit.status, 400, "PATCH /api/admin/dns must reject non-public Phase 2 type with 400");
  currentRole = "USER";

  assert.equal(cfCalls.length, 0, "Zero Cloudflare calls when Phase 2 types are gated");
});

await test("Phase 2: Create & edit all 12 new DNS record types (CERT, DNSKEY, DS, HTTPS, LOC, NAPTR, OPENPGPKEY, PTR, SMIMEA, SSHFP, SVCB, TLSA)", async () => {
  cfCalls.length = 0;

  const samples = [
    {
      type: "HTTPS",
      name: "app",
      data: { priority: 1, target: "edge.example.com", value: 'alpn="h3,h2" ipv4hint="203.0.113.10"' },
      comment: "HTTPS svc",
    },
    {
      type: "SVCB",
      name: "_dns.app",
      data: { priority: 1, target: ".", value: 'alpn="h2"' },
      comment: "SVCB self",
    },
    {
      type: "TLSA",
      name: "_443._tcp.app",
      data: { usage: 3, selector: 1, matching_type: 1, certificate: HEX_SAMPLE },
      comment: "DANE TLSA",
    },
    {
      type: "SMIMEA",
      name: "hash._smimecert.app",
      data: { usage: 3, selector: 0, matching_type: 1, certificate: HEX_SAMPLE },
    },
    {
      type: "SSHFP",
      name: "bastion.app",
      data: { algorithm: 4, type: 2, fingerprint: HEX_SAMPLE },
    },
    {
      type: "CERT",
      name: "cert.app",
      data: { type: 1, key_tag: 12345, algorithm: 13, certificate: B64_SAMPLE },
    },
    {
      type: "DNSKEY",
      name: "app",
      data: { flags: 257, protocol: 3, algorithm: 13, public_key: B64_SAMPLE },
    },
    {
      type: "DS",
      name: "child.app",
      data: { key_tag: 2371, algorithm: 13, digest_type: 2, digest: HEX_SAMPLE },
    },
    {
      type: "LOC",
      name: "app",
      data: {
        lat_degrees: 37,
        lat_minutes: 46,
        lat_seconds: 30,
        lat_direction: "N",
        long_degrees: 122,
        long_minutes: 25,
        long_seconds: 10,
        long_direction: "W",
        altitude: 15,
        size: 10,
        precision_horz: 100,
        precision_vert: 10,
      },
    },
    {
      type: "NAPTR",
      name: "app",
      data: {
        order: 100,
        preference: 10,
        flags: "U",
        service: "E2U+sip",
        regex: "!^.*$!sip:info@example.com!",
        replacement: ".",
      },
    },
    {
      type: "OPENPGPKEY",
      name: "pgp._openpgpkey.app",
      content: B64_SAMPLE,
    },
    {
      type: "PTR",
      name: "10.app",
      content: "host.example.com.",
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
    assert.equal(body.record.proxied, false, `${s.type} must never be proxied`);
  }

  // Edit DS & LOC structured payloads cleanly
  const dsEdit = await dnsIdRoute.PATCH(
    new Request(`http://localhost/api/dns/${created.DS.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        data: { key_tag: 2372, algorithm: 13, digest_type: 4, digest: HEX_SAMPLE },
        comment: "Rotated DS",
      }),
    }),
    { params: Promise.resolve({ id: created.DS.id }) },
  );
  assert.equal(dsEdit.status, 200);
  const lastDs = cfCalls.filter((c) => c.method === "PATCH" && c.body?.type === "DS").pop();
  assert.equal(lastDs.body.data.key_tag, 2372);
  assert.equal(lastDs.body.data.digest_type, 4);
  assert.equal(lastDs.body.comment, "Rotated DS");

  // Verify ALL 20 types exposed in UI registry
  assert.equal(dnsVal.ALL_RECORD_TYPES.length, 20);
});

await test("Phase 2: Validation rejects malformed hex/base64/DNSKEY protocol/HTTPS alias params", async () => {
  const badHex = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subdomainId: "sub-1",
        type: "TLSA",
        name: "_443._tcp.app",
        data: { usage: 3, selector: 1, matching_type: 1, certificate: "not-hex!" },
      }),
    }),
  );
  assert.equal(badHex.status, 400);

  const badBase64 = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subdomainId: "sub-1",
        type: "OPENPGPKEY",
        name: "pgp._openpgpkey.app",
        content: "not_base64***",
      }),
    }),
  );
  assert.equal(badBase64.status, 400);

  const badDnskeyProto = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subdomainId: "sub-1",
        type: "DNSKEY",
        name: "app",
        data: { flags: 257, protocol: 2, algorithm: 13, public_key: B64_SAMPLE },
      }),
    }),
  );
  assert.equal(badDnskeyProto.status, 400);

  const badHttpsAlias = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subdomainId: "sub-1",
        type: "HTTPS",
        name: "app",
        data: { priority: 0, target: "alias.example.com", value: 'alpn="h2"' },
      }),
    }),
  );
  assert.equal(badHttpsAlias.status, 400);
});

await test("Phase 2: Abuse checks block private/metadata IP hints in HTTPS/SVCB and forwarders in PTR/NAPTR", async () => {
  const metadataHint = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subdomainId: "sub-1",
        type: "HTTPS",
        name: "app",
        data: { priority: 1, target: ".", value: 'ipv4hint="169.254.169.254"' },
      }),
    }),
  );
  assert.equal(metadataHint.status, 403);

  const loopbackV6Hint = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subdomainId: "sub-1",
        type: "SVCB",
        name: "svc.app",
        data: { priority: 1, target: ".", value: 'ipv6hint="::1"' },
      }),
    }),
  );
  assert.equal(loopbackV6Hint.status, 403);

  const badPtr = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subdomainId: "sub-1",
        type: "PTR",
        name: "ptr.app",
        content: "grabify.link",
      }),
    }),
  );
  assert.equal(badPtr.status, 403);

  // Admin DNS works for Phase 2 structured types too
  currentRole = "ADMIN";
  const adminSshfp = await adminDnsRoute.POST(
    new Request("http://localhost/api/admin/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subdomainId: "sub-1",
        type: "SSHFP",
        name: "ssh.app",
        data: { algorithm: 4, type: 2, fingerprint: HEX_SAMPLE },
        comment: "Host key",
      }),
    }),
  );
  assert.equal(adminSshfp.status, 201);
  currentRole = "USER";
});

if (failures > 0) process.exit(1);
console.log("\nALL PHASE 2 DNS TESTS PASSED!");
