import { NextRequest } from "next/server";
import { resolveAuthContext } from "@/lib/api-key-auth";

export { resolveAuthContext, authorizeTokenScope, hashApiKey, sanitizeDnsPolicy } from "@/lib/api-key-auth";
export type { AuthContext, DnsOperation, DnsTokenPolicy, ScopeCheckRequest } from "@/lib/api-key-auth";

export async function getUserId(req: NextRequest): Promise<string | null> {
  const resolved = await resolveAuthContext(req);
  if (!resolved.ok) return null;
  return resolved.context.userId;
}
