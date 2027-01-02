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

function createFkEnforcingSupabase(seed, options = {}) {
  const db = {
    users: [...(seed.users || [])],
    root_domains: [...(seed.root_domains || [])],
    subdomains: [...(seed.subdomains || [])],
    dns_records: [...(seed.dns_records || [])],
    activities: [...(seed.activities || [])],
    certificates: [...(seed.certificates || [])],
    custom_domains: [...(seed.custom_domains || [])],
    acme_certificates: [...(seed.acme_certificates || [])],
    uptime_monitors: [...(seed.uptime_monitors || [])],
    subdomain_chunks: [...(seed.subdomain_chunks || [])],
    kyc_verifications: [...(seed.kyc_verifications || [])],
    user_agreements: [...(seed.user_agreements || [])],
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
      rangeSlice: null,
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
        if (f.op === "gte" && !(val >= f.val)) return false;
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
      gte(col, val) {
        state.filters.push({ op: "gte", col, val });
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
        const toRemove = rows.filter(matches);
        // Simulate real Postgres ON DELETE NO ACTION foreign keys on subdomains!
        if (table === "subdomains") {
          if (options.forceSubdomainDeleteError) {
            return {
              data: null,
              error: { code: "23503", message: options.forceSubdomainDeleteError },
            };
          }
          for (const sub of toRemove) {
            const actBlock = db.activities.some((a) => a.subdomain_id === sub.id);
            if (actBlock) {
              return {
                data: null,
                error: {
                  code: "23503",
                  message:
                    'update or delete on table "subdomains" violates foreign key constraint "activities_subdomain_id_fkey" on table "activities"',
                },
              };
            }
            const certBlock = db.certificates.some((c) => c.subdomain_id === sub.id);
            if (certBlock) {
              return {
                data: null,
                error: {
                  code: "23503",
                  message:
                    'update or delete on table "subdomains" violates foreign key constraint "certificates_subdomain_id_fkey" on table "certificates"',
                },
              };
            }
            const dnsBlock = db.dns_records.some((d) => d.subdomain_id === sub.id);
            if (dnsBlock) {
              return {
                data: null,
                error: {
                  code: "23503",
                  message:
                    'update or delete on table "subdomains" violates foreign key constraint "dns_records_subdomain_id_fkey" on table "dns_records"',
                },
              };
            }
          }
        }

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
      if (state.rangeSlice) {
        matched = matched.slice(state.rangeSlice[0], state.rangeSlice[1] + 1);
      }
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
    { id: "user-verified", email: "verified@example.com", role: "USER", is_banned: false, created_at: "2026-01-01T00:00:00Z" },
    { id: "user-unverified", email: "unverified@example.com", role: "USER", is_banned: false, created_at: "2026-01-01T00:00:00Z" },
    { id: "admin-1", email: "admin@example.com", role: "ADMIN", is_banned: false, created_at: "2026-01-01T00:00:00Z" },
  ],
  root_domains: [{ id: "rd-1", domain: "m2hio.in", zone_id: "zone-1", is_active: true }],
  kyc_verifications: [
    {
      id: "kyc-1",
      user_id: "user-verified",
      full_name: "Verified User",
      verification_status: "verified",
    },
  ],
  app_settings: [{ key: "requireKyc", value: "true" }],
  subdomains: [
    {
      id: "sub-active",
      user_id: "user-verified",
      name: "alpha",
      domain: "m2hio.in",
      full_domain: "alpha.m2hio.in",
      type: "CNAME",
      target: "app.example.com",
      status: "ACTIVE",
      dns_mode: "STANDARD",
      proxied: true,
      cloudflare_id: "cf-sub-active",
    },
    {
      id: "sub-bulk",
      user_id: "user-verified",
      name: "bravo",
      domain: "m2hio.in",
      full_domain: "bravo.m2hio.in",
      type: "A",
      target: "203.0.113.10",
      status: "ACTIVE",
      dns_mode: "STANDARD",
      proxied: false,
      cloudflare_id: "cf-sub-bulk",
    },
    {
      id: "sub-suspended",
      user_id: "user-verified",
      name: "locked",
      domain: "m2hio.in",
      full_domain: "locked.m2hio.in",
      type: "A",
      target: "203.0.113.99",
      status: "SUSPENDED",
      dns_mode: "STANDARD",
      proxied: false,
      cloudflare_id: "cf-sub-locked",
    },
  ],
  dns_records: [
    {
      id: "rec-proxied-badttl",
      subdomain_id: "sub-active",
      type: "A",
      name: "alpha",
      content: "203.0.113.10",
      ttl: 86400,
      priority: null,
      proxied: true,
      status: "ACTIVE",
      cloudflare_id: "cf-rec-1",
    },
    {
      id: "rec-missing-cf",
      subdomain_id: "sub-active",
      type: "CNAME",
      name: "api.alpha",
      content: "origin.example.com",
      ttl: 1,
      priority: null,
      proxied: false,
      status: "ACTIVE",
      cloudflare_id: "cf-gone-81044",
    },
    {
      id: "rec-srv-1",
      subdomain_id: "sub-active",
      type: "SRV",
      name: "_sip._tcp.alpha",
      content: "10 5 5060 sip.example.com",
      ttl: 300,
      priority: 10,
      proxied: false,
      status: "ACTIVE",
      cloudflare_id: "cf-srv-1",
    },
    {
      id: "rec-bulk-child",
      subdomain_id: "sub-bulk",
      type: "A",
      name: "bravo",
      content: "203.0.113.10",
      ttl: 1,
      priority: null,
      proxied: false,
      status: "ACTIVE",
      cloudflare_id: "cf-bulk-rec",
    },
  ],
  activities: [
    { id: "act-1", user_id: "user-verified", subdomain_id: "sub-active", type: "DNS_CREATED", description: "test" },
    { id: "act-2", user_id: "user-verified", subdomain_id: "sub-bulk", type: "DNS_CREATED", description: "bulk" },
  ],
  certificates: [
    { id: "cert-1", cert_id: "C-1", owner_name: "Verified", subdomain_id: "sub-active", subdomain_name: "alpha", domain: "m2hio.in", full_domain: "alpha.m2hio.in", status: "ACTIVE", dns_mode: "STANDARD", signature: "sig", issued_at: "2026-01-01T00:00:00Z" },
  ],
};

let currentUserId = "user-verified";
let currentRole = "USER";
const cfRequests = [];

const supabase = createFkEnforcingSupabase(seed);

const loader = createTsLoader({
  "next/server": { NextRequest: Request, NextResponse: MockNextResponse },
  "next-auth": {
    getServerSession: async () =>
      currentUserId ? { user: { id: currentUserId, role: currentRole, email: "test@example.com" } } : null,
  },
  "@/lib/auth": { authOptions: {} },
  "@/lib/supabase": { supabase, supabaseService: supabase },
  "@/lib/admin-auth-guard": {
    requireAdmin: async () =>
      currentRole === "ADMIN"
        ? { allowed: true, userId: currentUserId }
        : { allowed: false, response: MockNextResponse.json({ error: "Forbidden" }, { status: 403 }) },
  },
  "@/lib/rate-limit": {
    applyRateLimit: async () => ({ allowed: true, headers: {} }),
    getTrustedClientIp: () => "203.0.113.5",
  },
  "@/lib/notifications": { notify: async () => {} },
  "@/lib/abuse-llm": { classifyAbuse: async () => ({ isAbusive: false, confidence: "low" }) },
  "@/lib/subscription": {
    getEffectiveUserPlan: async () => ({
      plan: {
        id: "SILVER",
        name: "Silver",
        maxSubdomains: 30,
        maxDnsRecords: 500,
        allowAcme: true,
        maxAcmeCertificates: 5,
      },
    }),
    checkPlanFeature: async () => ({ ok: true }),
  },
});

const dnsVal = loader.loadTs("@/lib/dns-validation");

// Mock global fetch for Cloudflare API calls inside real src/lib/cloudflare.ts!
globalThis.fetch = async (url, init = {}) => {
  const urlStr = String(url);
  if (urlStr.startsWith("https://api.cloudflare.com/client/v4/")) {
    const body = init.body ? JSON.parse(init.body) : null;
    cfRequests.push({ url: urlStr, method: init.method || "GET", body });

    if ((!init.method || init.method === "GET") && urlStr.includes("/dns_records")) {
      return new Response(JSON.stringify({ success: true, errors: [], messages: [], result: [] }), { status: 200 });
    }
    if (init.method === "PATCH" && urlStr.includes("cf-gone-81044")) {
      return new Response(
        JSON.stringify({ success: false, errors: [{ code: 81044, message: "Record does not exist." }], messages: [], result: null }),
        { status: 404 },
      );
    }
    // Enforce real Cloudflare constraint: proxied=true requires ttl=1!
    if (body && body.proxied === true && body.ttl !== 1) {
      return new Response(
        JSON.stringify({ success: false, errors: [{ code: 1004, message: "TTL for proxied records must be automatic (1)" }], messages: [], result: null }),
        { status: 400 },
      );
    }
    // Enforce real Cloudflare TXT <= 255 byte per string constraint!
    if (body && body.type === "TXT") {
      if (typeof body.content !== "string") {
        return new Response(JSON.stringify({ success: false, errors: [{ code: 1004, message: "TXT content required" }], messages: [], result: null }), { status: 400 });
      }
      const segments = dnsVal.parseQuotedTxtSegments(body.content);
      if (segments) {
        for (const seg of segments) {
          if (Buffer.byteLength(seg, "utf-8") > 255) {
            return new Response(JSON.stringify({ success: false, errors: [{ code: 1004, message: "TXT segment exceeds 255 bytes" }], messages: [], result: null }), { status: 400 });
          }
        }
      } else if (Buffer.byteLength(body.content, "utf-8") > 255) {
        return new Response(JSON.stringify({ success: false, errors: [{ code: 1004, message: "Content for TXT record exceeds 255 bytes" }], messages: [], result: null }), { status: 400 });
      }
    }
    // Enforce Cloudflare structured data rule for SRV / CAA!
    if (body && (body.type === "SRV" || body.type === "CAA")) {
      if (!body.data || body.content !== undefined) {
        return new Response(
          JSON.stringify({ success: false, errors: [{ code: 1004, message: `${body.type} requires structured data object without content` }], messages: [], result: null }),
          { status: 400 },
        );
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        errors: [],
        messages: [],
        result: { id: `cf-${cfRequests.length}` },
      }),
      { status: 200 },
    );
  }
  throw new Error(`Unexpected external fetch: ${urlStr}`);
};

process.env.CLOUDFLARE_API_TOKEN = "cf-test-token";
process.env.CLOUDFLARE_ZONE_ID = "zone-1";

const dnsRoute = loader.loadTs("@/app/api/dns/route");
const dnsIdRoute = loader.loadTs("@/app/api/dns/[id]/route");
const subRoute = loader.loadTs("@/app/api/subdomains/route");
const subIdRoute = loader.loadTs("@/app/api/subdomains/[id]/route");
const bulkDeleteRoute = loader.loadTs("@/app/api/subdomains/bulk-delete/route");
const adminDnsRoute = loader.loadTs("@/app/api/admin/dns/route");
const kycRoute = loader.loadTs("@/app/api/user/kyc/route");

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

await test("1. KYC verified user skips POST /api/user/kyc in wizard & unverified user still requires KYC", async () => {
  currentUserId = "user-verified";
  // Posting KYC when verified returns 409 as before
  const kycRes = await kycRoute.POST(
    new Request("http://localhost/api/user/kyc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: "V", dateOfBirth: "2000-01-01", address: "Addr", phone: "123", purpose: "Project" }),
    }),
  );
  assert.equal(kycRes.status, 409);

  // Verified user creating subdomain without posting KYC succeeds
  const subRes = await subRoute.POST(
    new Request("http://localhost/api/subdomains", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "verified-site",
        domain: "m2hio.in",
        type: "CNAME",
        target: "edge_node.example.com.",
        proxied: false,
        dnsMode: "STANDARD",
      }),
    }),
  );
  assert.equal(subRes.status, 201);

  // Unverified user without KYC is blocked with 403
  currentUserId = "user-unverified";
  const unverifiedRes = await subRoute.POST(
    new Request("http://localhost/api/subdomains", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "unverified-site",
        domain: "m2hio.in",
        type: "A",
        target: "203.0.113.20",
        proxied: false,
        dnsMode: "STANDARD",
      }),
    }),
  );
  assert.equal(unverifiedRes.status, 403);
  currentUserId = "user-verified";

  // Verify wizard source skips KYC POST for verified users and fetches /api/user/kyc
  const wizardSrc = fs.readFileSync(path.join(ROOT, "src/app/dashboard/subdomains/new/page.tsx"), "utf8");
  assert.match(wizardSrc, /fetch\(["']\/api\/user\/kyc["']\)/);
  assert.match(wizardSrc, /if\s*\(!kycVerified\)/);
});

await test("2. CNAME/MX underscores & trailing dots + long TXT 255-byte Cloudflare splitting across create/edit/admin", async () => {
  cfRequests.length = 0;
  currentUserId = "user-verified";

  // Create CNAME with underscores + trailing dot
  const cnameRes = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subdomainId: "sub-active",
        type: "CNAME",
        name: "dkim.alpha",
        content: "selector1._domainkey.protection_gw.example.com.",
      }),
    }),
  );
  assert.equal(cnameRes.status, 201, "CNAME with underscore and trailing dot should succeed");
  const createdCname = await cnameRes.json();

  // Edit CNAME to another underscore + trailing dot target
  const editCnameRes = await dnsIdRoute.PATCH(
    new Request(`http://localhost/api/dns/${createdCname.record.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "dkim2.alpha",
        content: "selector2._domainkey.example.com.",
      }),
    }),
    { params: Promise.resolve({ id: createdCname.record.id }) },
  );
  assert.equal(editCnameRes.status, 200);
  const editedCname = await editCnameRes.json();
  assert.equal(editedCname.record.name, "dkim2.alpha");

  // Reject raw IP as CNAME target
  const badCnameRes = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subdomainId: "sub-active", type: "CNAME", name: "bad.alpha", content: "203.0.113.5" }),
    }),
  );
  assert.equal(badCnameRes.status, 400);

  // "@" resolves strictly inside the owned subdomain apex (alpha.example.com), never root domain
  const apexAttempt = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subdomainId: "sub-active", type: "A", name: "@", content: "203.0.113.5" }),
    }),
  );
  assert.equal(apexAttempt.status, 201);
  const apexBody = await apexAttempt.json();
  assert.equal(apexBody.record.name, "alpha");

  // Direct root domain and sibling writes must still be rejected with 403
  const rootAttempt = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subdomainId: "sub-active", type: "A", name: "m2hio.in", content: "203.0.113.5" }),
    }),
  );
  assert.equal(rootAttempt.status, 403);

  const siblingAttempt = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subdomainId: "sub-active", type: "A", name: "bravo.m2hio.in", content: "203.0.113.5" }),
    }),
  );
  assert.equal(siblingAttempt.status, 403);

  // Long TXT (>255 bytes) create & edit & admin create -> split into <=255-byte quoted chunks for Cloudflare
  const longTxt = `v=DKIM1; k=rsa; p=${"A".repeat(320)}é${"B".repeat(220)}`;
  const txtRes = await dnsRoute.POST(
    new Request("http://localhost/api/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subdomainId: "sub-active",
        type: "TXT",
        name: "selector1._domainkey.alpha",
        content: longTxt,
      }),
    }),
  );
  assert.equal(txtRes.status, 201);
  const cfTxtReq = cfRequests.find((r) => r.method === "POST" && r.body?.type === "TXT");
  assert.ok(cfTxtReq, "Cloudflare POST for TXT recorded");
  const segs = dnsVal.parseQuotedTxtSegments(cfTxtReq.body.content);
  assert.ok(segs && segs.length >= 3, "Long TXT split into multiple quoted strings");
  for (const s of segs) {
    assert.ok(Buffer.byteLength(s, "utf-8") <= 255, "Every TXT chunk must be <= 255 bytes");
  }

  // Admin DNS uses the exact same validation & TXT splitting
  currentRole = "ADMIN";
  const adminMxRes = await adminDnsRoute.POST(
    new Request("http://localhost/api/admin/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subdomainId: "sub-active",
        type: "MX",
        name: "mail.alpha",
        content: "mx_1.mail.example.com.",
        priority: 10,
      }),
    }),
  );
  assert.equal(adminMxRes.status, 201);
  const adminBadRes = await adminDnsRoute.POST(
    new Request("http://localhost/api/admin/dns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subdomainId: "sub-active", type: "CNAME", name: "bad.alpha", content: "203.0.113.1" }),
    }),
  );
  assert.equal(adminBadRes.status, 400);
  currentRole = "USER";
});

await test("3. Reproduce & fix: editing proxied record with stale TTL, SRV data payload, and missing CF record", async () => {
  currentUserId = "user-verified";

  // 3a. Proxied record in DB with ttl: 86400 -> must clamp to ttl: 1 when calling Cloudflare & save cleanly
  const editProxied = await dnsIdRoute.PATCH(
    new Request("http://localhost/api/dns/rec-proxied-badttl", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "203.0.113.25", ttl: 86400, proxied: true }),
    }),
    { params: Promise.resolve({ id: "rec-proxied-badttl" }) },
  );
  assert.equal(editProxied.status, 200, "Editing proxied record with non-1 TTL must force ttl=1");
  const editedProxiedBody = await editProxied.json();
  assert.equal(editedProxiedBody.record.ttl, 1);

  // 3b. Editing SRV sends Cloudflare structured `data` object (and updates name)
  const editSrv = await dnsIdRoute.PATCH(
    new Request("http://localhost/api/dns/rec-srv-1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "SRV",
        name: "_sips._tcp.alpha",
        content: "5 20 5061 sip2.example.com.",
        priority: 5,
        ttl: 300,
      }),
    }),
    { params: Promise.resolve({ id: "rec-srv-1" }) },
  );
  assert.equal(editSrv.status, 200);
  const srvReq = cfRequests.filter((r) => r.body?.type === "SRV").pop();
  assert.deepEqual(srvReq.body.data, { priority: 5, weight: 20, port: 5061, target: "sip2.example.com." });
  assert.equal(srvReq.body.content, undefined);

  // 3c. Reject changing record type when editing
  const changeTypeRes = await dnsIdRoute.PATCH(
    new Request("http://localhost/api/dns/rec-proxied-badttl", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "CNAME", content: "other.example.com" }),
    }),
    { params: Promise.resolve({ id: "rec-proxied-badttl" }) },
  );
  assert.equal(changeTypeRes.status, 400);

  // 3d. Editing record whose cloudflare_id returns 81044 ("Record does not exist") heals via recreate
  const healRes = await dnsIdRoute.PATCH(
    new Request("http://localhost/api/dns/rec-missing-cf", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "new-origin.example.com" }),
    }),
    { params: Promise.resolve({ id: "rec-missing-cf" }) },
  );
  assert.equal(healRes.status, 200);
  const healed = await healRes.json();
  assert.notEqual(healed.record.cloudflareId, "cf-gone-81044");
});

await test("4. Reproduce & fix: deleting existing non-suspended subdomain with activities/certificates FK constraints", async () => {
  currentUserId = "user-verified";

  // sub-active has activities(act-1), certificates(cert-1), and dns_records pointing to it with ON DELETE NO ACTION!
  const delRes = await subIdRoute.DELETE(
    new Request("http://localhost/api/subdomains/sub-active", { method: "DELETE" }),
    { params: Promise.resolve({ id: "sub-active" }) },
  );
  assert.equal(delRes.status, 200, "Deleting non-suspended subdomain with activities/certificates FK must succeed");
  assert.equal(supabase.db.subdomains.some((s) => s.id === "sub-active"), false, "Subdomain row must actually be deleted");
  assert.equal(supabase.db.activities.find((a) => a.id === "act-1").subdomain_id, null, "Activity log preserved with null subdomain_id");
  assert.equal(supabase.db.certificates.some((c) => c.subdomain_id === "sub-active"), false, "Certificate references cleaned");

  // Bulk delete also clears activities FK and deletes subdomain cleanly
  const bulkRes = await bulkDeleteRoute.POST(
    new Request("http://localhost/api/subdomains/bulk-delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: ["sub-bulk"] }),
    }),
  );
  assert.equal(bulkRes.status, 200);
  assert.equal(supabase.db.subdomains.some((s) => s.id === "sub-bulk"), false);

  // Suspended subdomain STILL cannot be deleted (403)
  const suspDel = await subIdRoute.DELETE(
    new Request("http://localhost/api/subdomains/sub-suspended", { method: "DELETE" }),
    { params: Promise.resolve({ id: "sub-suspended" }) },
  );
  assert.equal(suspDel.status, 403);
  assert.equal(supabase.db.subdomains.some((s) => s.id === "sub-suspended"), true);
});

await test("5. Real error surfaced when DB subdomain delete fails & UI files parse server error JSON", async () => {
  const errSb = createFkEnforcingSupabase(
    {
      ...seed,
      subdomains: [{ id: "sub-err", user_id: "user-verified", name: "err", domain: "m2hio.in", status: "ACTIVE", dns_records: [] }],
      activities: [],
      certificates: [],
      dns_records: [],
    },
    { forceSubdomainDeleteError: "custom_fk_violation on subdomains" },
  );
  const errLoader = createTsLoader({
    "next/server": { NextRequest: Request, NextResponse: MockNextResponse },
    "next-auth": { getServerSession: async () => ({ user: { id: "user-verified" } }) },
    "@/lib/auth": { authOptions: {} },
    "@/lib/supabase": { supabase: errSb, supabaseService: errSb },
    "@/lib/cloudflare": { deleteDnsRecord: async () => ({}), findZoneIdByDomain: async () => "zone-1" },
  });
  const errSubIdRoute = errLoader.loadTs("@/app/api/subdomains/[id]/route");
  const errRes = await errSubIdRoute.DELETE(
    new Request("http://localhost/api/subdomains/sub-err", { method: "DELETE" }),
    { params: Promise.resolve({ id: "sub-err" }) },
  );
  assert.equal(errRes.status, 500);
  const errBody = await errRes.json();
  assert.match(errBody.error, /custom_fk_violation/);

  // Confirm UI components parse server error JSON instead of throwing static strings
  const subDetailSrc = fs.readFileSync(path.join(ROOT, "src/app/dashboard/subdomains/[id]/page.tsx"), "utf8");
  assert.match(subDetailSrc, /data\.error \|\| `Failed to delete subdomain/);
  const rowSrc = fs.readFileSync(path.join(ROOT, "src/components/dns/dns-record-row.tsx"), "utf8");
  assert.match(rowSrc, /data\.error \|\| `Failed to delete record/);
});

if (failures > 0) {
  process.exit(1);
}
console.log("\nALL PART 1 BUG TESTS PASSED!");
