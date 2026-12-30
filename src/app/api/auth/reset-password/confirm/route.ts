import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { supabase } from "@/lib/supabase";

export async function POST(request: Request) {
  try {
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

    const { data: resetToken } = await supabase
      .from("password_reset_tokens")
      .select("*, users!inner(id, email)")
      .eq("token", token)
      .maybeSingle();

    if (!resetToken) {
      return NextResponse.json(
        { error: "Invalid or expired reset token" },
        { status: 400 },
      );
    }

    if (resetToken.used) {
      return NextResponse.json(
        { error: "This reset link has already been used" },
        { status: 400 },
      );
    }

    if (new Date(resetToken.expires_at) < new Date()) {
      return NextResponse.json(
        { error: "This reset link has expired" },
        { status: 400 },
      );
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    await supabase
      .from("users")
      .update({ password: hashedPassword })
      .eq("id", resetToken.user_id);

    await supabase
      .from("password_reset_tokens")
      .update({ used: true })
      .eq("token", token);

    return NextResponse.json({ message: "Password reset successfully" });
  } catch (err) {
    console.error("confirm-reset error:", err);
    return NextResponse.json(
      { error: "Something went wrong. Try again later." },
      { status: 500 },
    );
  }
}
