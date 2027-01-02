import { NextRequest, NextResponse } from "next/server";
import { resolveAuthContext } from "@/lib/get-user-id";
import { deleteUserVerificationRecord } from "@/lib/platform-verifications";

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; verId: string }> },
) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id, verId } = await params;
  const result = await deleteUserVerificationRecord({
    verificationId: verId,
    subdomainId: id,
    authContext: auth.context,
    req,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ success: true });
}
