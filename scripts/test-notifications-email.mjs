import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const ROOT = process.cwd();

// Compile-and-load real TypeScript modules under src/ with clean dependency injection
function createTsLoader(mocks) {
  const cache = new Map();

  function resolveModulePath(request, fromDir) {
    if (mocks[request]) return { mock: mocks[request] };
    let candidate = request.startsWith("@/")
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
    const fn = new Function("exports", "require", "module", "__filename", "__dirname", transpiled.outputText);
    fn(mod.exports, localRequire, mod, filePath, path.dirname(filePath));
    return mod.exports;
  }

  return { loadTs };
}

function createFakeSupabase() {
  const inserts = [];
  const state = {
    user: {
      id: "user-e2e-1",
      name: "Alice Tester",
      email: "alice@example.com",
      phone: "+15551234567",
      plan: "SILVER",
    },
    prefs: {
      user_id: "user-e2e-1",
      notify_by_sms: true,
      notify_on_login: true,
      notify_on_subdomain_created: true,
      notify_on_subdomain_updated: true,
      notify_on_subdomain_deleted: true,
      notify_on_dns_created: true,
      notify_on_dns_updated: true,
      notify_on_dns_deleted: true,
      notify_on_subdomain_down: true,
      notify_on_api_key_created: true,
      notify_on_api_key_deleted: true,
      notify_on_subscription_due: true,
      notify_on_plan_changed: true,
      notify_on_report_status: true,
      notify_on_account_banned: true,
    },
    edgeInvocations: [],
  };

  function makeChain(table) {
    const chain = {
      select() { return chain; },
      eq() { return chain; },
      neq() { return chain; },
      gte() { return chain; },
      in() { return chain; },
      order() { return chain; },
      limit() { return chain; },
      async single() {
        if (table === "users") return { data: state.user, error: null };
        if (table === "user_notification_preferences") return { data: state.prefs, error: null };
        return { data: null, error: null };
      },
      async maybeSingle() {
        return this.single();
      },
      insert(payload) {
        inserts.push({ table, payload });
        return Promise.resolve({ data: payload, error: null });
      },
      update(payload) {
        inserts.push({ table, op: "update", payload });
        return chain;
      },
    };
    return chain;
  }

  return {
    state,
    inserts,
    client: {
      from: (table) => makeChain(table),
      functions: {
        invoke: async (name, opts) => {
          state.edgeInvocations.push({ name, opts });
          return { data: { id: "edge-1" }, error: null };
        },
      },
    },
  };
}

async function main() {
  console.log("3) Testing Email System, All 16 Templates & Notification Dispatch...");

  const fakeSb = createFakeSupabase();
  const dispatchedWebhooks = [];
  const sentSms = [];
  const resendCalls = [];

  const originalFetch = globalThis.fetch;
  process.env.RESEND_API_KEY = "re_test_mock_key_123";
  process.env.NEXT_PUBLIC_APP_URL = "https://subdns.m2hio.in";

  globalThis.fetch = async (url, init = {}) => {
    if (String(url).startsWith("https://api.resend.com/emails")) {
      resendCalls.push({
        url: String(url),
        headers: init.headers,
        body: JSON.parse(String(init.body || "{}")),
      });
      return new Response(JSON.stringify({ id: `re_msg_${resendCalls.length}` }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    throw new Error(`Unexpected fetch URL in email test: ${url}`);
  };

  try {
    const loader = createTsLoader({
      "@/lib/supabase": { supabase: fakeSb.client },
      "./supabase": { supabase: fakeSb.client },
      "@/lib/webhooks": {
        deliverWebhooks: async (userId, event, data) => {
          dispatchedWebhooks.push({ userId, event, data });
        },
      },
      "./webhooks": {
        deliverWebhooks: async (userId, event, data) => {
          dispatchedWebhooks.push({ userId, event, data });
        },
      },
      "@/lib/sms": {
        sendSms: async (phone, msg) => {
          sentSms.push({ phone, msg });
          return { sent: true };
        },
        isPlaceholderEmail: (email) => Boolean(email?.endsWith("@subdns.m2hio.in") && email.startsWith("phone_")),
      },
      "./sms": {
        sendSms: async (phone, msg) => {
          sentSms.push({ phone, msg });
          return { sent: true };
        },
        isPlaceholderEmail: (email) => Boolean(email?.endsWith("@subdns.m2hio.in") && email.startsWith("phone_")),
      },
    });

    const emailMod = loader.loadTs("@/lib/email");
    const notifMod = loader.loadTs("@/lib/notifications");
    const webhookConst = loader.loadTs("@/lib/webhook-constants");

    // 3a) Check all 21 email events generate clean HTML without "undefined" and escape XSS
    const allEvents = [
      ["onboarding", { name: "Alice" }],
      ["user_login", { provider: "github", email: "alice@example.com" }],
      ["subdomain_created", { name: "app.m2hio.in", subdomainName: "app.m2hio.in", target: "edge.vercel-dns.com", type: "CNAME", subdomainId: "sub-1" }],
      ["subdomain_updated", { subdomainName: "app.m2hio.in", target: "198.51.100.10", status: "ACTIVE", dnsMode: "STANDARD" }],
      ["subdomain_deleted", { subdomainName: "app.m2hio.in" }],
      ["subdomain_suspended", { subdomainName: "app.m2hio.in", fqdn: "app.m2hio.in", reason: "Malicious C2 target" }],
      ["dns_created", { subdomainName: "app.m2hio.in", recordType: "TXT", recordName: "_verify", recordContent: "ok", subdomainId: "sub-1" }],
      ["dns_updated", { subdomainName: "app.m2hio.in", recordType: "TXT", recordName: "_verify", recordContent: "updated", subdomainId: "sub-1" }],
      ["dns_deleted", { subdomainName: "app.m2hio.in", recordType: "TXT", recordName: "_verify", subdomainId: "sub-1" }],
      ["dns_stale_warning", { fqdn: "staging.app.m2hio.in", subdomainName: "app.m2hio.in", recordType: "A", content: "198.51.100.10", lastSeenAt: "2026-12-20", leaseExpiresAt: "2027-01-03" }],
      ["dns_auto_delete_warning", { fqdn: "staging.app.m2hio.in", subdomainName: "app.m2hio.in", recordType: "A", content: "198.51.100.10", lastSeenAt: "2026-12-20", leaseExpiresAt: "2027-01-02" }],
      ["subdomain_down", { subdomainName: "app.m2hio.in", monitorLabel: "API Health", url: "https://app.m2hio.in/health", status: "DOWN", subdomainId: "sub-1" }],
      ["api_key_created", { keyName: "CI Deployer" }],
      ["api_key_deleted", { keyName: "CI Deployer" }],
      ["plan_changed", { oldPlan: "BRONZE", plan: "GOLD" }],
      ["subscription_due", { plan: "GOLD", dueDate: "Jan 5, 2027", daysRemaining: 2, payNowUrl: "https://subdns.m2hio.in/dashboard/upgrade?plan=GOLD&pay_now=1" }],
      ["subscription_overdue", { plan: "SILVER", expiredAt: "Dec 30, 2026", payNowUrl: "https://subdns.m2hio.in/dashboard/upgrade?plan=SILVER&pay_now=1" }],
      ["payment_failed", { plan: "GOLD", orderId: "order_123", reason: "Insufficient funds", payNowUrl: "https://subdns.m2hio.in/dashboard/upgrade?plan=GOLD&retry=order_123&pay_now=1" }],
      ["support_ticket_created", { ticketId: "tick-1", ticketNumber: "SDNS-1001", subject: "Need TXT help", category: "DNS & Technical", priority: "HIGH" }],
      ["support_ticket_reply", { ticketId: "tick-1", ticketNumber: "SDNS-1001", subject: "Need TXT help", senderName: "Support", replyPreview: "Propagated now.", status: "WAITING_ON_USER" }],
      ["support_ticket_status", { ticketId: "tick-1", ticketNumber: "SDNS-1001", subject: "Need TXT help", status: "RESOLVED" }],
      ["report_status", { reportSubject: "Abuse review", status: "RESOLVED" }],
      ["account_banned", { reason: "Terms violation" }],
      ["account_unbanned", {}],
    ];

    for (const [ev, data] of allEvents) {
      const subject = emailMod.getSubject(ev, data);
      const html = emailMod.buildHtml(ev, data, "alice@example.com");
      assert.ok(subject.length > 5, `Empty subject for ${ev}`);
      assert.ok(html.includes("SubDNS"), `Missing branding in ${ev}`);
      assert.ok(html.includes("/brand/subdns-logo.png"), `Missing website logo PNG in ${ev}`);
      assert.ok(html.includes("alice@example.com"), `Missing account context in ${ev}`);
      assert.ok(!html.includes("#0f173a"), `Legacy dark footer color still present in ${ev}`);
      assert.ok(!html.includes("undefined"), `Found literal "undefined" in ${ev}`);
      if (["subscription_due", "subscription_overdue", "payment_failed"].includes(ev)) {
        assert.ok(html.includes("Pay Now"), `Missing prominent Pay Now CTA in ${ev}`);
      }
    }

    // Verify XSS escaping in admin broadcast HTML builder
    const xssHtml = emailMod.renderCustomAdminEmailHtml({
      heading: "Notice <script>alert(1)</script>",
      message: "Hello Team,\n\nCheck <tag> safely.\n\nBob <img src=x onerror=alert(1)>",
      eyebrow: "Announcement",
      ctaLabel: "Open Dashboard",
      ctaUrl: "https://subdns.m2hio.in/dashboard",
    });
    assert.ok(!xssHtml.includes("<script>alert(1)</script>"));
    assert.ok(!xssHtml.includes("<img src=x"));
    assert.ok(xssHtml.includes("&lt;script&gt;"));
    assert.ok(xssHtml.includes("Open Dashboard"));

    // 3b) Trigger notify() for every required lifecycle event and assert Email + Webhook + SMS routing
    const lifecycleCases = [
      ["user_login", { provider: "credentials", email: "alice@example.com" }, "user.login"],
      ["subdomain_created", { subdomainName: "api.m2hio.in", type: "A", target: "1.2.3.4", subdomainId: "sub-1" }, "subdomain.created"],
      ["subdomain_updated", { subdomainName: "api.m2hio.in", target: "5.6.7.8", status: "ACTIVE" }, "subdomain.updated"],
      ["subdomain_deleted", { subdomainName: "api.m2hio.in" }, "subdomain.deleted"],
      ["dns_created", { subdomainName: "api.m2hio.in", recordType: "TXT", recordName: "_txt", recordContent: "123", subdomainId: "sub-1" }, "dns.record.created"],
      ["dns_updated", { subdomainName: "api.m2hio.in", recordType: "TXT", recordName: "_txt", recordContent: "456", subdomainId: "sub-1" }, "dns.updated"],
      ["dns_deleted", { subdomainName: "api.m2hio.in", recordType: "TXT", recordName: "_txt", subdomainId: "sub-1" }, "dns.record.deleted"],
      ["subdomain_down", { subdomainName: "api.m2hio.in", url: "https://api.m2hio.in", status: "DOWN", subdomainId: "sub-1" }, "subdomain.down"],
      ["api_key_created", { keyName: "Prod Key" }, "api_key.created"],
      ["api_key_deleted", { keyName: "Prod Key" }, "api_key.deleted"],
      ["report_status", { reportSubject: "Phishing", status: "RESOLVED" }, "report.status"],
      ["plan_changed", { oldPlan: "SILVER", plan: "GOLD" }, "plan.changed"],
      ["subscription_due", { plan: "GOLD", dueDate: "Jan 5, 2027", daysRemaining: 2 }, "subscription.due"],
      ["subscription_overdue", { plan: "SILVER", expiredAt: "Dec 30, 2026" }, "subscription.overdue"],
      ["payment_failed", { plan: "GOLD", orderId: "ord_1", reason: "Declined" }, "payment.failed"],
      ["support_ticket_created", { ticketId: "tick-1", ticketNumber: "SDNS-1001", subject: "Help" }, "support.ticket.created"],
      ["support_ticket_status", { ticketId: "tick-1", ticketNumber: "SDNS-1001", subject: "Help", status: "RESOLVED" }, "support.ticket.updated"],
      ["account_banned", { reason: "Abuse" }, "account.banned"],
      ["account_unbanned", {}, "account.unbanned"],
    ];

    for (const [ev, payload, expectedWebhookEvent] of lifecycleCases) {
      const beforeResend = resendCalls.length;
      await notifMod.notify("user-e2e-1", ev, payload);
      assert.equal(resendCalls.length, beforeResend + 1, `Expected email sent for ${ev}`);
      const hooksForCall = dispatchedWebhooks.map((w) => w.event);
      assert.ok(
        hooksForCall.includes(expectedWebhookEvent),
        `Expected webhook event ${expectedWebhookEvent} to be dispatched for ${ev}`,
      );
    }

    // Verify all documented webhook events are listed in webhook-constants exports
    const exportedEventStrings = Object.values(webhookConst)
      .flat()
      .flatMap((entry) => {
        if (typeof entry === "string") return [entry];
        if (entry && typeof entry === "object") {
          return Object.values(entry).filter((v) => typeof v === "string");
        }
        return [];
      });

    for (const requiredHook of [
      "subdomain.created",
      "subdomain.down",
      "dns.updated",
      "api_key.created",
      "report.status",
      "plan.changed",
      "account.banned",
      "account.unbanned",
      "subscription.due",
      "subscription.overdue",
      "payment.failed",
      "support.ticket.created",
      "support.ticket.updated",
      "user.login",
      "api_key.deleted",
    ]) {
      assert.ok(
        exportedEventStrings.includes(requiredHook),
        `Missing webhook event constant: ${requiredHook}`,
      );
    }

    // 3c) Preference opt-out stops email while preserving security-critical events or honoring flags
    fakeSb.state.prefs.notify_on_login = false;
    const beforeOptOut = resendCalls.length;
    await notifMod.notify("user-e2e-1", "user_login", { provider: "google" });
    assert.equal(resendCalls.length, beforeOptOut, "Opted-out notify_on_login should skip email");

    // 3d) Custom Admin Individual & Bulk email send test
    const adminSent = await emailMod.sendCustomAdminEmail({
      to: "alice@example.com",
      recipientUserId: "user-e2e-1",
      subject: "Scheduled Maintenance Window",
      heading: "Scheduled Maintenance",
      message: "Hello Alice,\n\nNo downtime expected.",
      ctaLabel: "View Status",
      ctaUrl: "https://subdns.m2hio.in/status",
      mode: "bulk",
      sentBy: "admin-1",
    });
    assert.equal(adminSent, true);

    const loggedAdmin = fakeSb.inserts.filter((i) => i.table === "email_logs");
    assert.ok(loggedAdmin.length >= lifecycleCases.length + 1);

    // 3d-bis) Promotional major update email builder & send test
    const promoHtml = emailMod.buildMajorUpdatePromoHtml("alice@example.com", "Alice Tester");
    assert.ok(promoHtml.includes("Meet the new, faster SubDNS"));
    assert.ok(promoHtml.includes("Open Dashboard"));
    assert.ok(promoHtml.includes("Explore Silver &amp; Gold"));
    assert.ok(promoHtml.includes("SubDNS CLI v0.3.0"));
    assert.ok(!promoHtml.includes("undefined"));
    const promoSent = await emailMod.sendMajorUpdatePromoEmail({
      to: "alice@example.com",
      recipientUserId: "user-e2e-1",
      recipientName: "Alice Tester",
      mode: "individual",
      sentBy: "admin-1",
    });
    assert.equal(promoSent, true);

    assert.ok(sentSms.length >= 1, "Expected SMS notifications when notify_by_sms=true");

    // 3e) Verify Cashfree CSP rules & Docs unique heading IDs & Unified Plan Pricing
    const proxySrc = fs.readFileSync(path.join(ROOT, "src", "proxy.ts"), "utf-8");
    assert.ok(proxySrc.includes('"frame-src"') && proxySrc.includes("https://sdk.cashfree.com https://api.cashfree.com https://sandbox.cashfree.com"));
    assert.ok(proxySrc.includes("form-action 'self' https://sdk.cashfree.com https://api.cashfree.com https://sandbox.cashfree.com"));
    assert.ok(fs.existsSync(path.join(ROOT, "public", "brand", "subdns-logo.png")));

    const plansMod = loader.loadTs("@/lib/plans");
    assert.equal(plansMod.PLANS.BRONZE.price, 0);
    assert.equal(plansMod.PLANS.BRONZE.maxSubdomains, 5);
    assert.equal(plansMod.PLANS.SILVER.price, 49);
    assert.equal(plansMod.PLANS.SILVER.maxSubdomains, 30);
    assert.equal(plansMod.PLANS.GOLD.price, 149);
    assert.equal(plansMod.PLANS.GOLD.maxSubdomains, 100);
    const mergedSilver = plansMod.mergePlanWithDb(plansMod.PLANS.SILVER, {
      plan_id: "SILVER",
      price: 79,
      features: ["Up to 45 subdomains", "600 DNS records"],
    });
    assert.equal(mergedSilver.price, 79);
    assert.equal(mergedSilver.priceDisplay, "₹79");
    assert.equal(mergedSilver.maxSubdomains, 45);
    assert.equal(mergedSilver.maxDnsRecords, 600);

    console.log(
      `   Passed all 21 templates, ${resendCalls.length} Resend deliveries, ${dispatchedWebhooks.length} webhook dispatches, and ${sentSms.length} SMS dispatches!`,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
