import crypto from "crypto";
import { NextResponse } from "next/server";
import { getCached, invalidateCache, setCache } from "@/lib/redis";
import { supabase } from "@/lib/supabase";
import { applyRateLimit } from "@/lib/rate-limit";

const MAX_OTP_ATTEMPTS = 5;

function safeOtpMatch(expected: string, provided: string): boolean {
  const a = Buffer.from(expected, "utf-8");
  const b = Buffer.from(provided, "utf-8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  try {
    const ipLimit = await applyRateLimit(request, "phone-verify-otp-ip", 20, 600);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        { error: "Too many verification attempts. Try again later." },
        { status: 429, headers: ipLimit.headers },
      );
    }

    const body = (await request.json().catch(() => null)) as
      | { phone?: unknown; otp?: unknown }
      | null;
    const phone = typeof body?.phone === "string" ? body.phone.trim() : "";
    const otp = typeof body?.otp === "string" ? body.otp.trim() : "";

    if (!phone || !otp) {
      return NextResponse.json(
        { error: "Phone and OTP are required" },
        { status: 400 },
      );
    }

    const attempts = (await getCached<number>(`otp_attempts:${phone}`)) ?? 0;
    if (attempts >= MAX_OTP_ATTEMPTS) {
      await invalidateCache(`otp:${phone}`);
      return NextResponse.json(
        { error: "Too many failed verification attempts. Request a new code." },
        { status: 429 },
      );
    }

    const storedOtp = await getCached<string>(`otp:${phone}`);
    if (!storedOtp || !safeOtpMatch(storedOtp, otp)) {
      const nextAttempts = attempts + 1;
      await setCache(`otp_attempts:${phone}`, nextAttempts, 300);
      if (nextAttempts >= MAX_OTP_ATTEMPTS) {
        await invalidateCache(`otp:${phone}`);
      }
      return NextResponse.json(
        { error: "Invalid or expired OTP" },
        { status: 400 },
      );
    }

    await invalidateCache(`otp:${phone}`);
    await invalidateCache(`otp_attempts:${phone}`);

    const { data: existingUser } = await supabase
      .from("users")
      .select("id, email, name, image, role, is_banned")
      .eq("phone", phone)
      .maybeSingle();

    let userId: string;
    let userRole: string | undefined;

    if (existingUser) {
      if (existingUser.is_banned) {
        return NextResponse.json(
          { error: "Account suspended" },
          { status: 403 },
        );
      }
      userId = existingUser.id;
      userRole = existingUser.role;
    } else {
      const placeholderEmail = `phone_${phone.replace(/[^0-9]/g, "")}@subdns.m2hio.in`;
      const { data: newUser, error: createError } = await supabase
        .from("users")
        .insert({ phone, email: placeholderEmail, name: phone, password: "" })
        .select("id, role")
        .single();

      if (createError || !newUser) {
        console.error("Phone user insert error:", createError);
        return NextResponse.json(
          { error: "Failed to create user" },
          { status: 500 },
        );
      }
      userId = newUser.id;
      userRole = newUser.role;
    }

    await setCache(`verified_phone:${phone}`, { userId, role: userRole }, 60);

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
