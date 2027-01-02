import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { processSubscriptionLifecycle } from "@/lib/billing-engine";
import { isAcmeEncryptionConfigured } from "@/lib/crypto-envelope";
import { runCertificateRenewalSweep } from "@/lib/acme-service";
import { runStaleRecordsSweep } from "@/lib/stale-records";
import { runTargetReputationRescan } from "@/lib/url-reputation";

function timingSafeSecretMatch(expected: string, provided: string): boolean {
  const a = Buffer.from(expected, "utf-8");
  const b = Buffer.from(provided, "utf-8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function authorizeCron(req: NextRequest): { ok: true } | { ok: false; response: NextResponse } {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "CRON_SECRET is not configured" },
        { status: 503 },
      ),
    };
  }

  const authHeader = req.headers.get("authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : "";

  if (!token || !timingSafeSecretMatch(cronSecret, token)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  return { ok: true };
}

export interface DailyCronDeps {
  processSubscriptionLifecycle?: typeof processSubscriptionLifecycle;
  isAcmeEncryptionConfigured?: typeof isAcmeEncryptionConfigured;
  runCertificateRenewalSweep?: typeof runCertificateRenewalSweep;
  runStaleRecordsSweep?: typeof runStaleRecordsSweep;
  runTargetReputationRescan?: typeof runTargetReputationRescan;
}

export async function runDailyCronJobs(deps: DailyCronDeps = {}) {
  const errors: Record<string, string> = {};

  let summary: Awaited<ReturnType<typeof processSubscriptionLifecycle>> | Record<string, unknown> = {};
  try {
    summary = await (deps.processSubscriptionLifecycle ?? processSubscriptionLifecycle)();
  } catch (err) {
    errors.subscriptions = err instanceof Error ? err.message : String(err);
    console.error("Subscription lifecycle job in daily cron failed:", err);
  }

  let acme: Awaited<ReturnType<typeof runCertificateRenewalSweep>> | null = null;
  if ((deps.isAcmeEncryptionConfigured ?? isAcmeEncryptionConfigured)()) {
    try {
      acme = await (deps.runCertificateRenewalSweep ?? runCertificateRenewalSweep)();
    } catch (err) {
      errors.acme = err instanceof Error ? err.message : String(err);
      console.error("ACME renewal sweep in daily cron failed:", err);
    }
  }

  let staleRecords: Awaited<ReturnType<typeof runStaleRecordsSweep>> | null = null;
  try {
    staleRecords = await (deps.runStaleRecordsSweep ?? runStaleRecordsSweep)();
  } catch (err) {
    errors.staleRecords = err instanceof Error ? err.message : String(err);
    console.error("Stale DNS lease sweep in daily cron failed:", err);
  }

  let reputationScan: Awaited<ReturnType<typeof runTargetReputationRescan>> | null = null;
  try {
    reputationScan = await (deps.runTargetReputationRescan ?? runTargetReputationRescan)({
      batchSize: 25,
      maxItems: 150,
      timeBudgetMs: 20_000,
    });
  } catch (err) {
    errors.reputationScan = err instanceof Error ? err.message : String(err);
    console.error("Daily URL reputation rescan failed:", err);
  }

  return {
    ok: Object.keys(errors).length === 0,
    ...summary,
    ...(acme ? { acme } : {}),
    ...(staleRecords ? { staleRecords } : {}),
    ...(reputationScan ? { reputationScan } : {}),
    ...(Object.keys(errors).length > 0 ? { errors } : {}),
  };
}

export async function GET(req: NextRequest) {
  const gate = authorizeCron(req);
  if (!gate.ok) return gate.response;

  const result = await runDailyCronJobs();
  return NextResponse.json(result);
}

export async function POST(req: NextRequest) {
  const gate = authorizeCron(req);
  if (!gate.ok) return gate.response;

  const result = await runDailyCronJobs();
  return NextResponse.json(result);
}
