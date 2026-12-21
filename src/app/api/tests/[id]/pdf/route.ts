import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { signedUrl } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/admin";

// Opens the stored PDF at a page: /api/tests/<id>/pdf?which=sol&page=8
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await params;
  const url = new URL(request.url);
  const which = url.searchParams.get("which") === "qp" ? "qp_pdf_path" : "sol_pdf_path";
  const page = Number(url.searchParams.get("page") ?? "1") || 1;

  const supabase = createAdminClient();
  const { data: test } = await supabase.from("tests").select("qp_pdf_path, sol_pdf_path").eq("id", id).single();
  const path = test?.[which];
  if (!path) return NextResponse.json({ error: "No PDF stored" }, { status: 404 });
  const signed = await signedUrl(supabase, path, 600);
  return NextResponse.redirect(`${signed}#page=${page}`);
}
