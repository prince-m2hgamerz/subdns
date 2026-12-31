import "server-only";
import { supabase } from "./supabase";

const DEFAULT_SETTINGS: Record<string, string> = {
  siteName: "SubDNS",
  siteDescription: "Subdomain Management Platform",
  registrationOpen: "true",
  defaultSubdomainLimit: "10",
  maxSubdomainLength: "63",
  payment_mode: "test",
};

const SETTINGS_CACHE_TTL_MS = 30_000;
let cachedSettings: Record<string, string> | null = null;
let cachedSettingsExpiresAt = 0;
let inFlightSettings: Promise<Record<string, string>> | null = null;

export function invalidateSettingsCache(): void {
  cachedSettings = null;
  cachedSettingsExpiresAt = 0;
  inFlightSettings = null;
}

export async function getSettings(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedSettings && now < cachedSettingsExpiresAt) {
    return cachedSettings;
  }
  if (inFlightSettings) {
    return inFlightSettings;
  }

  inFlightSettings = (async () => {
    const { data, error } = await supabase.from("app_settings").select("key, value");

    if (error) throw new Error(`Failed to fetch settings: ${error.message}`);

    const db = Object.fromEntries(
      (data ?? []).map((r: { key: string; value: string }) => [r.key, r.value]),
    );

    const merged = { ...DEFAULT_SETTINGS, ...db };
    cachedSettings = merged;
    cachedSettingsExpiresAt = Date.now() + SETTINGS_CACHE_TTL_MS;
    return merged;
  })().finally(() => {
    inFlightSettings = null;
  });

  return inFlightSettings;
}

export async function updateSetting(key: string, value: string): Promise<Record<string, string>> {
  const { error } = await supabase
    .from("app_settings")
    .upsert({ key, value }, { onConflict: "key" });

  if (error) throw new Error(`Failed to update setting: ${error.message}`);

  invalidateSettingsCache();
  return getSettings();
}

export async function deleteSetting(key: string): Promise<Record<string, string>> {
  const { error } = await supabase.from("app_settings").delete().eq("key", key);

  if (error) throw new Error(`Failed to delete setting: ${error.message}`);

  invalidateSettingsCache();
  return getSettings();
}
