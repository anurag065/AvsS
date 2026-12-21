import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { verifyTest } from "@/lib/parse/pipeline";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 300;

// Code-only check of every question against the PDF text layer, plus figure extraction.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await params;
  try {
    const result = await verifyTest(createAdminClient(), id);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Verification failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
