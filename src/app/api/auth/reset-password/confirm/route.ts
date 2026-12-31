import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { supabase } from "@/lib/supabase";
import { applyRateLimit } from "@/lib/rate-limit";

export async function POST(request: Request) {
  try {
    const ipLimit = await applyRateLimit(request, "auth-reset-confirm-ip", 15, 900);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        { error: "Too many attempts. Please try again later." },
        { status: 429, headers: ipLimit.headers },
      );
    }

    const body = (await request.json().catch(() => null)) as
      | { token?: unknown; password?: unknown }
      | null;
    const token = typeof body?.token === "string" ? body.token.trim() : "";
    const password = typeof body?.password === "string" ? body.password : "";

    if (!token || !/^[a-f0-9]{64}$/i.test(token) || !password) {
      return NextResponse.json(
        { error: "Valid token and password are required" },
        { status: 400 },
      );
    }

    if (password.length < 8 || password.length > 128) {
      return NextResponse.json(
        { error: "Password must be between 8 and 128 characters" },
        { status: 400 },
      );
    }

    // Atomically claim an unused token so concurrent requests cannot reuse it
    const { data: claimedToken } = await supabase
      .from("password_reset_tokens")
      .update({ used: true })
      .eq("token", token)
      .eq("used", false)
      .select("user_id, expires_at")
      .maybeSingle();

    if (!claimedToken) {
      return NextResponse.json(
        { error: "Invalid or already used reset token" },
        { status: 400 },
      );
    }

    if (new Date(claimedToken.expires_at) < new Date()) {
      return NextResponse.json(
        { error: "This reset link has expired" },
        { status: 400 },
      );
    }

    const { data: user } = await supabase
      .from("users")
      .select("id, is_banned")
      .eq("id", claimedToken.user_id)
      .maybeSingle();

    if (!user || user.is_banned) {
      return NextResponse.json(
        { error: "Account unavailable" },
        { status: 403 },
      );
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    await supabase
      .from("users")
      .update({ password: hashedPassword })
      .eq("id", claimedToken.user_id);

    return NextResponse.json({ message: "Password reset successfully" });
  } catch (err) {
    console.error("confirm-reset error:", err);
    return NextResponse.json(
      { error: "Something went wrong. Try again later." },
      { status: 500 },
    );
  }
}
