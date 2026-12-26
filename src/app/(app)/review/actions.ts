"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { loadMistakes } from "@/lib/db/mistakes";
import { createAdminClient } from "@/lib/supabase/admin";

export type PracticeInput = {
  count: number;
  timerMinutes: number | null;
  marksCorrect: number;
  marksWrong: number;
  askConfidence: boolean;
  // The filters shown on the Mistakes page; the pool is rebuilt here from the user's own data.
  paper: string | null;
  topic: string | null;
  includeRevised: boolean;
};

function shuffle<T>(items: T[]): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Starts a practice attempt: `count` of the user's wrong questions (latest full attempt per paper,
// matching the filters), shuffled. It has no paper of its own; the chosen questions are stored in
// play order on the attempt, so scoring and the result stay stable afterwards.
export async function startPractice(input: PracticeInput) {
  const user = await requireUser();
  const admin = createAdminClient();

  const { data: open } = await admin
    .from("attempts")
    .select("id")
    .eq("user_id", user.id)
    .eq("mode", "practice")
    .eq("status", "in_progress")
    .limit(1)
    .maybeSingle();
  if (open) redirect(`/attempts/${open.id}`);

  const { groups } = await loadMistakes(user.id);
  const pool = groups
    .filter((g) => !input.paper || g.test.id === input.paper)
    .flatMap((g) => g.items)
    .filter((i) => (!input.topic || (i.question.topic ?? "Untagged") === input.topic) && (input.includeRevised || !i.note?.revisedAt))
    .map((i) => i.question.id);
  if (pool.length === 0) throw new Error("No mistakes match these filters");

  const count = Math.min(pool.length, Math.max(1, Math.round(Number(input.count)) || 1));
  const questionIds = shuffle(pool).slice(0, count);

  const marksCorrect = Number(input.marksCorrect);
  const marksWrong = Math.abs(Number(input.marksWrong));
  if (!Number.isFinite(marksCorrect) || !Number.isFinite(marksWrong) || marksCorrect <= 0) throw new Error("Marking must be numbers");
  const timer = input.timerMinutes === null ? null : Math.max(1, Math.round(Number(input.timerMinutes)));

  const { data: last } = await admin
    .from("attempts")
    .select("attempt_no")
    .eq("user_id", user.id)
    .eq("mode", "practice")
    .order("attempt_no", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: attempt, error } = await admin
    .from("attempts")
    .insert({
      test_id: null,
      user_id: user.id,
      attempt_no: (last?.attempt_no ?? 0) + 1,
      mode: "practice",
      question_ids: questionIds,
      timer_minutes: timer,
      marks_correct: marksCorrect,
      marks_wrong: marksWrong,
      ask_confidence: input.askConfidence,
      status: "in_progress",
    })
    .select("id")
    .single();
  if (error || !attempt) throw new Error(`Could not start the practice: ${error?.message ?? "unknown"}`);
  redirect(`/attempts/${attempt.id}`);
}
