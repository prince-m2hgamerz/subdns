import { NextResponse } from "next/server";
import crypto from "crypto";
import { supabase } from "@/lib/supabase";
import { sendPasswordResetEmail } from "@/lib/email";
import { applyRateLimit } from "@/lib/rate-limit";

export async function POST(request: Request) {
  try {
    const ipLimit = await applyRateLimit(request, "auth-reset-ip", 10, 900);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        { error: "Too many password reset requests. Please try again later." },
        { status: 429, headers: ipLimit.headers },
      );
    }

    const { email } = await request.json().catch(() => ({}));

    if (!email || typeof email !== "string") {
      return NextResponse.json({ error: "Email is required" }, { status: 400 });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const emailLimit = await applyRateLimit(request, "auth-reset-email", 3, 3600, normalizedEmail);
    if (!emailLimit.allowed) {
      return NextResponse.json({
        message: "If an account exists, a reset link has been sent.",
      });
    }

    const { data: user } = await supabase
      .from("users")
      .select("id, email, is_banned")
      .eq("email", normalizedEmail)
      .maybeSingle();

    if (!user || user.is_banned) {
      return NextResponse.json({ message: "If an account exists, a reset link has been sent." });
    }

    // Invalidate prior unused reset tokens for this user before issuing a new one
    await supabase
      .from("password_reset_tokens")
      .update({ used: true })
      .eq("user_id", user.id)
      .eq("used", false);

    const token = crypto.randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

    await supabase.from("password_reset_tokens").insert({
      token,
      user_id: user.id,
      expires_at: expiresAt,
    });

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const resetUrl = `${appUrl}/auth/reset-password?token=${token}`;

    const emailSent = await sendPasswordResetEmail(user.email, resetUrl);

    return NextResponse.json({
      message: "If an account exists, a reset link has been sent.",
      ...(process.env.NODE_ENV === "development" && !emailSent ? { devToken: token } : {}),
    });
  } catch (err) {
    console.error("reset-password error:", err);
    return NextResponse.json({ error: "Something went wrong. Try again later." }, { status: 500 });
  }
}
