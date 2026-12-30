import { NextResponse } from "next/server";
import { crawlKnowledge, clearKnowledge } from "@/lib/rag/crawler";
import { requireAdmin } from "@/lib/admin-auth-guard";

export async function POST() {
  try {
    const auth = await requireAdmin();
    if (!auth.allowed) return auth.response;

    await clearKnowledge();
    const result = await crawlKnowledge();

    if (result.error) {
      return NextResponse.json(
        { error: result.error, count: result.count },
        { status: 500 },
      );
    }

    return NextResponse.json({
      success: true,
      message: `Knowledge base reindexed: ${result.count} chunks`,
      count: result.count,
    });
  } catch (err: unknown) {
    console.error("Reindex error:", err);
    return NextResponse.json(
      { error: "Failed to reindex knowledge base" },
      { status: 500 },
    );
  }
}

export async function DELETE() {
  try {
    const auth = await requireAdmin();
    if (!auth.allowed) return auth.response;

    await clearKnowledge();

    return NextResponse.json({
      success: true,
      message: "Knowledge base cleared",
    });
  } catch (err: unknown) {
    console.error("Clear error:", err);
    return NextResponse.json(
      { error: "Failed to clear knowledge base" },
      { status: 500 },
    );
  }
}
