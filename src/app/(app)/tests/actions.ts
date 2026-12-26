"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { discardTest } from "@/lib/parse/pipeline";
import { createAdminClient } from "@/lib/supabase/admin";

// Throws away a paper that never finished building: row, questions, PDFs and crops. A finished
// paper cannot be discarded this way.
export async function discardUnfinishedTest(formData: FormData) {
  await requireUser();
  const testId = String(formData.get("testId") ?? "");
  if (!testId) throw new Error("Missing paper");
  await discardTest(createAdminClient(), testId);
  redirect("/");
}
