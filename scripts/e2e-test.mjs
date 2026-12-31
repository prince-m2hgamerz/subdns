import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import {
  SubDNS,
  SubdnsClient,
  AuthenticationError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  RateLimitError,
  ValidationError,
  verifyWebhookSignature,
} from "../packages/sdk/dist/index.js";

const EXPECTED_KEY = "subdns_e2e_test_key_0123456789";

function createMockApiServer() {
  const requests = [];
  let retryCounter = 0;

  const state = {
    subdomains: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        userId: "user-1",
        name: "existing-app",
        domain: "m2hio.in",
        target: "origin.example.com",
        type: "CNAME",
        proxied: false,
        dnsMode: "STANDARD",
        nameservers: null,
        status: "ACTIVE",
        cloudflareId: "cf-sub-1",
        dnsRecords: [
          {
            id: "rec-1",
            subdomainId: "11111111-1111-4111-8111-111111111111",
            type: "TXT",
            name: "_verify",
            content: "initial",
            ttl: 300,
            priority: null,
            proxied: false,
            cloudflareId: "cf-rec-1",
            createdAt: "2026-12-01T00:00:00.000Z",
          },
        ],
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
    ],
    webhooks: [
      {
        id: "wh-1",
        user_id: "user-1",
        url: "https://hooks.example.com/subdns",
        events: ["subdomain.created", "dns.updated"],
        is_active: true,
        max_retries: 3,
        last_sent_at: null,
        last_status: null,
        created_at: "2026-12-01T00:00:00.000Z",
      },
    ],
  };

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const rawBody = Buffer.concat(chunks).toString("utf-8");
    const body = rawBody ? JSON.parse(rawBody) : null;
    const urlObj = new URL(req.url || "/", "http://127.0.0.1");
    const reqPath = urlObj.pathname;

    requests.push({ method: req.method, path: reqPath, query: urlObj.search, body });

    const json = (status, data, extraHeaders = {}) => {
      res.writeHead(status, { "Content-Type": "application/json", ...extraHeaders });
      res.end(JSON.stringify(data));
    };

    // Public endpoints
    if (req.method === "GET" && reqPath === "/api/status-page") {
      return json(200, { status: "operational", uptime: 99.99 });
    }
    if (req.method === "GET" && reqPath === "/api/verify") {
      return json(200, {
        valid: true,
        certificate: {
          certId: urlObj.searchParams.get("cert") || "cert-1",
          ownerName: "Test Owner",
          ownerEmail: "te***@example.com",
          subdomain: "existing-app",
          domain: "m2hio.in",
          fullDomain: "existing-app.m2hio.in",
          target: "origin.example.com",
          status: "ACTIVE",
          dnsMode: "STANDARD",
          issuedAt: "2026-12-01T00:00:00.000Z",
        },
      });
    }

    // Auth guard for protected routes
    const auth = req.headers.authorization || "";
    if (auth !== `Bearer ${EXPECTED_KEY}`) {
      return json(401, { error: "Invalid API key" });
    }

    // Forced error test endpoints
    if (reqPath === "/api/subdomains/err-403") return json(403, { error: "Forbidden test" });
    if (reqPath === "/api/subdomains/err-404") return json(404, { error: "Not found test" });
    if (reqPath === "/api/subdomains/err-409") return json(409, { error: "Conflict test" });
    if (reqPath === "/api/subdomains/err-400") return json(400, { error: "Validation test" });
    if (reqPath === "/api/subdomains/err-429-once") {
      retryCounter += 1;
      if (retryCounter === 1) {
        return json(429, { error: "Slow down" }, { "Retry-After": "0" });
      }
      return json(200, { subdomain: state.subdomains[0] });
    }
    if (reqPath === "/api/subdomains/err-429-always") {
      return json(429, { error: "Rate limited" }, { "Retry-After": "5", "X-RateLimit-Reset": "2026-12-31T00:00:00Z" });
    }

    // Domains
    if (req.method === "GET" && reqPath === "/api/domains") {
      return json(200, { domains: ["m2hio.in", "subdns.dev"], defaultDomain: "m2hio.in" });
    }

    // Subdomains
    if (req.method === "GET" && reqPath === "/api/subdomains") {
      return json(200, { subdomains: state.subdomains });
    }
    if (req.method === "POST" && reqPath === "/api/subdomains") {
      const sub = {
        id: "22222222-2222-4222-8222-222222222222",
        userId: "user-1",
        name: body.name,
        domain: body.domain,
        target: body.target || "",
        type: body.type || "CNAME",
        proxied: Boolean(body.proxied),
        dnsMode: body.dnsMode || "STANDARD",
        nameservers: body.nameservers || null,
        status: "ACTIVE",
        cloudflareId: "cf-sub-2",
        dnsRecords: [],
        createdAt: "2026-12-31T00:00:00.000Z",
        updatedAt: "2026-12-31T00:00:00.000Z",
      };
      state.subdomains.push(sub);
      return json(201, { subdomain: sub });
    }
    if (req.method === "POST" && reqPath === "/api/subdomains/bulk-delete") {
      return json(200, { success: true, deleted: body.ids.length });
    }
    if (reqPath.startsWith("/api/subdomains/")) {
      const parts = reqPath.split("/").filter(Boolean);
      const id = decodeURIComponent(parts[2]);
      if (parts[3] === "ownership-certificate" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/pdf" });
        res.end(Buffer.from("%PDF-1.4 mock certificate"));
        return;
      }
      const sub = state.subdomains.find((s) => s.id === id);
      if (!sub) return json(404, { error: "Not found" });
      if (req.method === "GET") return json(200, { subdomain: sub });
      if (req.method === "PATCH") {
        Object.assign(sub, body);
        return json(200, { subdomain: sub });
      }
      if (req.method === "DELETE") {
        state.subdomains = state.subdomains.filter((s) => s.id !== id);
        return json(200, { success: true });
      }
    }

    // DNS Records
    if (req.method === "POST" && reqPath === "/api/dns") {
      const rec = {
        id: "rec-new-1",
        subdomainId: body.subdomainId,
        type: body.type,
        name: body.name || "@",
        content: body.content,
        ttl: body.ttl ?? 1,
        priority: body.priority ?? null,
        proxied: Boolean(body.proxied),
        cloudflareId: "cf-new-1",
        createdAt: "2026-12-31T00:00:00.000Z",
      };
      const parent = state.subdomains.find((s) => s.id === body.subdomainId);
      if (parent) parent.dnsRecords.push(rec);
      return json(201, { record: rec });
    }
    if (req.method === "POST" && reqPath === "/api/dns/bulk-delete") {
      return json(200, { success: true, deleted: body.ids.length });
    }
    if (reqPath.startsWith("/api/dns/")) {
      const parts = reqPath.split("/").filter(Boolean);
      const id = decodeURIComponent(parts[2]);
      if (parts[3] === "propagation" && req.method === "GET") {
        return json(200, { propagated: true, status: "resolved", domain: urlObj.searchParams.get("domain") });
      }
      if (req.method === "PATCH") {
        return json(200, {
          record: {
            id,
            subdomainId: "11111111-1111-4111-8111-111111111111",
            type: "TXT",
            name: "_verify",
            content: body.content ?? "updated",
            ttl: body.ttl ?? 300,
            priority: null,
            proxied: Boolean(body.proxied),
            cloudflareId: "cf-rec-1",
            createdAt: "2026-12-01T00:00:00.000Z",
          },
        });
      }
      if (req.method === "DELETE") {
        return json(200, { success: true });
      }
    }

    // API Keys
    if (req.method === "GET" && reqPath === "/api/api-keys") {
      return json(200, { keys: [{ id: "key-1", name: "ci", key: "subdns_e2e...", scopes: [], description: "", expiresAt: null, lastUsed: null, createdAt: "2026-12-01T00:00:00.000Z" }] });
    }
    if (req.method === "POST" && reqPath === "/api/api-keys") {
      return json(201, { key: { id: "key-2", name: body.name, key: "subdns_created_secret", scopes: body.scopes || [], description: body.description || "", expiresAt: null, lastUsed: null, createdAt: "2026-12-31T00:00:00.000Z" } });
    }
    if ((req.method === "PUT" || req.method === "DELETE") && reqPath.startsWith("/api/api-keys/")) {
      return json(200, { success: true });
    }

    // Webhooks
    if (req.method === "GET" && reqPath === "/api/webhooks") {
      return json(200, { webhooks: state.webhooks, total: state.webhooks.length, limit: 5 });
    }
    if (req.method === "POST" && reqPath === "/api/webhooks") {
      return json(201, { id: "wh-2", user_id: "user-1", url: body.url, events: body.events, is_active: true, max_retries: 3, last_sent_at: null, last_status: null, created_at: "2026-12-31T00:00:00.000Z" });
    }
    if (req.method === "GET" && reqPath === "/api/webhooks/deliveries") {
      return json(200, [{ id: "del-1", webhook_id: "wh-1", event: "subdomain.created", url: "https://hooks.example.com/subdns", status: 200, duration_ms: 42, created_at: "2026-12-31T00:00:00.000Z" }]);
    }
    if (reqPath.startsWith("/api/webhooks/")) {
      const parts = reqPath.split("/").filter(Boolean);
      const id = parts[2];
      if (parts[3] === "test" && req.method === "POST") {
        return json(200, { ok: true, status: 200, durationMs: 18 });
      }
      if (parts[3] === "deliveries" && req.method === "GET") {
        return json(200, [{ id: "del-2", webhook_id: id, event: "dns.updated", url: "https://hooks.example.com/subdns", status: 200, duration_ms: 21, created_at: "2026-12-31T00:00:00.000Z" }]);
      }
      if (req.method === "GET") return json(200, state.webhooks[0]);
      if (req.method === "PATCH") return json(200, { ...state.webhooks[0], ...body });
      if (req.method === "DELETE") return json(200, { success: true });
    }

    // Uptime
    if (req.method === "GET" && reqPath === "/api/uptime") {
      return json(200, { success: true, data: [{ id: "up-1", userId: "user-1", subdomainId: "11111111-1111-4111-8111-111111111111", label: "Web", url: "https://existing-app.m2hio.in", checkInterval: 300, timeout: 5000, isActive: true, lastStatus: "UP", lastCheckedAt: null, uptimePercentage: 100, subdomainName: "existing-app", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" }] });
    }
    if (req.method === "POST" && reqPath === "/api/uptime") {
      return json(201, { success: true, data: { id: "up-2", ...body, isActive: true } });
    }
    if (reqPath.startsWith("/api/uptime/")) {
      return json(200, { success: true, status: "UP" });
    }

    // Custom Domains
    if (req.method === "GET" && reqPath === "/api/custom-domains") {
      return json(200, { success: true, data: [{ id: "cd-1", userId: "user-1", domain: "custom.example.org", subdomainId: null, verificationToken: "tok", verificationStatus: "verified", sslStatus: "active", subdomainName: null, createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" }] });
    }
    if (req.method === "POST" && reqPath === "/api/custom-domains") {
      return json(201, { success: true, data: { id: "cd-2", domain: body.domain, verificationStatus: "pending" } });
    }
    if (reqPath.startsWith("/api/custom-domains/")) {
      return json(200, { success: true });
    }

    // DDNS & Analytics
    if (req.method === "GET" && reqPath === "/api/ddns/update") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end(`good ${urlObj.searchParams.get("myip") || "203.0.113.5"}\n`);
      return;
    }
    if (req.method === "GET" && reqPath === "/api/analytics/dns") {
      return json(200, { success: true, totalQueries: 420 });
    }

    // User, KYC, Agreements, Activity
    if (req.method === "GET" && reqPath === "/api/user/plan") {
      return json(200, { plan: "GOLD" });
    }
    if (req.method === "PATCH" && reqPath === "/api/user/profile") {
      return json(200, { success: true });
    }
    if (req.method === "GET" && reqPath === "/api/user/notification-preferences") {
      return json(200, { notify_on_login: true, notify_by_sms: false });
    }
    if (req.method === "PUT" && reqPath === "/api/user/notification-preferences") {
      return json(200, { notify_on_login: false, notify_by_sms: false, ...body });
    }
    if (req.method === "GET" && reqPath === "/api/user/kyc") {
      return json(200, { verification: { id: "kyc-1", verification_status: "verified" } });
    }
    if (req.method === "POST" && reqPath === "/api/user/kyc") {
      return json(201, { verification: { id: "kyc-1", verification_status: "pending", full_name: body.fullName } });
    }
    if (req.method === "GET" && reqPath === "/api/user/agreements") {
      return json(200, { agreements: [{ id: "ag-1", agreement_type: "terms_of_service" }] });
    }
    if (req.method === "POST" && reqPath === "/api/user/agreements") {
      return json(201, { agreement: { id: "ag-2", agreement_type: body.agreementType } });
    }
    if (req.method === "GET" && reqPath === "/api/activity") {
      return json(200, {
        activities: [{ id: "act-1", event: "SUBDOMAIN_CREATED", metadata: { name: "existing-app" }, createdAt: "2026-12-31T00:00:00.000Z" }],
        pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
      });
    }

    return json(404, { error: `Unhandled route: ${req.method} ${reqPath}` });
  });

  return { server, requests };
}

async function runSdkTests(baseUrl, requests) {
  const workspacePkg = await import("@subdns/sdk");
  assert.equal(workspacePkg.SubDNS, SubDNS, "Workspace import '@subdns/sdk' should resolve cleanly");
  console.log("1) Testing @subdns/sdk (dist + workspace package)...");

  // Normalize trailing /api/
  const client = new SubDNS({ apiKey: EXPECTED_KEY, baseUrl: `${baseUrl}/api/` });
  const legacyClient = new SubdnsClient({ apiKey: EXPECTED_KEY, baseUrl, maxRetries: 0 });

  const domains = await client.domains.list();
  assert.deepEqual(domains.domains, ["m2hio.in", "subdns.dev"]);
  assert.equal(domains.defaultDomain, "m2hio.in");

  const initialSubs = await client.subdomains.list();
  assert.equal(initialSubs.length, 1);

  const created = await client.subdomains.create({
    name: "sdk-app",
    domain: "m2hio.in",
    type: "CNAME",
    target: "edge.vercel-dns.com",
  });
  assert.equal(created.name, "sdk-app");
  assert.equal(created.domain, "m2hio.in");

  const fetched = await client.subdomains.get(created.id);
  assert.equal(fetched.id, created.id);

  const updated = await client.subdomains.update(created.id, { proxied: true });
  assert.equal(updated.proxied, true);

  // Test both `value` legacy alias and `content` on DNS records
  const rec = await client.dns.create({
    subdomainId: created.id,
    type: "TXT",
    name: "_verify",
    value: "sdk-verification-token",
    ttl: 300,
  });
  assert.equal(rec.content, "sdk-verification-token");

  const dnsList = await client.dns.list(created.id);
  assert.equal(dnsList.length, 1);

  const recUpdated = await client.dns.update(rec.id, { content: "updated-tok", ttl: 600 });
  assert.equal(recUpdated.content, "updated-tok");

  const prop = await client.dns.checkPropagation(rec.id, "sdk-app.m2hio.in");
  assert.equal(prop.propagated, true);

  await client.dns.delete(rec.id);
  const bulkDns = await client.dns.bulkDelete([rec.id]);
  assert.equal(bulkDns.deleted, 1);

  const certPdf = await client.subdomains.ownershipCertificate(created.id);
  assert.ok(certPdf.byteLength > 10);

  const certVerify = await client.verifyCertificate("cert-123");
  assert.equal(certVerify.valid, true);

  // API keys, Webhooks, Uptime, Custom Domains, DDNS, Analytics, User, Activity
  const keys = await client.apiKeys.list();
  assert.equal(keys.length, 1);
  const newKey = await client.apiKeys.create({ name: "ci-runner" });
  assert.equal(newKey.key, "subdns_created_secret");
  await client.apiKeys.update(newKey.id, { description: "updated" });
  await client.apiKeys.delete(newKey.id);

  const whList = await client.webhooks.list();
  assert.equal(whList.webhooks.length, 1);
  const whCreated = await client.webhooks.create({
    url: "https://hooks.example.com/new",
    events: ["subdomain.created"],
  });
  assert.equal(whCreated.id, "wh-2");
  await client.webhooks.update("wh-1", { is_active: false });
  const whTest = await client.webhooks.test("wh-1");
  assert.equal(whTest.status, 200);
  const deliveries = await client.webhooks.deliveries("wh-1");
  assert.equal(deliveries.length, 1);
  await client.webhooks.delete("wh-2");

  const monitors = await client.uptime.list();
  assert.equal(monitors.length, 1);
  const newMon = await client.uptime.create({
    subdomainId: created.id,
    label: "Health",
    url: "https://sdk-app.m2hio.in/health",
  });
  assert.equal(newMon.id, "up-2");
  await client.uptime.runCheck("up-1");
  await client.uptime.delete("up-1");

  const customDomains = await client.customDomains.list();
  assert.equal(customDomains.length, 1);
  const cdAdded = await client.customDomains.add({ domain: "edge.company.com" });
  assert.equal(cdAdded.id, "cd-2");
  await client.customDomains.verify("cd-2");
  await client.customDomains.delete("cd-2");

  const ddnsRes = await client.ddns.update({ hostname: "sdk-app.m2hio.in", ip: "198.51.100.10" });
  assert.equal(ddnsRes.code, "good");
  assert.equal(ddnsRes.ip, "198.51.100.10");

  const analytics = await client.analytics.dns(14);
  assert.equal(analytics.totalQueries, 420);

  assert.equal((await client.user.getPlan()).plan, "GOLD");
  await client.user.updateProfile({ name: "Tester" });
  await client.user.updateNotificationPreferences({ notify_on_login: false });
  assert.equal((await client.user.getKyc())?.verification_status, "verified");
  await client.user.submitKyc({
    fullName: "Test User",
    dateOfBirth: "1995-01-01",
    address: "123 St",
    phone: "+15550001111",
    purpose: "Testing",
  });
  assert.equal((await client.user.listAgreements()).length, 1);
  await client.user.acceptAgreement("terms_of_service");
  const acts = await client.activity.list(1, 10);
  assert.equal(acts.activities.length, 1);

  await client.subdomains.delete(created.id);
  await client.subdomains.bulkDelete([created.id]);

  // Verify no /v1 paths were ever requested
  const badV1 = requests.filter((r) => r.path.startsWith("/v1"));
  assert.equal(badV1.length, 0, "SDK must not call /v1 endpoints");

  // Retry on 429 test
  const recovered = await client.subdomains.get("err-429-once");
  assert.equal(recovered.name, "existing-app");

  // Error classes tests
  const unauthClient = new SubDNS({ apiKey: "subdns_wrong", baseUrl, maxRetries: 0 });
  await assert.rejects(() => unauthClient.domains.list(), AuthenticationError);
  await assert.rejects(() => legacyClient.subdomains.get("err-403"), ForbiddenError);
  await assert.rejects(() => legacyClient.subdomains.get("err-404"), NotFoundError);
  await assert.rejects(() => legacyClient.subdomains.get("err-409"), ConflictError);
  await assert.rejects(() => legacyClient.subdomains.get("err-400"), ValidationError);
  await assert.rejects(() => legacyClient.subdomains.get("err-429-always"), RateLimitError);

  // Webhook HMAC verification tests
  const rawWebhookPayload = JSON.stringify({ event: "subdomain.created", id: "sub-1" });
  const secret = "whsec_super_secret";
  const hexSig = crypto.createHmac("sha256", secret).update(rawWebhookPayload).digest("hex");
  assert.equal(await verifyWebhookSignature(rawWebhookPayload, hexSig, secret), true);
  assert.equal(await verifyWebhookSignature(rawWebhookPayload, `sha256=${hexSig}`, secret), true);
  assert.equal(await verifyWebhookSignature(rawWebhookPayload + "tamper", hexSig, secret), false);
  assert.equal(await verifyWebhookSignature(rawWebhookPayload, hexSig, "wrong_secret"), false);

  console.log("   @subdns/sdk E2E passed cleanly!");
}

async function runCliTests(baseUrl) {
  console.log("2) Testing @subdns/cli (compiled cli/dist/index.js)...");

  const cliEntry = path.resolve("cli/dist/index.js");
  const sandboxHome = fs.mkdtempSync(path.join(os.tmpdir(), "subdns-cli-e2e-"));

  const runCli = (args, extraEnv = {}) =>
    new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [cliEntry, ...args], {
        env: {
          ...process.env,
          HOME: sandboxHome,
          USERPROFILE: sandboxHome,
          APPDATA: path.join(sandboxHome, "AppData", "Roaming"),
          LOCALAPPDATA: path.join(sandboxHome, "AppData", "Local"),
          NO_COLOR: "1",
          ...extraEnv,
        },
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => (stdout += d.toString()));
      child.stderr.on("data", (d) => (stderr += d.toString()));
      child.on("error", reject);
      child.on("close", (code) => {
        if (code !== 0) {
          reject(
            new Error(
              `CLI failed (${args.join(" ")}) exit=${code}\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`,
            ),
          );
          return;
        }
        resolve(stdout.trim());
      });
    });

  try {
    const versionOut = await runCli(["--version"]);
    assert.equal(versionOut, "0.3.0");

    const helpOut = await runCli(["--help"]);
    for (const expectedCmd of ["login", "whoami", "domains", "create", "update", "webhooks", "dns"]) {
      assert.ok(helpOut.includes(expectedCmd), `Expected command ${expectedCmd} in --help`);
    }

    // Login (both --key and single-dash -key) & config persistence inside isolated temp home
    await runCli(["login", "--key", EXPECTED_KEY, "--url", baseUrl]);
    const cfg = JSON.parse(await runCli(["config", "--json"]));
    assert.equal(cfg.baseUrl, baseUrl);
    assert.equal(cfg.defaultDomain, "m2hio.in");

    await runCli(["login", "-key", EXPECTED_KEY, "--url", baseUrl]);
    await runCli(["login", EXPECTED_KEY, "--url", baseUrl]);

    // whoami, status, domains using saved config (no env overrides)
    const whoami = JSON.parse(await runCli(["whoami", "--json"]));
    assert.equal(whoami.authenticated, true);
    assert.equal(whoami.plan, "GOLD");

    const domains = JSON.parse(await runCli(["domains", "--json"]));
    assert.deepEqual(domains.domains, ["m2hio.in", "subdns.dev"]);

    // Logout removes stored config
    await runCli(["logout"]);

    // Now test env var auth (SUBDNS_API_KEY + SUBDNS_API_URL) across subdomain/DNS/webhook/logs flows
    const envAuth = { SUBDNS_API_KEY: EXPECTED_KEY, SUBDNS_API_URL: baseUrl };

    const createdSub = JSON.parse(
      await runCli(
        ["create", "cli-preview", "--type", "CNAME", "--target", "preview.vercel-dns.com", "--json"],
        envAuth,
      ),
    );
    assert.equal(createdSub.name, "cli-preview");
    assert.equal(createdSub.domain, "m2hio.in");

    const listedSubs = JSON.parse(await runCli(["ls", "--json"], envAuth));
    assert.ok(listedSubs.some((s) => s.name === "cli-preview"));

    const infoSub = JSON.parse(await runCli(["info", "cli-preview", "--json"], envAuth));
    assert.equal(infoSub.id, createdSub.id);

    const updatedSub = JSON.parse(
      await runCli(["update", "cli-preview", "--proxied", "--json"], envAuth),
    );
    assert.equal(updatedSub.proxied, true);

    const addedDns = JSON.parse(
      await runCli(
        ["dns", "add", "cli-preview", "--type", "TXT", "--name", "_cli", "--value", "cli-ok", "--ttl", "300", "--json"],
        envAuth,
      ),
    );
    assert.equal(addedDns.content, "cli-ok");

    const dnsRecords = JSON.parse(await runCli(["dns", "list", "cli-preview", "--json"], envAuth));
    assert.ok(dnsRecords.length >= 1);

    const updatedDns = JSON.parse(
      await runCli(["dns", "update", addedDns.id, "--value", "cli-ok-2", "--ttl", "600", "--json"], envAuth),
    );
    assert.equal(updatedDns.content, "cli-ok-2");

    const prop = JSON.parse(
      await runCli(["dns", "propagation", addedDns.id, "--domain", "cli-preview.m2hio.in", "--json"], envAuth),
    );
    assert.equal(prop.propagated, true);

    const deletedDns = JSON.parse(await runCli(["dns", "rm", addedDns.id, "--yes", "--json"], envAuth));
    assert.equal(deletedDns.deleted, true);

    const hooks = JSON.parse(await runCli(["webhooks", "list", "--json"], envAuth));
    assert.equal(hooks.webhooks.length, 1);

    const hookTest = JSON.parse(await runCli(["webhooks", "test", "wh-1", "--json"], envAuth));
    assert.equal(hookTest.status, 200);

    const logs = JSON.parse(await runCli(["logs", "--limit", "5", "--json"], envAuth));
    assert.equal(logs.activities.length, 1);

    const released = JSON.parse(await runCli(["release", "cli-preview", "--yes", "--json"], envAuth));
    assert.equal(released.deleted, true);

    console.log("   @subdns/cli E2E passed cleanly!");

    // Also test globally installed `subdns` binary on PATH
    const runGlobalCli = (args, extraEnv = {}) =>
      new Promise((resolve, reject) => {
        const cmd = process.platform === "win32" ? "cmd.exe" : "subdns";
        const cmdArgs = process.platform === "win32" ? ["/d", "/s", "/c", "subdns", ...args] : args;
        const child = spawn(cmd, cmdArgs, {
          env: {
            ...process.env,
            HOME: sandboxHome,
            USERPROFILE: sandboxHome,
            APPDATA: path.join(sandboxHome, "AppData", "Roaming"),
            LOCALAPPDATA: path.join(sandboxHome, "AppData", "Local"),
            NO_COLOR: "1",
            ...extraEnv,
          },
        });
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (d) => (stdout += d.toString()));
        child.stderr.on("data", (d) => (stderr += d.toString()));
        child.on("error", reject);
        child.on("close", (code) => {
          if (code !== 0) {
            reject(
              new Error(
                `Global subdns failed (${args.join(" ")}) exit=${code}\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`,
              ),
            );
            return;
          }
          resolve(stdout.trim());
        });
      });

    assert.equal(await runGlobalCli(["--version"]), "0.3.0");
    await runGlobalCli(["login", "--key", EXPECTED_KEY, "--url", baseUrl]);
    await runGlobalCli(["login", "-key", EXPECTED_KEY, "--url", baseUrl]);
    const globalWhoami = JSON.parse(await runGlobalCli(["whoami", "--json"]));
    assert.equal(globalWhoami.authenticated, true);
    assert.equal(globalWhoami.plan, "GOLD");
    await runGlobalCli(["logout"]);
    console.log("   Global installed `subdns` binary E2E passed cleanly!");
  } finally {
    fs.rmSync(sandboxHome, { recursive: true, force: true });
  }
}

async function main() {
  const { server, requests } = createMockApiServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    await runSdkTests(baseUrl, requests);
    await runCliTests(baseUrl);
    console.log("ALL SDK + CLI E2E TESTS PASSED!");
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
