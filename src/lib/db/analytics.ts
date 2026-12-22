import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Confidence } from "./types";

export type TopicStat = { topic: string; total: number; correct: number; wrong: number; skipped: number; accuracy: number | null };
export type ConfidenceStat = { level: Confidence; answered: number; correct: number; accuracy: number };
export type TimelinePoint = { attemptId: string; testId: string; code: string; attemptNo: number; score: number; maxScore: number; pct: number; submittedAt: string };

export type AnalyticsData = {
  papersAttempted: number;
  totals: { questions: number; answered: number; correct: number; wrong: number; skipped: number };
  accuracy: number | null; // correct / answered
  attemptRate: number | null; // answered / questions
  averagePct: number | null; // mean of score/max over latest attempts
  timeline: TimelinePoint[]; // every finished full attempt, oldest first
  topics: TopicStat[]; // weakest first
  confidence: ConfidenceStat[];
  time: { avgPerAnswered: number | null; avgCorrect: number | null; avgWrong: number | null };
};

// Aggregates over the signed-in user's own attempts only (rule 5). Topics come from questions_safe,
// so nothing here needs the service role.
export async function loadAnalytics(userId: string): Promise<AnalyticsData> {
  const supabase = await createClient();
  const [{ data: tests }, { data: attempts }] = await Promise.all([
    supabase.from("tests").select("id, code, title, total_questions"),
    supabase
      .from("attempts")
      .select("id, test_id, attempt_no, score, marks_correct, correct_count, wrong_count, skipped_count, submitted_at, question_ids")
      .eq("user_id", userId)
      .eq("status", "submitted")
      .eq("mode", "full")
      .order("attempt_no", { ascending: false }),
  ]);
  const testById = new Map((tests ?? []).map((t) => [t.id as string, t]));

  // Latest full attempt per paper drives the aggregates; the timeline shows every full attempt.
  const latest = new Map<string, (typeof attempts extends (infer T)[] | null ? T : never)>();
  for (const a of attempts ?? []) if (!latest.has(a.test_id as string)) latest.set(a.test_id as string, a);
  const latestList = [...latest.values()];

  const timeline: TimelinePoint[] = (attempts ?? [])
    .filter((a) => a.submitted_at && testById.has(a.test_id as string))
    .map((a) => {
      const t = testById.get(a.test_id as string)!;
      const max = (t.total_questions ?? 0) * Number(a.marks_correct);
      const score = Number(a.score ?? 0);
      return {
        attemptId: a.id as string,
        testId: a.test_id as string,
        code: t.code as string,
        attemptNo: a.attempt_no as number,
        score,
        maxScore: max,
        pct: max ? (score / max) * 100 : 0,
        submittedAt: a.submitted_at as string,
      };
    })
    .sort((x, y) => x.submittedAt.localeCompare(y.submittedAt));

  const totals = { questions: 0, answered: 0, correct: 0, wrong: 0, skipped: 0 };
  for (const a of latestList) {
    const t = testById.get(a.test_id as string);
    totals.questions += t?.total_questions ?? 0;
    totals.correct += a.correct_count ?? 0;
    totals.wrong += a.wrong_count ?? 0;
    totals.skipped += a.skipped_count ?? 0;
  }
  totals.answered = totals.correct + totals.wrong;
  const pcts = latestList.map((a) => {
    const t = testById.get(a.test_id as string);
    const max = (t?.total_questions ?? 0) * Number(a.marks_correct);
    return max ? (Number(a.score ?? 0) / max) * 100 : null;
  }).filter((p): p is number => p !== null);

  const topics = new Map<string, TopicStat>();
  const conf = new Map<Confidence, { answered: number; correct: number }>();
  let timeAnswered = 0, nAnswered = 0, timeCorrect = 0, nCorrect = 0, timeWrong = 0, nWrong = 0;
  if (latestList.length) {
    const testIds = latestList.map((a) => a.test_id as string);
    const [{ data: questions }, { data: responses }] = await Promise.all([
      supabase.from("questions_safe").select("id, test_id, topic").in("test_id", testIds),
      supabase
        .from("responses")
        .select("attempt_id, question_id, selected_option, is_correct, confidence, time_spent_seconds")
        .in("attempt_id", latestList.map((a) => a.id as string)),
    ]);
    const responded = new Map<string, (typeof responses extends (infer R)[] | null ? R : never)>();
    for (const r of responses ?? []) responded.set(`${r.attempt_id}:${r.question_id}`, r);
    const attemptByTest = new Map(latestList.map((a) => [a.test_id as string, a.id as string]));
    for (const q of questions ?? []) {
      const key = q.topic ?? "Untagged";
      const s = topics.get(key) ?? { topic: key, total: 0, correct: 0, wrong: 0, skipped: 0, accuracy: null };
      s.total++;
      const r = responded.get(`${attemptByTest.get(q.test_id as string)}:${q.id}`);
      if (!r?.selected_option) s.skipped++;
      else if (r.is_correct) s.correct++;
      else s.wrong++;
      topics.set(key, s);
    }
    for (const r of responses ?? []) {
      if (!r.selected_option) continue;
      const secs = Number(r.time_spent_seconds ?? 0);
      timeAnswered += secs;
      nAnswered++;
      if (r.is_correct) {
        timeCorrect += secs;
        nCorrect++;
      } else {
        timeWrong += secs;
        nWrong++;
      }
      if (r.confidence !== null && r.confidence !== undefined) {
        const c = conf.get(r.confidence as Confidence) ?? { answered: 0, correct: 0 };
        c.answered++;
        if (r.is_correct) c.correct++;
        conf.set(r.confidence as Confidence, c);
      }
    }
  }
  for (const s of topics.values()) s.accuracy = s.correct + s.wrong ? s.correct / (s.correct + s.wrong) : null;

  return {
    papersAttempted: latestList.length,
    totals,
    accuracy: totals.answered ? totals.correct / totals.answered : null,
    attemptRate: totals.questions ? totals.answered / totals.questions : null,
    averagePct: pcts.length ? pcts.reduce((a, b) => a + b, 0) / pcts.length : null,
    timeline,
    topics: [...topics.values()].sort((a, b) => b.wrong - a.wrong || (a.accuracy ?? 1) - (b.accuracy ?? 1) || b.total - a.total),
    confidence: ([100, 75, 50, 0] as Confidence[])
      .filter((l) => conf.has(l))
      .map((l) => ({ level: l, answered: conf.get(l)!.answered, correct: conf.get(l)!.correct, accuracy: conf.get(l)!.correct / conf.get(l)!.answered })),
    time: {
      avgPerAnswered: nAnswered ? timeAnswered / nAnswered : null,
      avgCorrect: nCorrect ? timeCorrect / nCorrect : null,
      avgWrong: nWrong ? timeWrong / nWrong : null,
    },
  };
}
