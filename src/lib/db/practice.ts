import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { remainingSeconds } from "./attempt";

export type OpenPractice = { attemptId: string; attemptNo: number; count: number; remainingSeconds: number | null };
export type PracticeAttempt = {
  id: string;
  attemptNo: number;
  count: number;
  score: number | null;
  maxScore: number | null;
  correct: number | null;
  wrong: number | null;
  skipped: number | null;
  submittedAt: string | null;
};
export type PracticeData = { open: OpenPractice | null; finished: PracticeAttempt[] };

// Question ids inside the user's open practice attempts. Their answers and solutions stay hidden
// everywhere until the practice is submitted (rule 7).
export async function openPracticeQuestionIds(supabase: SupabaseClient, userId: string): Promise<Set<string>> {
  const { data } = await supabase.from("attempts").select("question_ids").eq("user_id", userId).eq("mode", "practice").eq("status", "in_progress");
  const out = new Set<string>();
  for (const a of data ?? []) for (const id of (a.question_ids as string[] | null) ?? []) out.add(id);
  return out;
}

// The signed-in user's practice attempts: the open one, if any, and the finished ones, newest first.
export async function loadPractice(userId: string): Promise<PracticeData> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("attempts")
    .select("id, attempt_no, status, question_ids, score, marks_correct, correct_count, wrong_count, skipped_count, submitted_at, timer_minutes, started_at")
    .eq("user_id", userId)
    .eq("mode", "practice")
    .order("attempt_no", { ascending: false });
  let open: OpenPractice | null = null;
  const finished: PracticeAttempt[] = [];
  for (const a of data ?? []) {
    const count = ((a.question_ids as string[] | null) ?? []).length;
    if (a.status === "in_progress") {
      if (!open) open = { attemptId: a.id as string, attemptNo: a.attempt_no as number, count, remainingSeconds: remainingSeconds({ timer_minutes: a.timer_minutes as number | null, started_at: a.started_at as string }) };
      continue;
    }
    finished.push({
      id: a.id as string,
      attemptNo: a.attempt_no as number,
      count,
      score: a.score === null ? null : Number(a.score),
      maxScore: count ? count * Number(a.marks_correct) : null,
      correct: a.correct_count as number | null,
      wrong: a.wrong_count as number | null,
      skipped: a.skipped_count as number | null,
      submittedAt: a.submitted_at as string | null,
    });
  }
  return { open, finished };
}
