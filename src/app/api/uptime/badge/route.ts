import { NextRequest, NextResponse } from "next/server";
import { supabaseService } from "@/lib/supabase";

const ALLOWED_STATUS_COLOR: Record<string, string> = {
  UP: "#22c55e",
  DOWN: "#ef4444",
};

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id || !/^[a-zA-Z0-9-]{4,64}$/.test(id)) {
    return new NextResponse("Invalid id", { status: 400 });
  }
  const { data: monitor } = await supabaseService
    .from("uptime_monitors")
    .select("last_status, uptime_percentage")
    .eq("id", id)
    .maybeSingle();
  const status = typeof monitor?.last_status === "string" ? monitor.last_status : "UNKNOWN";
  const rawPct = Number(monitor?.uptime_percentage ?? 100);
  const pct = Number.isFinite(rawPct) ? Math.max(0, Math.min(100, Math.round(rawPct * 10) / 10)) : 100;
  const color = ALLOWED_STATUS_COLOR[status] ?? "#a3a3a3";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="22"><rect rx="3" width="140" height="22" fill="#555"/><rect rx="3" x="69" width="71" height="22" fill="${color}"/><text x="5" y="15" font-family="monospace" font-size="12" fill="#fff">uptime</text><text x="73" y="15" font-family="monospace" font-size="12" fill="#fff">${pct}%</text></svg>`;
  return new NextResponse(svg, {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "max-age=300",
    },
  });
}
