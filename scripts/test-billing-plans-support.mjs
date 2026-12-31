import assert from "node:assert/strict";
import fs from "node:fs";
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

    if (!candidate) {
      return { external: require(request) };
    }

    for (const ext of ["", ".ts", ".tsx", ".js"]) {
      const p = candidate + ext;
      if (fs.existsSync(p) && fs.statSync(p).isFile()) {
        return { file: p };
      }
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

function createInMemorySupabase(seed = {}) {
  const db = {
    users: [...(seed.users || [])],
    subscriptions: [...(seed.subscriptions || [])],
    plan_configs: [...(seed.plan_configs || [])],
    webhooks: [...(seed.webhooks || [])],
    custom_domains: [...(seed.custom_domains || [])],
    uptime_monitors: [...(seed.uptime_monitors || [])],
    subdomains: [...(seed.subdomains || [])],
    dns_records: [...(seed.dns_records || [])],
    api_keys: [...(seed.api_keys || [])],
    support_tickets: [...(seed.support_tickets || [])],
    support_messages: [...(seed.support_messages || [])],
    support_attachments: [...(seed.support_attachments || [])],
    contact_messages: [...(seed.contact_messages || [])],
  };

  let idCounter = 1;

  function applyFilters(rows, filters, orders) {
    let result = rows.filter((row) =>
      filters.every((f) => {
        if (f.type === "eq") return row[f.col] === f.val;
        if (f.type === "neq") return row[f.col] !== f.val;
        if (f.type === "in") return Array.isArray(f.val) && f.val.includes(row[f.col]);
        if (f.type === "lt") return row[f.col] != null && String(row[f.col]) < String(f.val);
        if (f.type === "gte") return row[f.col] != null && String(row[f.col]) >= String(f.val);
        if (f.type === "is") return f.val === null ? row[f.col] == null : row[f.col] === f.val;
        return true;
      }),
    );

    if (orders.length > 0) {
      const [{ col, ascending }] = orders;
      result = [...result].sort((a, b) => {
        const av = String(a[col] ?? "");
        const bv = String(b[col] ?? "");
        return ascending ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }
    return result;
  }

  function makeQuery(table) {
    const filters = [];
    const orders = [];
    let countMode = false;
    let headMode = false;
    let op = "select";
    let pendingInsert = null;
    let pendingUpdate = null;
    let limitCount = null;
    let singleMode = null;

    const execute = async () => {
      const rows = db[table] || (db[table] = []);

      if (op === "insert") {
        const items = Array.isArray(pendingInsert) ? pendingInsert : [pendingInsert];
        const inserted = items.map((item) => {
          const rec = {
            id: item.id || `${table}_${idCounter++}`,
            created_at: item.created_at || new Date().toISOString(),
            updated_at: item.updated_at || new Date().toISOString(),
            ...item,
          };
          rows.push(rec);
          return rec;
        });
        if (singleMode === "single" || singleMode === "maybeSingle") {
          return { data: inserted[0] || null, error: null };
        }
        return { data: inserted, error: null };
      }

      if (op === "update") {
        const targets = applyFilters(rows, filters, orders);
        for (const t of targets) {
          Object.assign(t, pendingUpdate);
        }
        if (singleMode === "single" || singleMode === "maybeSingle") {
          return { data: targets[0] || null, error: null };
        }
        return { data: targets, error: null };
      }

      if (op === "delete") {
        const targets = applyFilters(rows, filters, orders);
        const ids = new Set(targets.map((t) => t.id));
        db[table] = rows.filter((r) => !ids.has(r.id));
        return { data: targets, error: null };
      }

      let matched = applyFilters(rows, filters, orders);
      // Support dns_records join filter "subdomains.user_id"
      for (const f of filters) {
        if (f.type === "eq" && f.col === "subdomains.user_id") {
          const userSubIds = new Set(
            (db.subdomains || []).filter((s) => s.user_id === f.val).map((s) => s.id),
          );
          matched = (db[table] || []).filter((r) => userSubIds.has(r.subdomain_id));
        }
      }

      const totalCount = matched.length;
      if (limitCount != null) matched = matched.slice(0, limitCount);

      if (singleMode === "single") {
        return { data: matched[0] || null, error: matched[0] ? null : { message: "Not found" } };
      }
      if (singleMode === "maybeSingle") {
        return { data: matched[0] || null, error: null };
      }
      return {
        data: headMode ? null : matched,
        count: countMode ? totalCount : undefined,
        error: null,
      };
    };

    const builder = {
      select(_cols, opts) {
        if (opts?.count) countMode = true;
        if (opts?.head) headMode = true;
        return builder;
      },
      insert(payload) {
        op = "insert";
        pendingInsert = payload;
        return builder;
      },
      update(payload) {
        op = "update";
        pendingUpdate = payload;
        return builder;
      },
      delete() {
        op = "delete";
        return builder;
      },
      eq(col, val) {
        filters.push({ type: "eq", col, val });
        return builder;
      },
      neq(col, val) {
        filters.push({ type: "neq", col, val });
        return builder;
      },
      in(col, val) {
        filters.push({ type: "in", col, val });
        return builder;
      },
      lt(col, val) {
        filters.push({ type: "lt", col, val });
        return builder;
      },
      gte(col, val) {
        filters.push({ type: "gte", col, val });
        return builder;
      },
      is(col, val) {
        filters.push({ type: "is", col, val });
        return builder;
      },
      order(col, opts) {
        orders.push({ col, ascending: opts?.ascending !== false });
        return builder;
      },
      limit(n) {
        limitCount = n;
        return builder;
      },
      single() {
        singleMode = "single";
        return execute();
      },
      maybeSingle() {
        singleMode = "maybeSingle";
        return execute();
      },
      then(resolve, reject) {
        return execute().then(resolve, reject);
      },
    };

    return builder;
  }

  return {
    db,
    client: {
      from: (table) => makeQuery(table),
    },
  };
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
    const url = new URL(String(input));
    this.nextUrl = url;
  }
}

async function main() {
  console.log("4) Testing Billing Lifecycle, Strict Tier Access Control & Support API...");

  const now = Date.now();
  const pastDue = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();
  const dueSoon = new Date(now + 2 * 24 * 60 * 60 * 1000).toISOString();
  const futureValid = new Date(now + 20 * 24 * 60 * 60 * 1000).toISOString();

  const mem = createInMemorySupabase({
    users: [
      { id: "u_bronze", name: "Bronze User", email: "bronze@test.local", plan: "BRONZE", role: "USER" },
      { id: "u_silver", name: "Silver User", email: "silver@test.local", plan: "SILVER", role: "USER" },
      { id: "u_gold", name: "Gold User", email: "gold@test.local", plan: "GOLD", role: "USER" },
      { id: "u_expired", name: "Expired User", email: "expired@test.local", plan: "GOLD", role: "USER" },
      { id: "u_admin", name: "Admin", email: "admin@test.local", plan: "GOLD", role: "ADMIN" },
    ],
    subscriptions: [
      {
        id: "sub_silver_active",
        user_id: "u_silver",
        plan: "SILVER",
        order_amount: 49,
        status: "ACTIVE",
        order_id: "ord_silver_1",
        paid_at: new Date(now - 10 * 24 * 60 * 60 * 1000).toISOString(),
        expires_at: futureValid,
        due_notified_at: null,
        overdue_notified_at: null,
        failed_notified_at: null,
      },
      {
        id: "sub_gold_active",
        user_id: "u_gold",
        plan: "GOLD",
        order_amount: 149,
        status: "ACTIVE",
        order_id: "ord_gold_1",
        paid_at: new Date(now - 10 * 24 * 60 * 60 * 1000).toISOString(),
        expires_at: dueSoon,
        due_notified_at: null,
        overdue_notified_at: null,
        failed_notified_at: null,
      },
      {
        id: "sub_expired_row",
        user_id: "u_expired",
        plan: "GOLD",
        order_amount: 149,
        status: "ACTIVE",
        order_id: "ord_exp_1",
        paid_at: new Date(now - 35 * 24 * 60 * 60 * 1000).toISOString(),
        expires_at: pastDue,
        due_notified_at: null,
        overdue_notified_at: null,
        failed_notified_at: null,
      },
    ],
    subdomains: [
      { id: "sd_bronze_1", user_id: "u_bronze", full_domain: "b1.m2hio.in", subdomain: "b1", dns_mode: "STANDARD" },
      { id: "sd_silver_1", user_id: "u_silver", full_domain: "s1.m2hio.in", subdomain: "s1", dns_mode: "STANDARD" },
    ],
  });

  const sentNotifications = [];
  const activities = [];
  let currentSessionUserId = "u_bronze";

  const basePlans = createTsLoader({}).loadTs("@/lib/plans");

  const loader = createTsLoader({
    "server-only": {},
    "@/lib/supabase": { supabase: mem.client },
    "./supabase": { supabase: mem.client },
    "@/lib/plans-server": {
      getLivePlan: async (planId) => basePlans.PLANS[String(planId).toUpperCase()] || basePlans.PLANS.BRONZE,
      getLivePlans: async () => Object.values(basePlans.PLANS),
    },
    "./plans-server": {
      getLivePlan: async (planId) => basePlans.PLANS[String(planId).toUpperCase()] || basePlans.PLANS.BRONZE,
      getLivePlans: async () => Object.values(basePlans.PLANS),
    },
    "@/lib/notifications": {
      notify: async (userId, event, data) => {
        sentNotifications.push({ userId, event, data });
      },
    },
    "./notifications": {
      notify: async (userId, event, data) => {
        sentNotifications.push({ userId, event, data });
      },
    },
    "@/lib/activity": {
      logActivity: async (entry) => {
        activities.push(entry);
      },
    },
    "./activity": {
      logActivity: async (entry) => {
        activities.push(entry);
      },
    },
    "next-auth": {
      getServerSession: async () =>
        currentSessionUserId ? { user: { id: currentSessionUserId } } : null,
    },
    "@/lib/auth": { authOptions: {} },
    "@/lib/admin-auth": {
      requireAdmin: async () => {
        const u = mem.db.users.find((x) => x.id === currentSessionUserId);
        if (!u || (u.role !== "ADMIN" && u.role !== "SUPER_ADMIN")) {
          return { error: MockNextResponse.json({ error: "Forbidden" }, { status: 403 }), userId: null };
        }
        return { error: null, userId: u.id };
      },
    },
    "next/server": {
      NextRequest: MockNextRequest,
      NextResponse: MockNextResponse,
    },
    "@/lib/cloudflare": {
      createDnsRecord: async () => ({ id: "cf-1" }),
      deleteDnsRecord: async () => ({}),
    },
    "@/lib/email": {
      isEmailConfigured: () => true,
      sendCustomAdminEmail: async () => true,
    },
    "@/lib/rate-limit": {
      applyRateLimit: async () => ({ allowed: true, headers: {} }),
    },
  });

  const subLib = loader.loadTs("@/lib/subscription");
  const billingLib = loader.loadTs("@/lib/billing-engine");
  const webhooksRoute = loader.loadTs("@/app/api/webhooks/route");
  const customDomainsRoute = loader.loadTs("@/app/api/custom-domains/route");
  const uptimeRoute = loader.loadTs("@/app/api/uptime/route");
  const analyticsRoute = loader.loadTs("@/app/api/analytics/dns/route");
  const certRoute = loader.loadTs("@/app/api/subdomains/[id]/ownership-certificate/route");
  const ticketsRoute = loader.loadTs("@/app/api/support/tickets/route");
  const ticketDetailRoute = loader.loadTs("@/app/api/support/tickets/[id]/route");
  const ticketMessagesRoute = loader.loadTs("@/app/api/support/tickets/[id]/messages/route");
  const attachmentRoute = loader.loadTs("@/app/api/support/attachments/[id]/route");
  const contactRoute = loader.loadTs("@/app/api/contact/route");

  // 1) Automated expiry detection sweeps overdue paid user down to BRONZE + sends Pay Now alert
  const sweepResult = await billingLib.processSubscriptionLifecycle();
  assert.ok(sweepResult.expiredDowngraded >= 1, "Expected overdue GOLD subscription to expire");
  assert.ok(sweepResult.overdueNotified >= 1, "Expected overdue notification counter >= 1");
  assert.ok(sweepResult.remindersSent >= 1, "Expected reminder counter >= 1 for due-soon GOLD sub");
  const expUser = mem.db.users.find((u) => u.id === "u_expired");
  assert.equal(expUser.plan, "BRONZE", "Expired paid user must downgrade to BRONZE");
  const overdueNotif = sentNotifications.find(
    (n) => n.userId === "u_expired" && n.event === "subscription_overdue",
  );
  assert.ok(overdueNotif, "Expected overdue Pay Now notification");
  assert.ok(overdueNotif.data.payNowUrl.includes("pay_now=1"));

  const dueNotif = sentNotifications.find(
    (n) => n.userId === "u_gold" && n.event === "subscription_due",
  );
  assert.ok(dueNotif, "Expected due reminder notification for due-soon GOLD sub");

  // 2) Failed payment handler marks FAILED and notifies with retry Pay Now URL
  mem.db.subscriptions.push({
    id: "sub_pending_fail",
    user_id: "u_bronze",
    plan: "SILVER",
    order_amount: 49,
    status: "PENDING",
    order_id: "ord_fail_1",
    failed_notified_at: null,
  });
  await billingLib.handleFailedSubscriptionPayment("ord_fail_1", "Bank declined card");
  const failedSub = mem.db.subscriptions.find((s) => s.order_id === "ord_fail_1");
  assert.equal(failedSub.status, "FAILED");
  assert.equal(failedSub.failure_reason, "Bank declined card");
  const failNotif = sentNotifications.find(
    (n) => n.userId === "u_bronze" && n.event === "payment_failed",
  );
  assert.ok(failNotif && failNotif.data.payNowUrl.includes("retry=ord_fail_1"));

  // 3) Early renewal stacks +30 days on active Silver expiry
  mem.db.subscriptions.push({
    id: "sub_silver_renew",
    user_id: "u_silver",
    plan: "SILVER",
    order_amount: 49,
    status: "PENDING",
    order_id: "ord_silver_renew",
  });
  const actResult = await billingLib.activateSubscriptionOrder("ord_silver_renew", 49);
  assert.equal(actResult.activated, true, "Renewal order should activate cleanly");
  const renewedMs = new Date(actResult.expiresAt).getTime();
  assert.ok(
    renewedMs > new Date(futureValid).getTime() + 25 * 24 * 60 * 60 * 1000,
    "Early renewal should extend from existing active expiry date",
  );

  // 4) Strict Server-Side Plan Feature Gating across routes
  currentSessionUserId = "u_bronze";
  assert.equal((await subLib.checkPlanFeature("u_bronze", "webhooks")).ok, false);
  assert.equal((await subLib.checkPlanFeature("u_bronze", "custom_domains")).ok, false);
  assert.equal((await subLib.checkPlanFeature("u_bronze", "uptime")).ok, false);
  assert.equal((await subLib.checkPlanFeature("u_bronze", "delegated_ns")).ok, false);
  assert.equal((await subLib.checkPlanFeature("u_bronze", "certificate")).ok, false);
  assert.equal((await subLib.checkPlanFeature("u_bronze", "priority_support")).ok, false);

  const bronzeWebhookRes = await webhooksRoute.POST(
    new MockNextRequest("http://localhost:3000/api/webhooks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://example.com/hook", events: ["subdomain.created"] }),
    }),
  );
  assert.equal(bronzeWebhookRes.status, 403, "Bronze must be blocked from webhooks");

  const bronzeDomainRes = await customDomainsRoute.POST(
    new MockNextRequest("http://localhost:3000/api/custom-domains", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "app.example.org" }),
    }),
  );
  assert.equal(bronzeDomainRes.status, 403, "Bronze must be blocked from custom domains");

  const bronzeUptimeRes = await uptimeRoute.POST(
    new MockNextRequest("http://localhost:3000/api/uptime", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subdomainId: "sd_bronze_1", url: "https://b1.m2hio.in" }),
    }),
  );
  assert.equal(bronzeUptimeRes.status, 403, "Bronze must be blocked from uptime monitors");

  const bronzeAnalytics30Res = await analyticsRoute.GET(
    new MockNextRequest("http://localhost:3000/api/analytics/dns?days=30"),
  );
  assert.equal(bronzeAnalytics30Res.status, 403, "Bronze analytics must reject >7d lookback");

  const bronzeCertRes = await certRoute.GET(
    new MockNextRequest("http://localhost:3000/api/subdomains/sd_bronze_1/ownership-certificate"),
    { params: Promise.resolve({ id: "sd_bronze_1" }) },
  );
  assert.equal(bronzeCertRes.status, 403, "Bronze must be blocked from ownership certificate");

  // Silver unlocks webhooks/custom_domains/uptime/delegated_ns/certificate, still blocked from priority_support
  assert.equal((await subLib.checkPlanFeature("u_silver", "webhooks")).ok, true);
  assert.equal((await subLib.checkPlanFeature("u_silver", "delegated_ns")).ok, true);
  assert.equal((await subLib.checkPlanFeature("u_silver", "priority_support")).ok, false);

  // Gold unlocks everything including delegated_ns & priority_support
  assert.equal((await subLib.checkPlanFeature("u_gold", "delegated_ns")).ok, true);
  assert.equal((await subLib.checkPlanFeature("u_gold", "priority_support")).ok, true);

  // 5) Support Tickets, Attachments, Internal Note Isolation & Contact Sync
  currentSessionUserId = "u_bronze";
  const fd = new FormData();
  fd.append("subject", "Cannot verify TXT record");
  fd.append("category", "DNS_TECHNICAL");
  fd.append("priority", "URGENT"); // Bronze requests URGENT -> must downgrade server-side to NORMAL!
  fd.append("message", "Here is a log file showing the NXDOMAIN response.");
  fd.append("attachments", new File(["dig output ok"], "dig.txt", { type: "text/plain" }));

  const createTicketRes = await ticketsRoute.POST(
    new MockNextRequest("http://localhost:3000/api/support/tickets", {
      method: "POST",
      body: fd,
    }),
  );
  assert.equal(createTicketRes.status, 201);
  const createdBody = await createTicketRes.json();
  assert.equal(createdBody.ticket.priority, "NORMAL", "Non-Gold ticket URGENT must clamp to NORMAL");
  const tid = createdBody.ticket.id;

  // Admin posts an internal staff note
  currentSessionUserId = "u_admin";
  const adminNoteFd = new FormData();
  adminNoteFd.append("message", "Internal: check zone propagation manually");
  adminNoteFd.append("isInternal", "true");
  const adminNoteRes = await ticketMessagesRoute.POST(
    new MockNextRequest(`http://localhost:3000/api/support/tickets/${tid}/messages`, {
      method: "POST",
      body: adminNoteFd,
    }),
    { params: Promise.resolve({ id: tid }) },
  );
  assert.equal(adminNoteRes.status, 201);

  // User viewing ticket MUST NOT see internal staff notes
  currentSessionUserId = "u_bronze";
  const userViewRes = await ticketDetailRoute.GET(
    new MockNextRequest(`http://localhost:3000/api/support/tickets/${tid}`),
    { params: Promise.resolve({ id: tid }) },
  );
  assert.equal(userViewRes.status, 200);
  const userViewBody = await userViewRes.json();
  assert.equal(
    userViewBody.messages.some((m) => m.is_internal),
    false,
    "Internal staff note must never leak to ticket owner",
  );
  assert.equal(userViewBody.attachments.length, 1);
  const attId = userViewBody.attachments[0].id;

  // Another user trying to download Bronze's attachment gets 403
  currentSessionUserId = "u_silver";
  const otherAttRes = await attachmentRoute.GET(
    new MockNextRequest(`http://localhost:3000/api/support/attachments/${attId}`),
    { params: Promise.resolve({ id: attId }) },
  );
  assert.equal(otherAttRes.status, 403, "Cross-user attachment download must be denied");

  // Owner can download attachment with nosniff + CSP headers
  currentSessionUserId = "u_bronze";
  const ownerAttRes = await attachmentRoute.GET(
    new MockNextRequest(`http://localhost:3000/api/support/attachments/${attId}`),
    { params: Promise.resolve({ id: attId }) },
  );
  assert.equal(ownerAttRes.status, 200);
  assert.equal(ownerAttRes.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(await ownerAttRes.text(), "dig output ok");

  // Contact form for known user links directly to a tracked support ticket
  const contactRes = await contactRoute.POST(
    new MockNextRequest("http://localhost:3000/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Bronze User",
        email: "bronze@test.local",
        category: "BILLING",
        subject: "Invoice question",
        message: "Need receipt copy for accounting.",
      }),
    }),
  );
  assert.ok(contactRes.status === 200 || contactRes.status === 201);
  const contactJson = await contactRes.json();
  assert.ok(contactJson.ticketId && contactJson.ticketNumber);

  console.log("   Passed Billing Lifecycle, Strict Plan Access Control, Support Tickets & Attachment ACL!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
