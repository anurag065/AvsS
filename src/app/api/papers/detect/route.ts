import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { isCoachingEnabled } from "@/lib/coachings";
import { detectAndRegister } from "@/lib/parse/pipeline";
import { createAdminClient } from "@/lib/supabase/admin";
import { publicTest } from "../../tests/shared";

export const maxDuration = 120;

// Reads the test code from the uploaded PDFs, looks it up, and registers the paper if it is new.
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as
    | { coaching?: string; qpPath?: string; solPath?: string }
    | null;
  if (!body?.coaching || !body.qpPath || !body.solPath) {
    return NextResponse.json({ error: "coaching, qpPath and solPath are required" }, { status: 400 });
  }
  if (!isCoachingEnabled(body.coaching)) return NextResponse.json({ error: "This coaching is not open yet" }, { status: 403 });
  const prefix = `uploads/${user.id}/`;
  if (!body.qpPath.startsWith(prefix) || !body.solPath.startsWith(prefix)) {
    return NextResponse.json({ error: "Unknown upload" }, { status: 400 });
  }

  try {
    const supabase = createAdminClient();
    const result = await detectAndRegister(supabase, {
      coachingSlug: body.coaching,
      qpPath: body.qpPath,
      solPath: body.solPath,
      userId: user.id,
    });
    return NextResponse.json({ existing: result.existing, needsParsing: result.needsParsing, test: publicTest(result.test) });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Detection failed";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
