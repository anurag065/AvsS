"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { settleTestStatus } from "@/lib/parse/pipeline";
import { rescoreTest } from "@/lib/scoring";
import { createAdminClient } from "@/lib/supabase/admin";

const LETTERS = new Set(["a", "b", "c", "d"]);

function text(formData: FormData, key: string): string | null {
  const v = String(formData.get(key) ?? "").replace(/\r\n/g, "\n").trim();
  return v.length ? v : null;
}

// A human confirmed the question against the PDF: store it as printed and re-score attempts.
export async function saveCorrection(formData: FormData) {
  await requireUser();
  const testId = String(formData.get("testId") ?? "");
  const questionId = String(formData.get("questionId") ?? "");
  if (!testId || !questionId) throw new Error("Missing ids");

  const body = text(formData, "body") ?? "";
  const options = {
    a: text(formData, "option_a"),
    b: text(formData, "option_b"),
    c: text(formData, "option_c"),
    d: text(formData, "option_d"),
  };
  const correctRaw = text(formData, "correct_option");
  const correct = correctRaw && LETTERS.has(correctRaw) ? correctRaw : null;
  const solPageRaw = text(formData, "sol_page");
  const solPage = solPageRaw ? Number(solPageRaw) || null : null;

  const supabase = createAdminClient();
  const { data: q } = await supabase.from("questions").select("id, test_id, number").eq("id", questionId).single();
  if (!q || q.test_id !== testId) throw new Error("Question not found");

  const { error } = await supabase
    .from("questions")
    .update({
      body,
      options,
      correct_option: correct,
      explanation: text(formData, "explanation"),
      subject: text(formData, "subject"),
      topic: text(formData, "topic"),
      source: text(formData, "source"),
      sources: text(formData, "sources"),
      sol_page: solPage,
      verified: true,
      verify_errors: null,
    })
    .eq("id", questionId);
  if (error) throw new Error(`Could not save: ${error.message}`);

  await settleTestStatus(supabase, testId);
  await rescoreTest(supabase, testId);
  redirect(`/tests/${testId}/questions/${q.number}/edit?saved=1`);
}
