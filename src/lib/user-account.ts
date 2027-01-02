import "server-only";
import { supabase } from "./supabase";
import { deleteDnsRecord } from "./cloudflare";
import { cleanupDomainVerificationsForSubdomains } from "./platform-verifications";

export async function deleteUserAccount(userId: string): Promise<{ success: boolean; error?: string }> {
  const tables = ["subscriptions", "api_keys"] as const;
  for (const table of tables) {
    const { error } = await supabase.from(table).delete().eq("user_id", userId);
    if (error) return { success: false, error: `${table}: ${error.message}` };
  }

  const { data: subdomains } = await supabase
    .from("subdomains")
    .select("*, dns_records(*)")
    .eq("user_id", userId);

  if (subdomains && subdomains.length > 0) {
    const { data: rootDomains } = await supabase.from("root_domains").select("domain, zone_id");
    const zoneByDomain = new Map<string, string>(
      (rootDomains ?? [])
        .filter((r) => typeof r.zone_id === "string" && r.zone_id.trim().length > 0)
        .map((r) => [String(r.domain).toLowerCase(), String(r.zone_id).trim()]),
    );

    for (const subdomain of subdomains) {
      const zoneId = zoneByDomain.get(String(subdomain.domain ?? "").toLowerCase());
      if (!zoneId) {
        return {
          success: false,
          error: `Cloudflare zone_id is not configured for domain "${subdomain.domain}". Account DNS cleanup refused.`,
        };
      }
      if (subdomain.cloudflare_id) {
        try { await deleteDnsRecord(subdomain.cloudflare_id, zoneId); } catch { }
      }
      for (const record of subdomain.dns_records ?? []) {
        if (record.cloudflare_id) {
          try { await deleteDnsRecord(record.cloudflare_id, zoneId); } catch { }
        }
      }
    }

    await cleanupDomainVerificationsForSubdomains({
      subdomainIds: subdomains.map((s) => s.id),
      mode: "delete",
      deleteDnsRecord,
    });
  }

  const { error: subdomainErr } = await supabase.from("subdomains").delete().eq("user_id", userId);
  if (subdomainErr) return { success: false, error: `subdomains: ${subdomainErr.message}` };

  const { error: userErr } = await supabase.from("users").delete().eq("id", userId);
  if (userErr) return { success: false, error: `users: ${userErr.message}` };

  return { success: true };
}
