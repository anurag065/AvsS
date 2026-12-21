import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { signedUrl } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/admin";

// Serves a cropped figure: /api/tests/<id>/figure?path=tests/.../figures/q10-1.png
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await params;
  const path = new URL(request.url).searchParams.get("path") ?? "";
  const supabase = createAdminClient();
  const { data: test } = await supabase.from("tests").select("coaching_id, code").eq("id", id).single();
  if (!test || !path.startsWith(`tests/${test.coaching_id}/${test.code}/figures/`)) {
    return NextResponse.json({ error: "Unknown figure" }, { status: 404 });
  }
  return NextResponse.redirect(await signedUrl(supabase, path, 3600));
}
