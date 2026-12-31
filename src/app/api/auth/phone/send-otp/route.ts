import crypto from "crypto";
import { NextResponse } from "next/server";
import { getCached, setCache } from "@/lib/redis";
import { sendSms } from "@/lib/sms";
import { applyRateLimit } from "@/lib/rate-limit";

function validatePhone(phone: string): boolean {
  return /^\+[1-9]\d{6,14}$/.test(phone);
}

function generateOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

export async function POST(request: Request) {
  try {
    const ipLimit = await applyRateLimit(request, "phone-send-otp-ip", 10, 600);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        { error: "Too many OTP requests. Please wait before trying again." },
        { status: 429, headers: ipLimit.headers },
      );
    }

    const body = (await request.json().catch(() => null)) as
      | { phone?: unknown }
      | null;
    const phone = typeof body?.phone === "string" ? body.phone.trim() : "";

    if (!phone || !validatePhone(phone)) {
      return NextResponse.json(
        { error: "Invalid phone number. Use E.164 format (e.g., +919999999999)" },
        { status: 400 },
      );
    }

    const phoneLimit = await applyRateLimit(request, "phone-send-otp-target", 5, 3600, phone);
    if (!phoneLimit.allowed) {
      return NextResponse.json(
        { error: "Hourly OTP limit reached for this phone number." },
        { status: 429, headers: phoneLimit.headers },
      );
    }

    const cooldown = await getCached<boolean>(`otp_cooldown:${phone}`);
    if (cooldown) {
      return NextResponse.json(
        { error: "Please wait before requesting another verification code." },
        { status: 429 },
      );
    }

    const otp = generateOtp();
    await setCache(`otp:${phone}`, otp, 300);
    await setCache(`otp_attempts:${phone}`, 0, 300);
    await setCache(`otp_cooldown:${phone}`, true, 45);

    const sent = await sendSms(
      phone,
      `Your SubDNS verification code is: ${otp}. This code will expire in 5 minutes.`,
    );

    if (!sent) {
      return NextResponse.json(
        { error: "Failed to send SMS. Please try again." },
        { status: 500 },
      );
    }

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
