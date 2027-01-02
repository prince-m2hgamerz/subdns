import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { supabase } from "@/lib/supabase";
import { getSettings } from "@/lib/settings-store";
import { applyRateLimit } from "@/lib/rate-limit";
import { isDisposableEmail } from "@/lib/disposable-email";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: Request) {
  try {
    const ipLimit = await applyRateLimit(req, "auth-register-ip", 8, 900);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many registration attempts. Please try again later." },
        { status: 429, headers: ipLimit.headers },
      );
    }

    const body = (await req.json().catch(() => null)) as
      | { name?: unknown; email?: unknown; password?: unknown }
      | null;

    const rawEmail = typeof body?.email === "string" ? body.email : "";
    const email = rawEmail.trim().toLowerCase();
    const password = typeof body?.password === "string" ? body.password : "";
    const name =
      typeof body?.name === "string" && body.name.trim()
        ? body.name.trim().slice(0, 80)
        : email.split("@")[0];

    if (!email || !EMAIL_REGEX.test(email)) {
      return NextResponse.json(
        { success: false, error: "Valid email address is required" },
        { status: 400 },
      );
    }

    if (isDisposableEmail(email)) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Disposable or temporary email addresses are not permitted. Please register with a permanent email address.",
        },
        { status: 400 },
      );
    }

    if (password.length < 8 || password.length > 128) {
      return NextResponse.json(
        { success: false, error: "Password must be between 8 and 128 characters" },
        { status: 400 },
      );
    }

    const settings = await getSettings();
    if (settings.registrationOpen !== "true") {
      return NextResponse.json(
        { success: false, error: "Registration is currently closed" },
        { status: 403 },
      );
    }

    const { data: existing } = await supabase
      .from("users")
      .select("id")
      .eq("email", email)
      .maybeSingle();
    if (existing) {
      return NextResponse.json(
        { success: false, error: "Email already registered" },
        { status: 409 },
      );
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const { data: user, error: insertError } = await supabase
      .from("users")
      .insert({
        name,
        email,
        password: hashedPassword,
      })
      .select("id, email, name")
      .single();

    if (insertError || !user) {
      console.error("Supabase insert error:", insertError);
      return NextResponse.json(
        { success: false, error: "Failed to create account" },
        { status: 500 },
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: "Account created successfully",
        data: { id: user.id, email: user.email, name: user.name },
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    console.error("Registration error:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 },
    );
  }
}
