import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { NewTestFlow } from "./NewTestFlow";

export const metadata: Metadata = { title: "New test" };

export default async function NewTestPage({
  searchParams,
}: {
  searchParams: Promise<{ coaching?: string }>;
}) {
  await requireUser();
  const { coaching: slug } = await searchParams;
  const supabase = await createClient();
  const { data: coaching } = await supabase
    .from("coachings")
    .select("id, name, slug")
    .eq("slug", slug ?? "forum-ias")
    .maybeSingle();
  if (!coaching) redirect("/");

  return <NewTestFlow coaching={{ name: coaching.name, slug: coaching.slug }} />;
}
