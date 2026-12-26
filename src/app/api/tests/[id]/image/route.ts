import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { openPracticeQuestionIds } from "@/lib/db/practice";
import { imageBase } from "@/lib/parse/pipeline";
import { signedUrl } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/admin";

// Serves a stored crop: /api/tests/<id>/image?path=tests/forum-ias/421101/solutions/q10-1.webp
// Question crops come from the question paper and are always allowed. Solution crops come from the
// answer PDF and stay hidden while the caller has an open attempt on this test (rule 7).
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await params;
  const path = new URL(request.url).searchParams.get("path") ?? "";
  const supabase = createAdminClient();
  const { data: test } = await supabase.from("tests").select("sol_pdf_path").eq("id", id).single();
  if (!test?.sol_pdf_path) return NextResponse.json({ error: "Unknown test" }, { status: 404 });
  const base = imageBase(test);
  const isQuestion = path.startsWith(`${base}/questions/`);
  const isSolution = path.startsWith(`${base}/solutions/`);
  if (!isQuestion && !isSolution) return NextResponse.json({ error: "Unknown image" }, { status: 404 });

  if (isSolution) {
    const { data: open } = await supabase
      .from("attempts")
      .select("id")
      .eq("test_id", id)
      .eq("user_id", user.id)
      .eq("status", "in_progress")
      .limit(1)
      .maybeSingle();
    if (open) return NextResponse.json({ error: "Solutions are hidden while your attempt is open" }, { status: 403 });
    // The same for a question that is inside the caller's open practice attempt.
    const inPractice = await openPracticeQuestionIds(supabase, user.id);
    if (inPractice.size) {
      const { data: rows } = await supabase.from("questions").select("solution_images").eq("test_id", id).in("id", [...inPractice]);
      const hidden = (rows ?? []).some((q) => (((q.solution_images as { path: string }[] | null) ?? [])).some((i) => i.path === path));
      if (hidden) return NextResponse.json({ error: "Solutions are hidden while your practice is open" }, { status: 403 });
    }
  }
  return NextResponse.redirect(await signedUrl(supabase, path, 3600));
}
