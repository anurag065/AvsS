import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getSessionUser } from "@/lib/auth/session";
import { isCoachingEnabled } from "@/lib/coachings";
import { signedUploadToken } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/admin";

// Hands the browser two one-time upload tokens so the PDFs go straight to the private bucket.
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { coaching?: string } | null;
  if (!body?.coaching) return NextResponse.json({ error: "coaching is required" }, { status: 400 });
  if (!isCoachingEnabled(body.coaching)) return NextResponse.json({ error: "This coaching is not open yet" }, { status: 403 });

  const supabase = createAdminClient();
  const id = randomUUID();
  const [qp, sol] = await Promise.all([
    signedUploadToken(supabase, `uploads/${user.id}/${id}/question-paper.pdf`),
    signedUploadToken(supabase, `uploads/${user.id}/${id}/solutions.pdf`),
  ]);
  return NextResponse.json({ uploadId: id, qp, sol });
}
