import NextAuth from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";

export const runtime = "nodejs";

const handler = NextAuth(authOptions);

async function safeAuthHandler(
  req: NextRequest,
  context: { params: Promise<{ nextauth: string[] }> },
) {
  try {
    return await (handler as (req: NextRequest, ctx: unknown) => Promise<Response>)(
      req,
      context,
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Authentication error";
    console.error("[next-auth] route error:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export { safeAuthHandler as GET, safeAuthHandler as POST };
