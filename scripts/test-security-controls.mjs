import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const ROOT = process.cwd();

function createTsLoader(mocks = {}) {
  const cache = new Map();

  function resolveModulePath(request, fromDir) {
    if (mocks[request]) return { mock: mocks[request] };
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
  constructor(input, init) {
    super(input, init);
    this.nextUrl = new URL(String(input));
  }
}

function createMemSupabase(seed) {
  const db = structuredClone(seed);
  let seq = 1;

  function applyFilters(rows, filters, orders) {
    let out = rows.filter((row) =>
      filters.every((f) => {
        if (f.type === "eq") {
          if (f.col === "subdomains.user_id") {
            const ownerSubs = new Set(
              (db.subdomains || []).filter((s) => s.user_id === f.val).map((s) => s.id),
            );
            return ownerSubs.has(row.subdomain_id);
          }
          return row[f.col] === f.val;
        }
        if (f.type === "neq") return row[f.col] !== f.val;
        if (f.type === "in") return Array.isArray(f.val) && f.val.includes(row[f.col]);
        if (f.type === "is") return f.val === null ? row[f.col] == null : row[f.col] === f.val;
        if (f.type === "lt") return row[f.col] != null && String(row[f.col]) < String(f.val);
        if (f.type === "gte") return row[f.col] != null && String(row[f.col]) >= String(f.val);
        return true;
      }),
    );

    if (orders.length > 0) {
      const [{ col, ascending }] = orders;
      out = [...out].sort((a, b) =>
        ascending
          ? String(a[col] ?? "").localeCompare(String(b[col] ?? ""))
          : String(b[col] ?? "").localeCompare(String(a[col] ?? "")),
      );
    }
    return out;
  }

  function joinRow(table, row, selectSpec) {
    const copy = { ...row };
    if (typeof selectSpec === "string" && selectSpec.includes("subdomains") && row.subdomain_id) {
      copy.subdomains = (db.subdomains || []).find((s) => s.id === row.subdomain_id) || null;
    }
    if (typeof selectSpec === "string" && selectSpec.includes("dns_records") && table === "subdomains") {
      copy.dns_records = (db.dns_records || []).filter((d) => d.subdomain_id === row.id);
    }
    return copy;
  }

  function makeQuery(table) {
    const filters = [];
    const orders = [];
    let op = "select";
    let selectSpec = "*";
    let countMode = false;
    let headMode = false;
    let singleMode = null;
    let pendingInsert = null;
    let pendingUpdate = null;
    let limitCount = null;

    const exec = async () => {
      const rows = db[table] || (db[table] = []);
      if (op === "insert") {
        const items = Array.isArray(pendingInsert) ? pendingInsert : [pendingInsert];
        const created = items.map((item) => {
          const rec = {
            id: item.id || `${table}_${seq++}`,
            created_at: item.created_at || new Date().toISOString(),
            updated_at: item.updated_at || new Date().toISOString(),
            ...item,
          };
          rows.push(rec);
          return rec;
        });
        if (singleMode === "single" || singleMode === "maybeSingle") {
          return { data: created[0] || null, error: null };
        }
        return { data: created, error: null };
      }

      if (op === "update") {
        const matched = applyFilters(rows, filters, orders);
        for (const row of matched) Object.assign(row, pendingUpdate);
        if (singleMode === "single") {
          return { data: matched[0] || null, error: matched[0] ? null : { message: "Not found" } };
        }
        if (singleMode === "maybeSingle") {
          return { data: matched[0] || null, error: null };
        }
        return { data: matched, error: null };
      }

      if (op === "delete") {
        const matched = applyFilters(rows, filters, orders);
        const ids = new Set(matched.map((m) => m.id));
        db[table] = rows.filter((r) => !ids.has(r.id));
        return { data: matched, error: null };
      }

      let matched = applyFilters(rows, filters, orders).map((r) => joinRow(table, r, selectSpec));
      const total = matched.length;
      if (limitCount != null) matched = matched.slice(0, limitCount);
      if (singleMode === "single") {
        return { data: matched[0] || null, error: matched[0] ? null : { message: "Not found" } };
      }
      if (singleMode === "maybeSingle") {
        return { data: matched[0] || null, error: null };
      }
      return {
        data: headMode ? null : matched,
        count: countMode ? total : undefined,
        error: null,
      };
    };

    const q = {
      select(cols = "*", opts = {}) {
        selectSpec = cols;
        if (opts?.count) countMode = true;
        if (opts?.head) headMode = true;
        return q;
      },
      insert(payload) { op = "insert"; pendingInsert = payload; return q; },
      update(payload) { op = "update"; pendingUpdate = payload; return q; },
      delete() { op = "delete"; return q; },
      upsert(payload) { op = "insert"; pendingInsert = payload; return q; },
      eq(col, val) { filters.push({ type: "eq", col, val }); return q; },
      neq(col, val) { filters.push({ type: "neq", col, val }); return q; },
      in(col, val) { filters.push({ type: "in", col, val }); return q; },
      is(col, val) { filters.push({ type: "is", col, val }); return q; },
      lt(col, val) { filters.push({ type: "lt", col, val }); return q; },
      gte(col, val) { filters.push({ type: "gte", col, val }); return q; },
      order(col, opts) { orders.push({ col, ascending: opts?.ascending !== false }); return q; },
      limit(n) { limitCount = n; return q; },
      single() { singleMode = "single"; return exec(); },
      maybeSingle() { singleMode = "maybeSingle"; return exec(); },
      then(res, rej) { return exec().then(res, rej); },
    };
    return q;
  }

  return {
    db,
    client: {
      from: (table) => makeQuery(table),
      functions: { invoke: async () => ({ data: null, error: null }) },
    },
  };
}

async function main() {
  console.log("5) Running Local Security Audit Regression Suite (Checks 1-8)...");

  const mem = createMemSupabase({
    users: [
      { id: "u_alice", name: "Alice", email: "alice@test.local", role: "USER", plan: "GOLD", is_banned: false },
      { id: "u_bob", name: "Bob", email: "bob@test.local", role: "USER", plan: "GOLD", is_banned: false },
      { id: "u_phone", name: "Phone", email: "phone_919999999999@subdns.m2hio.in", role: "USER", plan: "BRONZE", is_banned: false },
      { id: "u_admin", name: "Admin", email: "admin@test.local", role: "ADMIN", plan: "GOLD", is_banned: false },
      { id: "u_admin2", name: "Admin2", email: "admin2@test.local", role: "ADMIN", plan: "GOLD", is_banned: false },
      { id: "u_super", name: "Super", email: "super@test.local", role: "SUPER_ADMIN", plan: "GOLD", is_banned: false },
    ],
    subdomains: [
      { id: "sub_alice", user_id: "u_alice", name: "alice", domain: "m2hio.in", full_domain: "alice.m2hio.in", status: "ACTIVE" },
    ],
    dns_records: [
      { id: "dns_alice", subdomain_id: "sub_alice", type: "A", name: "alice", content: "93.184.216.34", cloudflare_id: "cf_1" },
    ],
    webhooks: [
      { id: "wh_alice", user_id: "u_alice", url: "https://example.com/hook", events: ["subdomain.created"], is_active: true },
    ],
    uptime_monitors: [
      { id: "up_alice", user_id: "u_alice", subdomain_id: "sub_alice", label: "Web", url: "https://example.com", is_active: true },
    ],
    api_keys: [
      { id: "key_alice", user_id: "u_alice", name: "Alice Key", key: "subdns_sdns_alice_key" },
    ],
    support_tickets: [
      {
        id: "t_guest_victim",
        ticket_number: "SDNS-9001",
        user_id: null,
        contact_name: "Victim",
        contact_email: "victim@company.local",
        subject: "Private billing doc",
        category: "BILLING",
        priority: "NORMAL",
        status: "OPEN",
        last_message_at: new Date().toISOString(),
      },
      {
        id: "t_alice",
        ticket_number: "SDNS-9002",
        user_id: "u_alice",
        contact_name: "Alice",
        contact_email: "alice@test.local",
        subject: "Alice ticket",
        category: "GENERAL",
        priority: "NORMAL",
        status: "OPEN",
        last_message_at: new Date().toISOString(),
      },
    ],
    support_attachments: [
      {
        id: "att_alice",
        ticket_id: "t_alice",
        file_name: "secret.txt",
        mime_type: "text/plain",
        file_size: 10,
        content_base64: Buffer.from("top-secret").toString("base64"),
      },
    ],
    subscriptions: [
      {
        id: "ord_row_1",
        order_id: "ORD-TEST-1",
        user_id: "u_bob",
        plan: "GOLD",
        order_amount: 149,
        status: "PENDING",
        created_at: new Date().toISOString(),
      },
    ],
    password_reset_tokens: [
      {
        id: "prt_1",
        token: "a".repeat(64),
        user_id: "u_alice",
        used: false,
        expires_at: new Date(Date.now() + 3600_000).toISOString(),
      },
    ],
    certificates: [
      {
        id: "cert_row_1",
        cert_id: "CERT-FORGE-1",
        owner_name: "Attacker",
        owner_email: "atk@test.local",
        subdomain_id: "sub_alice",
        subdomain_name: "alice",
        domain: "m2hio.in",
        full_domain: "alice.m2hio.in",
        target: "1.2.3.4",
        status: "ACTIVE",
        dns_mode: "STANDARD",
        issued_at: "2026-12-31T00:00:00.000Z",
        signature: "", // filled below with old default key!
      },
    ],
  });

  // Compute forged signature with old hardcoded "subdns-default-key"
  const forgePayload = JSON.stringify({
    subdomain: "alice",
    domain: "m2hio.in",
    fullDomain: "alice.m2hio.in",
    target: "1.2.3.4",
    status: "ACTIVE",
    dnsMode: "STANDARD",
    ownerId: "sub_alice",
    issuedAt: "2026-12-31T00:00:00.000Z",
    issuer: "SubDNS",
  });
  mem.db.certificates[0].signature = crypto
    .createHmac("sha256", "subdns-default-key")
    .update(forgePayload)
    .digest("hex");

  let sessionUser = { id: "u_bob", role: "USER" };

  process.env.CASHFREE_SECRET_KEY_TEST = "cf_test_secret_12345";
  process.env.NEXTAUTH_SECRET = "real_test_nextauth_secret";

  const baseLoader = createTsLoader({ "server-only": {} });
  const plansBase = baseLoader.loadTs("@/lib/plans");

  const loader = createTsLoader({
    "server-only": {},
    "@/lib/supabase": {
      supabase: mem.client,
      supabaseService: mem.client,
      getSupabaseAnon: () => mem.client,
    },
    "./supabase": {
      supabase: mem.client,
      supabaseService: mem.client,
      getSupabaseAnon: () => mem.client,
    },
    "next-auth": {
      getServerSession: async () => (sessionUser ? { user: sessionUser } : null),
    },
    "@/lib/auth": { authOptions: {} },
    "next/server": { NextRequest: MockNextRequest, NextResponse: MockNextResponse },
    "@/lib/cloudflare": {
      checkDnsPropagation: async (domain) => ({ resolved: true, domain, ips: ["93.184.216.34"], cloudflare: false }),
      validateDnsRecord: async () => ({ valid: true }),
      detectDuplicateRecords: async () => false,
      createDnsRecord: async () => ({ result: { id: "cf_new" } }),
      deleteDnsRecord: async () => ({ result: { id: "cf_del" } }),
      listDnsRecords: async () => ({ result: [] }),
      updateDnsRecord: async () => ({}),
    },
    "@/lib/notifications": { notify: async () => {} },
    "./notifications": { notify: async () => {} },
    "@/lib/activity": { logActivity: async () => {} },
    "./activity": { logActivity: async () => {} },
    "@/lib/email": {
      sendPasswordResetEmail: async () => true,
      sendCustomAdminEmail: async () => true,
      sendNotificationEmail: async () => true,
    },
    "@/lib/plans-server": {
      getLivePlan: async (p) => plansBase.PLANS[String(p).toUpperCase()] || plansBase.PLANS.BRONZE,
      getLivePlans: async () => Object.values(plansBase.PLANS),
    },
    "./plans-server": {
      getLivePlan: async (p) => plansBase.PLANS[String(p).toUpperCase()] || plansBase.PLANS.BRONZE,
      getLivePlans: async () => Object.values(plansBase.PLANS),
    },
    "@/lib/settings-store": {
      getSettings: async () => ({ payment_mode: "test", registrationOpen: "true", maxSubdomainLength: "63" }),
    },
    "./settings-store": {
      getSettings: async () => ({ payment_mode: "test", registrationOpen: "true", maxSubdomainLength: "63" }),
    },
    "@/lib/subscription": {
      getEffectiveUserPlan: async () => ({ plan: plansBase.PLANS.GOLD, planId: "GOLD", activeSubscription: null, isPaidActive: true }),
      checkPlanFeature: async () => ({ ok: true, plan: plansBase.PLANS.GOLD, status: 200 }),
    },
  });

  // --- CHECK 1: IDOR ---
  const dnsRoute = loader.loadTs("@/app/api/dns/route");
  const dnsBulkRoute = loader.loadTs("@/app/api/dns/bulk-delete/route");
  const subBulkRoute = loader.loadTs("@/app/api/subdomains/bulk-delete/route");
  const certRoute = loader.loadTs("@/app/api/subdomains/[id]/ownership-certificate/route");
  const webhookTestRoute = loader.loadTs("@/app/api/webhooks/[id]/test/route");
  const uptimeItemRoute = loader.loadTs("@/app/api/uptime/[id]/route");
  const apiKeyItemRoute = loader.loadTs("@/app/api/api-keys/[id]/route");
  const supportTicketsRoute = loader.loadTs("@/app/api/support/tickets/route");
  const supportDetailRoute = loader.loadTs("@/app/api/support/tickets/[id]/route");
  const userProfileRoute = loader.loadTs("@/app/api/user/profile/route");
  const verifyCertRoute = loader.loadTs("@/app/api/verify/route");

  sessionUser = { id: "u_bob", role: "USER" };
  assert.equal((await dnsRoute.POST(new MockNextRequest("http://localhost/api/dns", { method: "POST", body: JSON.stringify({ subdomainId: "sub_alice", type: "A", content: "93.184.216.34" }) }))).status, 404);
  assert.equal((await dnsBulkRoute.POST(new MockNextRequest("http://localhost/api/dns/bulk-delete", { method: "POST", body: JSON.stringify({ ids: ["dns_alice"] }) }))).status, 404);
  assert.equal((await subBulkRoute.POST(new MockNextRequest("http://localhost/api/subdomains/bulk-delete", { method: "POST", body: JSON.stringify({ ids: ["sub_alice"] }) }))).status, 404);
  assert.equal((await certRoute.GET(new MockNextRequest("http://localhost/api/subdomains/sub_alice/ownership-certificate"), { params: Promise.resolve({ id: "sub_alice" }) })).status, 404);
  assert.equal((await webhookTestRoute.POST(new MockNextRequest("http://localhost/api/webhooks/wh_alice/test", { method: "POST" }), { params: Promise.resolve({ id: "wh_alice" }) })).status, 404);
  assert.equal((await uptimeItemRoute.DELETE(new MockNextRequest("http://localhost/api/uptime/up_alice", { method: "DELETE" }), { params: Promise.resolve({ id: "up_alice" }) })).status, 403);
  assert.equal((await apiKeyItemRoute.DELETE(new MockNextRequest("http://localhost/api/api-keys/key_alice", { method: "DELETE" }), { params: Promise.resolve({ id: "key_alice" }) })).status, 404);

  // Verify forged "subdns-default-key" certificate is REJECTED
  const verifyRes = await verifyCertRoute.GET(new MockNextRequest("http://localhost/api/verify?cert=CERT-FORGE-1"));
  assert.equal((await verifyRes.json()).valid, false);

  // Phone-only user tries setting email to victim's contact ticket email and reading victim's guest ticket -> BLOCKED!
  sessionUser = { id: "u_phone", role: "USER" };
  await userProfileRoute.PATCH(new MockNextRequest("http://localhost/api/user/profile", {
    method: "PATCH",
    body: JSON.stringify({ name: "Attacker", email: "victim@company.local" }),
  }));
  const ticketListRes = await (await supportTicketsRoute.GET(new MockNextRequest("http://localhost/api/support/tickets"))).json();
  assert.equal(ticketListRes.tickets.length, 0, "User must not enumerate guest tickets matching unverified email");
  assert.equal((await supportDetailRoute.GET(new MockNextRequest("http://localhost/api/support/tickets/t_guest_victim"), { params: Promise.resolve({ id: "t_guest_victim" }) })).status, 403);

  // --- CHECK 2: ADMIN PRIVILEGES ---
  const adminUsersItemRoute = loader.loadTs("@/app/api/admin/users/[id]/route");
  const adminGuard = loader.loadTs("@/lib/admin-auth-guard");

  sessionUser = { id: "u_admin", role: "ADMIN" };
  // Cannot grant SUPER_ADMIN to self or another user
  assert.equal((await adminUsersItemRoute.PATCH(new MockNextRequest("http://localhost/api/admin/users/u_admin", { method: "PATCH", body: JSON.stringify({ role: "SUPER_ADMIN" }) }), { params: Promise.resolve({ id: "u_admin" }) })).status, 400);
  assert.equal((await adminUsersItemRoute.PATCH(new MockNextRequest("http://localhost/api/admin/users/u_bob", { method: "PATCH", body: JSON.stringify({ role: "SUPER_ADMIN" }) }), { params: Promise.resolve({ id: "u_bob" }) })).status, 403);
  // ADMIN cannot demote/ban another ADMIN or SUPER_ADMIN
  assert.equal((await adminUsersItemRoute.PATCH(new MockNextRequest("http://localhost/api/admin/users/u_admin2", { method: "PATCH", body: JSON.stringify({ role: "USER" }) }), { params: Promise.resolve({ id: "u_admin2" }) })).status, 403);
  assert.equal((await adminUsersItemRoute.PATCH(new MockNextRequest("http://localhost/api/admin/users/u_super", { method: "PATCH", body: JSON.stringify({ banned: true }) }), { params: Promise.resolve({ id: "u_super" }) })).status, 403);
  // Stale JWT claiming ADMIN when DB user is demoted fails closed
  mem.db.users.find((u) => u.id === "u_admin").role = "USER";
  assert.equal((await adminGuard.requireAdmin()).allowed, false);
  mem.db.users.find((u) => u.id === "u_admin").role = "ADMIN";

  // --- CHECK 3: RATE LIMITING, XFF SPOOFING, SMS ENV, RESET TOKEN RACE ---
  const rateLimitLib = loader.loadTs("@/lib/rate-limit");
  const smsLib = loader.loadTs("@/lib/sms");
  const resetConfirmRoute = loader.loadTs("@/app/api/auth/reset-password/confirm/route");

  const ip1 = rateLimitLib.getTrustedClientIp(new Headers({ "x-forwarded-for": "1.1.1.1, 198.51.100.42" }));
  assert.equal(ip1, "198.51.100.42", "Must not trust attacker-prepended leftmost XFF hop");

  delete process.env.SMSGATE_LOGIN;
  delete process.env.SMSGATE_PASSWORD;
  assert.equal(await smsLib.sendSms("+919999999999", "test"), false, "SMS must fail closed without env credentials");

  // Concurrent reset-password/confirm race -> only ONE succeeds!
  const [r1, r2] = await Promise.all([
    resetConfirmRoute.POST(new MockNextRequest("http://localhost/api/auth/reset-password/confirm", { method: "POST", body: JSON.stringify({ token: "a".repeat(64), password: "NewPassword123!" }) })),
    resetConfirmRoute.POST(new MockNextRequest("http://localhost/api/auth/reset-password/confirm", { method: "POST", body: JSON.stringify({ token: "a".repeat(64), password: "OtherPassword123!" }) })),
  ]);
  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [200, 400], "Atomic token claim must prevent reset token race reuse");

  // --- CHECK 4: /api/cron/subscriptions FAIL CLOSED ---
  const cronRoute = loader.loadTs("@/app/api/cron/subscriptions/route");
  delete process.env.CRON_SECRET;
  assert.equal((await cronRoute.POST(new MockNextRequest("http://localhost/api/cron/subscriptions", { method: "POST" }))).status, 503);
  process.env.CRON_SECRET = "cron_super_secret_123";
  assert.equal((await cronRoute.POST(new MockNextRequest("http://localhost/api/cron/subscriptions", { method: "POST" }))).status, 401);
  assert.equal((await cronRoute.POST(new MockNextRequest("http://localhost/api/cron/subscriptions", { method: "POST", headers: { authorization: "Bearer wrong" } }))).status, 401);
  assert.equal((await cronRoute.POST(new MockNextRequest("http://localhost/api/cron/subscriptions", { method: "POST", headers: { authorization: "Bearer cron_super_secret_123" } }))).status, 200);

  // --- CHECK 5: PROPAGATION AUTH & NIC/DDNS DELEGATION ---
  const propRoute = loader.loadTs("@/app/api/dns/[id]/propagation/route");
  const nicRoute = loader.loadTs("@/app/api/nic/update/route");
  sessionUser = null;
  assert.equal((await propRoute.GET(new MockNextRequest("http://localhost/api/dns/dns_alice/propagation?domain=alice.m2hio.in"), { params: Promise.resolve({ id: "dns_alice" }) })).status, 401);
  sessionUser = { id: "u_bob", role: "USER" };
  assert.equal((await propRoute.GET(new MockNextRequest("http://localhost/api/dns/dns_alice/propagation?domain=alice.m2hio.in"), { params: Promise.resolve({ id: "dns_alice" }) })).status, 404);
  sessionUser = { id: "u_alice", role: "USER" };
  assert.equal((await propRoute.GET(new MockNextRequest("http://localhost/api/dns/dns_alice/propagation?domain=evil.com"), { params: Promise.resolve({ id: "dns_alice" }) })).status, 403);
  assert.equal((await propRoute.GET(new MockNextRequest("http://localhost/api/dns/dns_alice/propagation?domain=alice.m2hio.in"), { params: Promise.resolve({ id: "dns_alice" }) })).status, 200);

  const nicBadAuth = await nicRoute.GET(new MockNextRequest("http://localhost/api/nic/update?hostname=alice.m2hio.in"));
  assert.equal(nicBadAuth.status, 401, "/nic/update must authenticate directly instead of redirecting 307");

  // --- CHECK 6: CASHFREE WEBHOOK SIGNATURE, MILLISECONDS, RETRIES, REPLAY, AMOUNT ---
  const webhookPayRoute = loader.loadTs("@/app/api/payment/webhook/route");
  const nowTs = String(Date.now()); // 13-digit milliseconds as Cashfree sends
  const underpayBody = JSON.stringify({
    data: {
      order: { order_id: "ORD-TEST-1", order_amount: 1, order_currency: "INR", order_status: "PAID" },
      payment: { payment_status: "SUCCESS", payment_amount: 1 },
    },
  });
  const validSig = crypto.createHmac("sha256", "cf_test_secret_12345").update(nowTs + underpayBody).digest("base64");
  // Stale (>24h) and far-future (+6m) or negative timestamps fail even with valid signature
  const staleTs = String(Date.now() - 25 * 60 * 60 * 1000);
  const staleSig = crypto.createHmac("sha256", "cf_test_secret_12345").update(staleTs + underpayBody).digest("base64");
  assert.equal((await webhookPayRoute.POST(new Request("http://localhost/api/payment/webhook", {
    method: "POST",
    headers: { "x-webhook-id": "evt_1", "x-webhook-timestamp": staleTs, "x-webhook-signature": staleSig },
    body: underpayBody,
  }))).status, 401);
  const futureTs = String(Date.now() + 6 * 60 * 1000);
  const futureSig = crypto.createHmac("sha256", "cf_test_secret_12345").update(futureTs + underpayBody).digest("base64");
  assert.equal((await webhookPayRoute.POST(new Request("http://localhost/api/payment/webhook", {
    method: "POST",
    headers: { "x-webhook-id": "evt_future", "x-webhook-timestamp": futureTs, "x-webhook-signature": futureSig },
    body: underpayBody,
  }))).status, 401);
  const negSig = crypto.createHmac("sha256", "cf_test_secret_12345").update("-100" + underpayBody).digest("base64");
  assert.equal((await webhookPayRoute.POST(new Request("http://localhost/api/payment/webhook", {
    method: "POST",
    headers: { "x-webhook-id": "evt_neg", "x-webhook-timestamp": "-100", "x-webhook-signature": negSig },
    body: underpayBody,
  }))).status, 401);
  // Valid sig + underpaid amount rejected with 400!
  assert.equal((await webhookPayRoute.POST(new Request("http://localhost/api/payment/webhook", {
    method: "POST",
    headers: { "x-webhook-id": "evt_2", "x-webhook-timestamp": nowTs, "x-webhook-signature": validSig },
    body: underpayBody,
  }))).status, 400);

  // Simulate Cashfree retry: attempt #1 gets 404 (order missing / transient failure),
  // must NOT poison replayKey; attempt #2 arrives 30 minutes later with original ms timestamp and succeeds!
  mem.db.subscriptions[0].status = "PENDING";
  const retryBody = JSON.stringify({
    data: {
      order: { order_id: "ORD-MISSING-RETRY", order_amount: 149, order_currency: "INR", order_status: "PAID" },
      payment: { payment_status: "SUCCESS", payment_amount: 149 },
    },
  });
  const retryTs30m = String(Date.now() - 30 * 60 * 1000);
  const retrySig1 = crypto.createHmac("sha256", "cf_test_secret_12345").update(retryTs30m + retryBody).digest("base64");
  assert.equal((await webhookPayRoute.POST(new Request("http://localhost/api/payment/webhook", {
    method: "POST",
    headers: { "x-webhook-id": "evt_retry_case", "x-webhook-timestamp": retryTs30m, "x-webhook-signature": retrySig1 },
    body: retryBody,
  }))).status, 404);

  mem.db.subscriptions.push({
    id: "ord_retry_2",
    order_id: "ORD-MISSING-RETRY",
    user_id: "u_bob",
    plan: "GOLD",
    order_amount: 149,
    status: "PENDING",
    created_at: new Date().toISOString(),
  });
  const retryOk = await webhookPayRoute.POST(new Request("http://localhost/api/payment/webhook", {
    method: "POST",
    headers: { "x-webhook-id": "evt_retry_case", "x-webhook-timestamp": retryTs30m, "x-webhook-signature": retrySig1 },
    body: retryBody,
  }));
  assert.equal(retryOk.status, 200, "30-minute Cashfree retry with original timestamp must succeed after transient failure");
  const retryDup = await webhookPayRoute.POST(new Request("http://localhost/api/payment/webhook", {
    method: "POST",
    headers: { "x-webhook-id": "evt_retry_case", "x-webhook-timestamp": retryTs30m, "x-webhook-signature": retrySig1 },
    body: retryBody,
  }));
  assert.equal((await retryDup.json()).deduplicated, true, "Duplicate delivery after success must deduplicate");

  // Full payment succeeds cleanly (also verifies second-precision fallback) and replay of evt_3 deduplicates
  mem.db.subscriptions[0].status = "PENDING";
  const secTs = String(Math.floor(Date.now() / 1000));
  const fullBody = JSON.stringify({
    data: {
      order: { order_id: "ORD-TEST-1", order_amount: 149, order_currency: "INR", order_status: "PAID" },
      payment: { payment_status: "SUCCESS", payment_amount: 149 },
    },
  });
  const fullSig = crypto.createHmac("sha256", "cf_test_secret_12345").update(secTs + fullBody).digest("base64");
  const okPay = await webhookPayRoute.POST(new Request("http://localhost/api/payment/webhook", {
    method: "POST",
    headers: { "x-webhook-id": "evt_3", "x-webhook-timestamp": secTs, "x-webhook-signature": fullSig },
    body: fullBody,
  }));
  assert.equal(okPay.status, 200);
  const replayPay = await webhookPayRoute.POST(new Request("http://localhost/api/payment/webhook", {
    method: "POST",
    headers: { "x-webhook-id": "evt_3", "x-webhook-timestamp": secTs, "x-webhook-signature": fullSig },
    body: fullBody,
  }));
  assert.equal((await replayPay.json()).deduplicated, true);

  // --- CHECK 7: SSRF, REDIRECTS & PINNED IP TRANSPORT ---
  const urlSafety = loader.loadTs("@/lib/url-safety");
  assert.equal(urlSafety.isPrivateIp("127.0.0.1"), true);
  assert.equal(urlSafety.isPrivateIp("169.254.169.254"), true);
  assert.equal(urlSafety.isPrivateIp("::ffff:127.0.0.1"), true);
  assert.equal(urlSafety.isPrivateIp("fec0::1"), true);
  assert.equal(urlSafety.isPrivateIp("2001:db8::1"), true);
  assert.equal(urlSafety.validateSafeExternalUrl("https://example.com:25/hook", { requireHttps: true }).ok, false);
  assert.equal(urlSafety.validateSafeExternalUrl("https://169.254.169.254/latest", { requireHttps: true }).ok, false);

  // Verify safePublicFetch blocks 3xx redirects without following them!
  const srv = http.createServer((_req, res) => {
    res.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data" });
    res.end();
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  try {
    await assert.rejects(
      urlSafety.safePublicFetch(
        { url: new URL(`http://test.invalid:${port}/hook`), addresses: [{ address: "127.0.0.1", family: 4 }] },
        { method: "POST", redirect: "error", body: "{}" },
      ),
      /Redirect blocked/,
    );
  } finally {
    srv.close();
  }

  // --- CHECK 8: .OR(), SAFE JSON-LD & PRODUCTION CSP ---
  const utilsLib = loader.loadTs("@/lib/utils");
  assert.equal(utilsLib.sanitizeSearchTerm("abc,id.eq.1:()"), "abcid.eq.1");
  const jsonLdStr = utilsLib.safeJsonLd({ x: "</script>\u2028\u2029&" });
  assert.ok(!jsonLdStr.includes("</script>") && !jsonLdStr.includes("\u2028"));

  const proxySrc = fs.readFileSync(path.join(ROOT, "src", "proxy.ts"), "utf-8");
  assert.ok(proxySrc.includes('!isProd ? "\'unsafe-eval\'" : ""'));
  assert.ok(!proxySrc.includes("https://*.google "));

  console.log("   Passed ALL 8 Security Control Verification Suites cleanly!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
