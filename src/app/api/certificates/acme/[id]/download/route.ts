import { NextRequest, NextResponse } from "next/server";
import { resolveAuthContext } from "@/lib/get-user-id";
import { getCertificateDownload } from "@/lib/acme-service";

const ALLOWED_FORMATS = new Set(["fullchain", "cert", "chain", "private_key"]);

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await params;
  const formatParam = new URL(req.url).searchParams.get("format") || "fullchain";
  if (!ALLOWED_FORMATS.has(formatParam)) {
    return NextResponse.json(
      { error: "format must be fullchain, cert, chain, or private_key" },
      { status: 400 },
    );
  }

  const result = await getCertificateDownload(
    id,
    auth.context,
    formatParam as "fullchain" | "cert" | "chain" | "private_key",
    req,
  );

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return new NextResponse(result.content, {
    status: 200,
    headers: {
      "Content-Type": result.contentType,
      "Content-Disposition": `attachment; filename="${result.filename}"`,
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
    },
  });
}
