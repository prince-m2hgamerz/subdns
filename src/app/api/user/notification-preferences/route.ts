import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getUserId } from "@/lib/get-user-id";

const corePrefs = {
  notify_by_sms: false,
  notify_on_subdomain_created: true,
  notify_on_dns_created: true,
  notify_on_dns_updated: true,
  notify_on_subdomain_down: true,
  notify_on_account_banned: true,
  notify_on_plan_changed: true,
  notify_on_report_status: true,
  notify_on_api_key_created: true,
};

const defaultPrefs = {
  ...corePrefs,
  notify_on_login: true,
  notify_on_subdomain_updated: true,
  notify_on_subdomain_deleted: true,
  notify_on_dns_deleted: true,
  notify_on_api_key_deleted: true,
  notify_on_subscription_due: true,
};

const prefColumns = Object.keys(defaultPrefs);
const coreColumns = Object.keys(corePrefs);

function isMissingColumnError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return err.code === "PGRST204" || err.code === "42703" || (err.message || "").toLowerCase().includes("column");
}

export async function GET(req: NextRequest) {
  const userId = await getUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let { data } = await supabase
    .from("user_notification_preferences")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (!data) {
    const attempt = await supabase
      .from("user_notification_preferences")
      .insert({ user_id: userId, ...defaultPrefs })
      .select()
      .maybeSingle();

    if (attempt.error && isMissingColumnError(attempt.error)) {
      const fallback = await supabase
        .from("user_notification_preferences")
        .insert({ user_id: userId, ...corePrefs })
        .select()
        .maybeSingle();
      data = fallback.data;
    } else {
      data = attempt.data;
    }
  }

  return NextResponse.json({ ...defaultPrefs, ...(data || {}) });
}

export async function PUT(req: NextRequest) {
  const userId = await getUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const update: Record<string, boolean | string> = {};

  for (const key of prefColumns) {
    if (typeof body[key] === "boolean") {
      update[key] = body[key];
    }
  }

  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: "No valid preferences provided" }, { status: 400 });
  }

  update.updated_at = new Date().toISOString();

  const { data, error } = await supabase
    .from("user_notification_preferences")
    .upsert({ user_id: userId, ...update }, { onConflict: "user_id" })
    .select()
    .single();

  if (error) {
    if (isMissingColumnError(error)) {
      const coreUpdate: Record<string, boolean | string> = { updated_at: update.updated_at };
      for (const key of coreColumns) {
        if (typeof update[key] === "boolean") {
          coreUpdate[key] = update[key];
        }
      }
      const { data: fallbackData, error: fallbackError } = await supabase
        .from("user_notification_preferences")
        .upsert({ user_id: userId, ...coreUpdate }, { onConflict: "user_id" })
        .select()
        .single();

      if (fallbackError) {
        return NextResponse.json({ error: fallbackError.message }, { status: 500 });
      }
      return NextResponse.json({ ...defaultPrefs, ...fallbackData, ...update });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ...defaultPrefs, ...data });
}
