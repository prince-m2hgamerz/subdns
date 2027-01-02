import { supabase } from "@/lib/supabase";

const OPTIONAL_CLEANUP_TABLES_SET_NULL = [
  "activities",
  "custom_domains",
  "acme_certificates",
] as const;

const OPTIONAL_CLEANUP_TABLES_DELETE = [
  "certificates",
  "uptime_monitors",
  "subdomain_chunks",
] as const;

function isMissingTableOrColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || "");
  const msg = String(err.message || "");
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    /does not exist|could not find the table/i.test(msg)
  );
}

/**
 * Removes child rows and detaches nullable FK references before deleting a
 * subdomain row so Postgres FK constraints (e.g. `activities_subdomain_id_fkey`,
 * `certificates_subdomain_id_fkey`, `dns_records_subdomain_id_fkey`) never block
 * or silently fail deletion.
 */
export async function deleteSubdomainRows(
  subdomainIds: string[],
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (subdomainIds.length === 0) return { ok: true };

  for (const table of OPTIONAL_CLEANUP_TABLES_SET_NULL) {
    const res = await supabase
      .from(table)
      .update({ subdomain_id: null })
      .in("subdomain_id", subdomainIds);
    if (res?.error && !isMissingTableOrColumnError(res.error)) {
      return { ok: false, error: `Failed clearing ${table} references: ${res.error.message}` };
    }
  }

  for (const table of OPTIONAL_CLEANUP_TABLES_DELETE) {
    const res = await supabase
      .from(table)
      .delete()
      .in("subdomain_id", subdomainIds);
    if (res?.error && !isMissingTableOrColumnError(res.error)) {
      return { ok: false, error: `Failed deleting ${table} records: ${res.error.message}` };
    }
  }

  const dnsRes = await supabase
    .from("dns_records")
    .delete()
    .in("subdomain_id", subdomainIds);
  if (dnsRes?.error) {
    return { ok: false, error: `Failed deleting DNS records: ${dnsRes.error.message}` };
  }

  const subRes = await supabase
    .from("subdomains")
    .delete()
    .in("id", subdomainIds);
  if (subRes?.error) {
    return { ok: false, error: `Failed deleting subdomain: ${subRes.error.message}` };
  }

  return { ok: true };
}
