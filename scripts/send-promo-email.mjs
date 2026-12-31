import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";
import pg from "pg";
import { createClient } from "@supabase/supabase-js";

const require = createRequire(import.meta.url);
const ROOT = process.cwd();

function parseEnvFile(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!match) continue;
    let val = match[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (val) out[match[1]] = val;
  }
  return out;
}

function loadEnv() {
  const merged = {
    ...parseEnvFile(path.join(ROOT, ".env")),
    ...parseEnvFile(path.join(ROOT, ".env.local")),
    ...parseEnvFile(path.join(ROOT, ".env.production")),
  };
  for (const [k, v] of Object.entries(merged)) {
    if (!process.env[k]) process.env[k] = v;
  }
  process.env.NEXT_PUBLIC_APP_URL = "https://subdns.m2hio.in";
  process.env.NEXT_PUBLIC_BASE_URL = "https://subdns.m2hio.in";
}

function createTsLoader(mocks) {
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

async function main() {
  loadEnv();

  const args = new Set(process.argv.slice(2));
  const isPreview = args.has("--preview");
  const isSendAll = args.has("--send-all");

  if (!isPreview && !isSendAll) {
    console.error("Usage: node scripts/send-promo-email.mjs [--preview | --send-all]");
    process.exit(1);
  }

  if (!process.env.RESEND_API_KEY || !process.env.DATABASE_URL || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE) {
    throw new Error("Missing required env vars (RESEND_API_KEY, DATABASE_URL, SUPABASE_URL, SUPABASE_SERVICE_ROLE)");
  }

  const supabaseClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE, {
    auth: { persistSession: false },
  });

  const loader = createTsLoader({
    "server-only": {},
    "@/lib/supabase": { supabase: supabaseClient },
    "./supabase": { supabase: supabaseClient },
  });

  const emailMod = loader.loadTs("@/lib/email");
  const pgClient = new pg.Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  await pgClient.connect();

  try {
    const adminRes = await pgClient.query(
      `SELECT id, name, email FROM users WHERE role IN ('ADMIN', 'SUPER_ADMIN') AND email IS NOT NULL ORDER BY created_at ASC LIMIT 1`,
    );
    const adminUser = adminRes.rows[0] || null;
    const sentBy = adminUser?.id || null;

    if (isPreview) {
      const targetEmail = adminUser?.email || "m2hgamerz.prince@gmail.com";
      const ok = await emailMod.sendMajorUpdatePromoEmail({
        to: targetEmail,
        recipientUserId: adminUser?.id || null,
        recipientName: adminUser?.name || "Prince",
        mode: "individual",
        sentBy,
      });
      if (!ok) throw new Error("Preview email send failed");
      console.log(`PREVIEW_SENT_OK recipient=${targetEmail} subject=${JSON.stringify(emailMod.MAJOR_UPDATE_PROMO_SUBJECT)}`);
      return;
    }

    const usersRes = await pgClient.query(`
      SELECT id, name, email
      FROM users
      WHERE email IS NOT NULL
        AND TRIM(email) <> ''
        AND email NOT LIKE 'phone_%@subdns.m2hio.in'
        AND COALESCE(is_banned, false) = false
      ORDER BY created_at ASC
    `);

    const alreadyRes = await pgClient.query(`
      SELECT DISTINCT LOWER(recipient_email) AS email
      FROM email_logs
      WHERE template = 'major_update_promo'
        AND mode = 'bulk'
        AND status = 'sent'
    `);
    const alreadySentSet = new Set(alreadyRes.rows.map((r) => String(r.email)));

    const seen = new Set();
    const recipients = [];
    for (const row of usersRes.rows) {
      const normalized = String(row.email).trim().toLowerCase();
      if (!normalized || !normalized.includes("@") || seen.has(normalized)) continue;
      seen.add(normalized);
      if (alreadySentSet.has(normalized)) continue;
      recipients.push(row);
    }

    console.log(`BULK_START totalEligible=${seen.size} alreadySent=${alreadySentSet.size} queued=${recipients.length}`);

    let sent = 0;
    let failed = 0;

    for (let i = 0; i < recipients.length; i += 1) {
      const r = recipients[i];
      const ok = await emailMod.sendMajorUpdatePromoEmail({
        to: String(r.email).trim(),
        recipientUserId: r.id,
        recipientName: r.name,
        mode: "bulk",
        sentBy,
      });
      if (ok) sent += 1;
      else failed += 1;

      if ((i + 1) % 20 === 0 || i + 1 === recipients.length) {
        console.log(`PROGRESS ${i + 1}/${recipients.length} sent=${sent} failed=${failed}`);
      }
      if (i + 1 < recipients.length) {
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
    }

    console.log(`BULK_DONE sent=${sent} failed=${failed}`);
    if (failed > 0 && sent === 0) {
      process.exit(1);
    }
  } finally {
    await pgClient.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
