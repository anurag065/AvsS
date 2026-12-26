import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { runBatches } from "@/lib/parse/pipeline";
import { createAdminClient } from "@/lib/supabase/admin";

// Builds every pending batch of a paper, then runs the checks, inside one request. If the time
// budget runs out first the response says so and the caller simply posts again. Resumable.
export const maxDuration = 300;
const BUDGET_MS = 230 * 1000;

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await params;
  try {
    const result = await runBatches(createAdminClient(), id, { budgetMs: BUDGET_MS });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Parsing failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
