// Plain-code scoring. No model involved.
import type { SupabaseClient } from "@supabase/supabase-js";

export type ScoreInput = {
  selected: string | null;
  correct: string | null;
};

export type ScoreSummary = {
  correct: number;
  wrong: number;
  skipped: number;
  score: number;
  unverifiedMarks: number; // marks that depend on questions whose answer is not verified
};

export function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export function scoreResponses(
  rows: { selected: string | null; correct: string | null; verified: boolean }[],
  marksCorrect: number,
  marksWrong: number,
): ScoreSummary {
  let correct = 0;
  let wrong = 0;
  let skipped = 0;
  let unverifiedMarks = 0;
  for (const r of rows) {
    if (!r.selected) {
      skipped++;
      continue;
    }
    const isCorrect = r.correct !== null && r.selected === r.correct;
    if (isCorrect) correct++;
    else wrong++;
    if (!r.verified) unverifiedMarks += isCorrect ? marksCorrect : marksWrong;
  }
  return {
    correct,
    wrong,
    skipped,
    score: round2(correct * marksCorrect - wrong * marksWrong),
    unverifiedMarks: round2(unverifiedMarks),
  };
}

// Re-score every submitted attempt of a test, e.g. after a flagged question was corrected.
export async function rescoreTest(supabase: SupabaseClient, testId: string) {
  const { data: questions } = await supabase
    .from("questions")
    .select("id, correct_option, verified")
    .eq("test_id", testId);
  const byId = new Map((questions ?? []).map((q) => [q.id as string, q]));

  const { data: attempts } = await supabase
    .from("attempts")
    .select("id, marks_correct, marks_wrong")
    .eq("test_id", testId)
    .eq("status", "submitted");

  for (const a of attempts ?? []) {
    const { data: responses } = await supabase
      .from("responses")
      .select("id, question_id, selected_option")
      .eq("attempt_id", a.id);
    const rows = (responses ?? []).map((r) => {
      const q = byId.get(r.question_id);
      return { id: r.id, selected: r.selected_option, correct: q?.correct_option ?? null, verified: q?.verified ?? false };
    });
    for (const r of rows) {
      const isCorrect = r.selected ? r.correct !== null && r.selected === r.correct : null;
      await supabase.from("responses").update({ is_correct: isCorrect }).eq("id", r.id);
    }
    const s = scoreResponses(rows, Number(a.marks_correct), Number(a.marks_wrong));
    await supabase
      .from("attempts")
      .update({ correct_count: s.correct, wrong_count: s.wrong, skipped_count: s.skipped, score: s.score })
      .eq("id", a.id);
  }
}
