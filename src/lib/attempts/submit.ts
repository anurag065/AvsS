import "server-only";
import { scoreResponses } from "@/lib/scoring";
import { createAdminClient } from "@/lib/supabase/admin";

// Closes an attempt: marks each response right or wrong against the stored answer, counts and
// scores it (plain code, no model), and records the time used. Safe to call twice: a submitted
// attempt is left untouched. Only the owner may submit; the caller passes the signed-in user id.
export async function submitAttempt(attemptId: string, userId: string): Promise<"submitted" | "already" | "not-found"> {
  const supabase = createAdminClient();
  const { data: attempt } = await supabase.from("attempts").select("*").eq("id", attemptId).maybeSingle();
  if (!attempt || attempt.user_id !== userId) return "not-found";
  if (attempt.status === "submitted") return "already";

  // A practice attempt has no paper: its questions are the ids fixed when it started.
  const practiceIds = (attempt.question_ids as string[] | null) ?? [];
  const questionQuery = supabase.from("questions").select("id, correct_option, verified");
  const [{ data: questions }, { data: responses }] = await Promise.all([
    attempt.test_id ? questionQuery.eq("test_id", attempt.test_id) : questionQuery.in("id", practiceIds),
    supabase.from("responses").select("id, question_id, selected_option").eq("attempt_id", attemptId),
  ]);
  const byQuestion = new Map((responses ?? []).map((r) => [r.question_id as string, r]));

  // A wrong-only reattempt is scored over its own subset; everything else is out of scope.
  const subset = (attempt.question_ids as string[] | null) ?? null;
  const inScope = subset?.length ? (questions ?? []).filter((q) => subset.includes(q.id as string)) : (questions ?? []);

  const rows = inScope.map((q) => {
    const r = byQuestion.get(q.id);
    const selected = (r?.selected_option as string | null) ?? null;
    return {
      id: r?.id as string | undefined,
      selected,
      correct: (q.correct_option as string | null) ?? null,
      verified: Boolean(q.verified),
    };
  });
  for (const r of rows) {
    if (!r.id) continue;
    const isCorrect = r.selected ? r.correct !== null && r.selected === r.correct : null;
    await supabase.from("responses").update({ is_correct: isCorrect }).eq("id", r.id);
  }

  const s = scoreResponses(rows, Number(attempt.marks_correct), Number(attempt.marks_wrong));
  const now = Date.now();
  const elapsed = Math.max(0, Math.floor((now - new Date(attempt.started_at).getTime()) / 1000));
  const timeUsed = attempt.timer_minutes === null ? elapsed : Math.min(elapsed, attempt.timer_minutes * 60);

  const { error } = await supabase
    .from("attempts")
    .update({
      status: "submitted",
      submitted_at: new Date(now).toISOString(),
      time_used_seconds: timeUsed,
      correct_count: s.correct,
      wrong_count: s.wrong,
      skipped_count: s.skipped,
      score: s.score,
    })
    .eq("id", attemptId)
    .eq("status", "in_progress");
  if (error) throw new Error(`Could not submit: ${error.message}`);
  return "submitted";
}
