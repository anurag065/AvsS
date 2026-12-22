import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { AttemptMode, OptionKey } from "./types";

export type HistoryAttempt = {
  id: string;
  attemptNo: number;
  mode: AttemptMode;
  status: "in_progress" | "submitted";
  score: number | null;
  maxScore: number | null;
  correct: number | null;
  wrong: number | null;
  skipped: number | null;
  timeUsedSeconds: number | null;
  timerMinutes: number | null;
  submittedAt: string | null;
  questionCount: number;
};

export type Cell = "correct" | "wrong" | "skipped" | "na";

export type HistoryData = {
  test: { id: string; code: string; title: string | null; coachingName: string; totalQuestions: number | null };
  attempts: HistoryAttempt[]; // ascending attempt number, submitted only
  openAttemptId: string | null; // an attempt still running: the grid stays hidden (rule 7)
  grid: { questions: { id: string; number: number; topic: string | null }[]; cells: Record<string, Record<string, Cell>> } | null;
  alwaysWrong: number[]; // question numbers wrong in every full attempt
};

// All of the signed-in user's attempts on one paper, and how each question went in each of them.
export async function loadHistory(userId: string, testId: string): Promise<HistoryData | null> {
  const supabase = await createClient();
  const { data: test } = await supabase.from("tests").select("id, code, title, total_questions, coachings(name)").eq("id", testId).maybeSingle();
  if (!test) return null;
  const { data: rows } = await supabase
    .from("attempts")
    .select("id, attempt_no, mode, status, score, correct_count, wrong_count, skipped_count, time_used_seconds, timer_minutes, submitted_at, marks_correct, question_ids")
    .eq("test_id", testId)
    .eq("user_id", userId)
    .order("attempt_no");
  const all = rows ?? [];
  const openAttemptId = (all.find((a) => a.status === "in_progress")?.id as string | undefined) ?? null;
  const total = test.total_questions ?? 0;

  const attempts: HistoryAttempt[] = all
    .filter((a) => a.status === "submitted")
    .map((a) => {
      const subset = (a.question_ids as string[] | null) ?? null;
      const count = subset?.length ? subset.length : total;
      return {
        id: a.id as string,
        attemptNo: a.attempt_no as number,
        mode: a.mode as AttemptMode,
        status: "submitted",
        score: a.score === null ? null : Number(a.score),
        maxScore: count ? count * Number(a.marks_correct) : null,
        correct: a.correct_count as number | null,
        wrong: a.wrong_count as number | null,
        skipped: a.skipped_count as number | null,
        timeUsedSeconds: a.time_used_seconds as number | null,
        timerMinutes: a.timer_minutes as number | null,
        submittedAt: a.submitted_at as string | null,
        questionCount: count,
      };
    });

  let grid: HistoryData["grid"] = null;
  const alwaysWrong: number[] = [];
  if (!openAttemptId && attempts.length) {
    const admin = createAdminClient();
    const [{ data: questions }, { data: responses }] = await Promise.all([
      admin.from("questions").select("id, number, topic").eq("test_id", testId).order("number"),
      supabase.from("responses").select("attempt_id, question_id, selected_option, is_correct").in("attempt_id", attempts.map((a) => a.id)),
    ]);
    const subsets = new Map(all.map((a) => [a.id as string, ((a.question_ids as string[] | null) ?? null)]));
    const cells: Record<string, Record<string, Cell>> = {};
    for (const a of attempts) {
      cells[a.id] = {};
      const subset = subsets.get(a.id);
      for (const q of questions ?? []) cells[a.id][q.id as string] = subset?.length && !subset.includes(q.id as string) ? "na" : "skipped";
    }
    for (const r of responses ?? []) {
      const row = cells[r.attempt_id as string];
      if (!row || row[r.question_id as string] === "na") continue;
      const pick = (r.selected_option as OptionKey | null) ?? null;
      row[r.question_id as string] = !pick ? "skipped" : r.is_correct ? "correct" : "wrong";
    }
    const full = attempts.filter((a) => a.mode === "full");
    for (const q of questions ?? []) {
      if (full.length && full.every((a) => cells[a.id][q.id as string] === "wrong")) alwaysWrong.push(q.number as number);
    }
    grid = { questions: (questions ?? []).map((q) => ({ id: q.id as string, number: q.number as number, topic: (q.topic as string | null) ?? null })), cells };
  }

  return {
    test: {
      id: test.id as string,
      code: test.code as string,
      title: (test.title as string | null) ?? null,
      coachingName: (test.coachings as unknown as { name: string } | null)?.name ?? "",
      totalQuestions: test.total_questions as number | null,
    },
    attempts,
    openAttemptId,
    grid,
    alwaysWrong,
  };
}
