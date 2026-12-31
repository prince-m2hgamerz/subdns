import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getUserId } from "@/lib/get-user-id";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await getUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  const [{ data: actor }, { data: att }] = await Promise.all([
    supabase.from("users").select("role, email").eq("id", userId).maybeSingle(),
    supabase.from("support_attachments").select("*").eq("id", id).maybeSingle(),
  ]);

  if (!att) {
    return NextResponse.json({ error: "Attachment not found" }, { status: 404 });
  }

  const { data: ticket } = await supabase
    .from("support_tickets")
    .select("user_id")
    .eq("id", att.ticket_id)
    .maybeSingle();

  const isAdmin = actor?.role === "ADMIN" || actor?.role === "SUPER_ADMIN";
  const isOwner = Boolean(ticket?.user_id && ticket.user_id === userId);

  if (!isAdmin && !isOwner) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const buffer = Buffer.from(att.content_base64, "base64");
  const isPreviewImage =
    req.nextUrl.searchParams.get("inline") === "1" &&
    String(att.mime_type).startsWith("image/");

  const safeFileName = String(att.file_name || "attachment")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 120);

  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type": att.mime_type || "application/octet-stream",
      "Content-Length": String(buffer.byteLength),
      "Content-Disposition": `${isPreviewImage ? "inline" : "attachment"}; filename="${safeFileName}"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
