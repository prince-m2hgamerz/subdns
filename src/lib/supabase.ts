import { createClient, type SupabaseClient } from "@supabase/supabase-js";

function createServiceClient(): SupabaseClient {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseServiceRole = process.env.SUPABASE_SERVICE_ROLE;

  if (!supabaseUrl) throw new Error("Missing SUPABASE_URL");
  if (!supabaseServiceRole) throw new Error("Missing SUPABASE_SERVICE_ROLE");

  return createClient(supabaseUrl, supabaseServiceRole, {
    auth: { persistSession: false },
  });
}

const globalForSupabase = globalThis as unknown as {
  supabaseService?: SupabaseClient;
  supabaseAnon?: SupabaseClient | null;
};

function getServiceClient(): SupabaseClient {
  if (!globalForSupabase.supabaseService) {
    globalForSupabase.supabaseService = createServiceClient();
  }
  return globalForSupabase.supabaseService;
}

export const supabaseService: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop, receiver) {
    const client = getServiceClient();
    const value = Reflect.get(client, prop, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

export const supabase = supabaseService;

export function getSupabaseAnon(): SupabaseClient | null {
  if (globalForSupabase.supabaseAnon !== undefined) {
    return globalForSupabase.supabaseAnon;
  }
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseAnonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_PUBLIC ||
    "";

  if (!supabaseUrl || !supabaseAnonKey) {
    globalForSupabase.supabaseAnon = null;
    return null;
  }

  globalForSupabase.supabaseAnon = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false },
  });
  return globalForSupabase.supabaseAnon;
}

export const supabaseAnon = getSupabaseAnon();
