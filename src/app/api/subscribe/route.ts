import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { logActivity } from "@/lib/activity";
import { applyRateLimit } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  const rl = await applyRateLimit(req, "newsletter-subscribe-ip", 5, 900);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many subscribe requests. Please try again later." },
      { status: 429, headers: rl.headers },
    );
  }

  const body = (await req.json().catch(() => ({}))) as { email?: unknown };
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Valid email is required" }, { status: 400 });
  }

  const ip = req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || undefined;
  const userAgent = req.headers.get("user-agent") || undefined;

  const { error } = await supabase
    .from("contact_messages")
    .insert({
      name: email,
      email,
      subject: "Newsletter Subscription",
      message: "Newsletter subscription via email capture form",
    });

  if (error) {
    return NextResponse.json({ error: "Failed to subscribe" }, { status: 500 });
  }

  await logActivity({
    type: "CONTACT_SENT",
    description: `Newsletter subscription: ${email}`,
    ip,
    userAgent,
    metadata: { email },
  });

  return NextResponse.json({ success: true });
}
