import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import * as nodeModule from "node:module";

const ROOT = process.cwd();
const MOCK_SUPABASE_ID = "subdns-mock://supabase";
const MOCK_NEXT_SERVER_ID = "subdns-mock://next-server";
const MOCK_SERVER_ONLY_ID = "subdns-mock://server-only";

let dbRoundTrips = 0;
const DB_DELAY_MS = 8;

const delay = () => new Promise((r) => setTimeout(r, DB_DELAY_MS));

const futureValid = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString();
const mockDb: Record<string, Array<Record<string, unknown>>> = {
  users: [{ id: "u_gold", plan: "GOLD", email: "gold@test.local" }],
  subscriptions: [
    {
      id: "sub_1",
      user_id: "u_gold",
      plan: "GOLD",
      status: "ACTIVE",
      order_id: "ord_1",
      order_amount: 149,
      paid_at: new Date(Date.now() - 5 * 86400_000).toISOString(),
      expires_at: futureValid,
      due_notified_at: null,
      overdue_notified_at: null,
      failed_notified_at: null,
      created_at: new Date(Date.now() - 5 * 86400_000).toISOString(),
    },
  ],
  plan_configs: [
    { plan_id: "BRONZE", name: "Bronze", price: 0, features: ["5 subdomains", "50 DNS records", "3 API keys"] },
    { plan_id: "SILVER", name: "Silver", price: 49, features: ["30 subdomains", "500 DNS records", "10 API keys"] },
    { plan_id: "GOLD", name: "Gold", price: 149, features: ["100 subdomains", "2500 DNS records", "25 API keys"] },
  ],
  app_settings: [
    { key: "siteName", value: "SubDNS" },
    { key: "maxSubdomainLength", value: "63" },
    { key: "payment_mode", value: "live" },
  ],
  subdomains: Array.from({ length: 12 }, (_, i) => ({ id: `sd_${i}` })),
  dns_records: Array.from({ length: 24 }, (_, i) => ({ id: `rec_${i}` })),
  site_stats: [{ id: "global", website_visits: 2143 }],
};

function makeMockSupabase() {
  return {
    rpc: async () => {
      dbRoundTrips += 1;
      await delay();
      return { data: 2144, error: null };
    },
    from: (table: string) => {
      const filters: Array<{ type: string; col: string; val: unknown }> = [];
      let op = "select";
      let singleMode: string | null = null;
      let countMode = false;

      const exec = async () => {
        dbRoundTrips += 1;
        await delay();
        const rows = mockDb[table] || [];
        if (op === "upsert" || op === "update" || op === "insert") {
          return { data: rows[0] || null, error: null };
        }
        const filtered = rows.filter((row) =>
          filters.every((f) => {
            if (f.type === "eq") return row[f.col] === f.val;
            if (f.type === "neq") return row[f.col] !== f.val;
            if (f.type === "lt") return row[f.col] != null && String(row[f.col]) < String(f.val);
            if (f.type === "gt") return row[f.col] != null && String(row[f.col]) > String(f.val);
            if (f.type === "lte") return row[f.col] != null && String(row[f.col]) <= String(f.val);
            if (f.type === "gte") return row[f.col] != null && String(row[f.col]) >= String(f.val);
            return true;
          }),
        );
        if (singleMode === "single" || singleMode === "maybeSingle") {
          return { data: filtered[0] || null, error: null };
        }
        return { data: filtered, count: countMode ? filtered.length : undefined, error: null };
      };

      const q: Record<string, unknown> = {
        select(_c?: string, opts?: { count?: string }) {
          if (opts?.count) countMode = true;
          return q;
        },
        upsert() { op = "upsert"; return q; },
        update() { op = "update"; return q; },
        insert() { op = "insert"; return q; },
        eq(col: string, val: unknown) { filters.push({ type: "eq", col, val }); return q; },
        neq(col: string, val: unknown) { filters.push({ type: "neq", col, val }); return q; },
        lt(col: string, val: unknown) { filters.push({ type: "lt", col, val }); return q; },
        gt(col: string, val: unknown) { filters.push({ type: "gt", col, val }); return q; },
        lte(col: string, val: unknown) { filters.push({ type: "lte", col, val }); return q; },
        gte(col: string, val: unknown) { filters.push({ type: "gte", col, val }); return q; },
        in() { return q; },
        is() { return q; },
        order() { return q; },
        limit() { return q; },
        single() { singleMode = "single"; return exec(); },
        maybeSingle() { singleMode = "maybeSingle"; return exec(); },
        then(res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) {
          return exec().then(res, rej);
        },
      };
      return q;
    },
  };
}

const g = globalThis as typeof globalThis & { __subdnsMockSupabase?: ReturnType<typeof makeMockSupabase> };
g.__subdnsMockSupabase = makeMockSupabase();

function resolveLocalFile(basePath: string) {
  for (const ext of ["", ".ts", ".tsx", ".js", ".mjs"]) {
    const full = basePath + ext;
    if (fs.existsSync(full) && fs.statSync(full).isFile()) return pathToFileURL(full).href;
  }
  const idx = path.join(basePath, "index.ts");
  if (fs.existsSync(idx)) return pathToFileURL(idx).href;
  return null;
}

interface ModuleHookContext {
  parentURL?: string;
}
type RegisterHooksFn = (hooks: {
  resolve: (
    specifier: string,
    context: ModuleHookContext,
    nextResolve: (s: string, c: ModuleHookContext) => unknown,
  ) => unknown;
  load: (
    url: string,
    context: ModuleHookContext,
    nextLoad: (u: string, c: ModuleHookContext) => unknown,
  ) => unknown;
}) => void;

const registerHooks = (nodeModule as unknown as { registerHooks: RegisterHooksFn }).registerHooks;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { shortCircuit: true, url: MOCK_SERVER_ONLY_ID };
    if (specifier === "next/server") return { shortCircuit: true, url: MOCK_NEXT_SERVER_ID };
    if (specifier === "@/lib/supabase" || (specifier === "./supabase" && context.parentURL?.includes("/src/lib/"))) {
      return { shortCircuit: true, url: MOCK_SUPABASE_ID };
    }
    if (specifier.startsWith("@/")) {
      const url = resolveLocalFile(path.join(ROOT, "src", specifier.slice(2)));
      if (url) return { shortCircuit: true, url };
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const url = resolveLocalFile(path.resolve(parentDir, specifier));
      if (url) return { shortCircuit: true, url };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === MOCK_SERVER_ONLY_ID) {
      return { shortCircuit: true, format: "module", source: "export {};" };
    }
    if (url === MOCK_NEXT_SERVER_ID) {
      return {
        shortCircuit: true,
        format: "module",
        source: `
          export class NextResponse extends Response {
            static json(body, init = {}) {
              return new Response(JSON.stringify(body), {
                status: init.status || 200,
                headers: { "Content-Type": "application/json", ...(init.headers || {}) },
              });
            }
          }
          export class NextRequest extends Request {}
        `,
      };
    }
    if (url === MOCK_SUPABASE_ID) {
      return {
        shortCircuit: true,
        format: "module",
        source: `export const supabase = globalThis.__subdnsMockSupabase;`,
      };
    }
    return nextLoad(url, context);
  },
});

const plansServer = await import("@/lib/plans-server");
const subscription = await import("@/lib/subscription");
const settingsStore = await import("@/lib/settings-store");
const statsRoute = await import("@/app/api/stats/public/route");
const emailMod = await import("@/lib/email");
const blogMod = await import("@/lib/blog");

const start = performance.now();
dbRoundTrips = 0;

// Workload 1: Plan & app settings lookups across 16 API calls
for (let i = 0; i < 16; i++) {
  const [gold, cfg] = await Promise.all([
    plansServer.getLivePlan("GOLD"),
    settingsStore.getSettings(),
  ]);
  assert.equal(gold.price, 149);
  assert.equal(cfg.maxSubdomainLength, "63");
}

// Workload 2: Plan feature & effective plan checks across 12 authenticated API requests
for (let i = 0; i < 12; i++) {
  const gate = await subscription.checkPlanFeature("u_gold", "webhooks");
  assert.equal(gate.ok, true);
}

// Workload 3: Footer public stats route across 10 page loads
for (let i = 0; i < 10; i++) {
  const res = await statsRoute.GET();
  const data = await res.json();
  assert.equal(data.users, 1);
}

// Workload 4: Blog reading time & email rendering throughput
let totalMin = 0;
for (let i = 0; i < 10; i++) {
  for (const post of blogMod.posts) {
    totalMin += blogMod.getReadMinutes(post.content);
  }
  const html = emailMod.buildMajorUpdatePromoHtml("user@example.com", "Alice");
  assert.ok(html.includes("Meet the new, faster SubDNS"));
}

const elapsedMs = Math.round(performance.now() - start);
console.log(JSON.stringify({ elapsedMs, dbRoundTrips, totalMin }));
