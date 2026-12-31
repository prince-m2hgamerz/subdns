import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { NextResponse } from "next/server";

type AuthSuccess = { allowed: true; userId: string; role: string };
type AuthFailure = { allowed: false; response: NextResponse };
export type AuthResult = AuthSuccess | AuthFailure;

export async function requireAdmin(): Promise<AuthResult> {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string })?.id;

  if (!userId) {
    return { allowed: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  // Always verify live DB role and suspension state rather than trusting JWT claim alone
  const { data: user, error } = await supabase
    .from("users")
    .select("role, is_banned")
    .eq("id", userId)
    .maybeSingle();

  if (error || !user || user.is_banned) {
    return { allowed: false, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }

  const liveRole = user.role;
  if (liveRole !== "ADMIN" && liveRole !== "SUPER_ADMIN") {
    return { allowed: false, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }

  return { allowed: true, userId, role: liveRole };
}
