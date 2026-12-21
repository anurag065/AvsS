import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { runNextBatch } from "@/lib/parse/pipeline";
import { createAdminClient } from "@/lib/supabase/admin";

// One batch (about 10 questions) per call, so no request outlives the function limit. Resumable.
export const maxDuration = 300;

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await params;
  try {
    const result = await runNextBatch(createAdminClient(), id);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Parsing failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
