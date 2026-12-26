import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DifficultyRating } from "@/components/DifficultyRating";
import { requireUser } from "@/lib/auth/session";
import type { AttemptRow, Confidence, OptionKey } from "@/lib/db/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Result" };

type QuestionRow = { id: string; test_id: string; number: number; topic: string | null; correct_option: OptionKey | null; verified: boolean };
type ResponseRow = {
  question_id: string;
  selected_option: OptionKey | null;
  is_correct: boolean | null;
  confidence: Confidence | null;
  marked_for_review: boolean;
  time_spent_seconds: number;
};
type TestInfo = { id: string | null; code: string; title: string | null; subject: string | null };

function fmtTime(total: number | null) {
  if (total === null) return "–";
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m} min ${s} s` : `${s} s`;
}

function fmtMarks(n: number) {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

const ghostBtn = "flex min-h-11 items-center rounded-lg border border-muted-2 bg-surface px-4 text-[15px] font-semibold text-ink hover:text-ink";
const primaryBtn = "flex min-h-11 items-center rounded-lg bg-primary px-5 text-[15px] font-bold text-white hover:bg-primary-deep hover:text-white";

export default async function ResultPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;

  // The attempt and responses are read under RLS: only the owner gets rows (rule 5).
  const supabase = await createClient();
  const { data: attemptRow } = await supabase.from("attempts").select("*").eq("id", id).maybeSingle();
  if (!attemptRow) notFound();
  const attempt = attemptRow as AttemptRow;
  if (attempt.status !== "submitted") redirect(`/attempts/${id}`);
  const practice = attempt.mode === "practice";
  const wrongOnly = attempt.mode === "wrong_only";
  const subset = attempt.question_ids ?? null;

  // The attempt is closed, so the stored answers may be shown. Full rows are read on the server only.
  const admin = createAdminClient();
  const questionQuery = admin.from("questions").select("id, test_id, number, topic, correct_option, verified");
  const [{ data: responseRows }, { data: questionRows }, { data: testRow }, { data: ratingRow }] = await Promise.all([
    supabase.from("responses").select("question_id, selected_option, is_correct, confidence, marked_for_review, time_spent_seconds").eq("attempt_id", id),
    attempt.test_id ? questionQuery.eq("test_id", attempt.test_id).order("number") : questionQuery.in("id", subset ?? []),
    attempt.test_id ? supabase.from("tests").select("id, code, title, subject").eq("id", attempt.test_id).single() : Promise.resolve({ data: null }),
    attempt.test_id ? supabase.from("test_ratings").select("difficulty").eq("user_id", user.id).eq("test_id", attempt.test_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  if (attempt.test_id && !testRow) notFound();

  let questions = (questionRows ?? []) as QuestionRow[];
  if (practice) {
    // Practice questions keep the shuffled order they were played in.
    const order = new Map((subset ?? []).map((q, i) => [q, i]));
    questions = questions.slice().sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  } else if (subset?.length) {
    questions = questions.filter((q) => subset.includes(q.id));
  }
  const test: TestInfo = testRow
    ? { id: testRow.id as string, code: testRow.code as string, title: (testRow.title as string | null) ?? null, subject: (testRow.subject as string | null) ?? null }
    : { id: null, code: "Practice", title: "Mistakes practice", subject: null };

  // Practice: which paper each question came from, for the table.
  const paperCode = new Map<string, string>();
  if (practice) {
    const testIds = [...new Set(questions.map((q) => q.test_id))];
    const { data: tests } = testIds.length ? await supabase.from("tests").select("id, code").in("id", testIds) : { data: [] };
    for (const t of tests ?? []) paperCode.set(t.id as string, t.code as string);
  }

  const responses = new Map(((responseRows ?? []) as ResponseRow[]).map((r) => [r.question_id, r]));
  const marksCorrect = Number(attempt.marks_correct);
  const marksWrong = Number(attempt.marks_wrong);
  const correct = attempt.correct_count ?? 0;
  const wrong = attempt.wrong_count ?? 0;
  const skipped = attempt.skipped_count ?? 0;
  const score = Number(attempt.score ?? 0);
  const maxScore = questions.length * marksCorrect;
  const answered = correct + wrong;
  const accuracy = answered ? Math.round((correct / answered) * 100) : null;
  const unverified = questions.filter((q) => !q.verified).length;

  type Bucket = { total: number; correct: number; wrong: number; skipped: number; marks: number };
  const bucket = (): Bucket => ({ total: 0, correct: 0, wrong: 0, skipped: 0, marks: 0 });
  const topics = new Map<string, Bucket>();
  const byConfidence = new Map<Confidence, { answered: number; correct: number; wrong: number }>();
  for (const q of questions) {
    const r = responses.get(q.id);
    const t = topics.get(q.topic ?? "Untagged") ?? bucket();
    t.total++;
    if (!r?.selected_option) t.skipped++;
    else if (r.is_correct) {
      t.correct++;
      t.marks += marksCorrect;
    } else {
      t.wrong++;
      t.marks -= marksWrong;
    }
    topics.set(q.topic ?? "Untagged", t);
    if (r?.selected_option && r.confidence !== null) {
      const c = byConfidence.get(r.confidence) ?? { answered: 0, correct: 0, wrong: 0 };
      c.answered++;
      if (r.is_correct) c.correct++;
      else c.wrong++;
      byConfidence.set(r.confidence, c);
    }
  }
  const topicRows = [...topics.entries()].sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0]));
  const confidenceRows = ([100, 75, 50, 0] as Confidence[]).filter((c) => byConfidence.has(c));

  const th = "border-b border-line px-4 py-3 text-left font-semibold text-muted";
  const td = "border-b border-line-soft px-4 py-3";
  const tileBase = "flex flex-col gap-1 rounded-xl p-5";
  const tile = `${tileBase} border border-line bg-surface`;
  const when = attempt.submitted_at ? ` · ${new Date(attempt.submitted_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}` : "";

  return (
    <main className="mx-auto flex max-w-[1160px] flex-col gap-8 px-6 pb-14 pt-9">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-sm font-semibold text-muted">
            {practice ? `Practice ${attempt.attempt_no}` : `${test.code} · attempt ${attempt.attempt_no}`}
            {wrongOnly ? " · wrong answers only" : ""}
            {when}
          </div>
          <h1 className="font-display text-[34px] font-bold leading-[1.15]">{test.title ?? `Test ${test.code}`}</h1>
          <p className="mt-2 text-base text-muted">
            {[
              practice ? `${paperCode.size} paper${paperCode.size === 1 ? "" : "s"}` : test.subject,
              `${questions.length} questions`,
              attempt.timer_minutes ? `${attempt.timer_minutes} min timer` : "no timer",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {practice ? (
            <>
              <Link href="/review" className={ghostBtn}>
                Mistakes
              </Link>
              <Link href="/review#practice" className={primaryBtn}>
                Practice again
              </Link>
            </>
          ) : (
            <>
              <Link href={`/tests/${test.id}/attempts`} className={ghostBtn}>
                All attempts
              </Link>
              <Link href={`/tests/${test.id}/review`} className={ghostBtn}>
                Review answers
              </Link>
              <Link href={`/tests/${test.id}/start`} className={primaryBtn}>
                Reattempt
              </Link>
            </>
          )}
        </div>
      </div>

      <section className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
        <div className={`${tileBase} col-span-2 bg-ink text-ground md:col-span-1`}>
          <div className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ink-muted">Score</div>
          <div className="font-display text-[44px] font-bold leading-[1.1]">{fmtMarks(score)}</div>
          <div className="text-sm text-ink-muted">out of {fmtMarks(maxScore)}</div>
        </div>
        <div className={tile}>
          <div className="text-sm font-semibold text-muted">Correct</div>
          <div className="font-display text-[32px] font-bold text-correct">{correct}</div>
          <div className="text-sm text-muted">+{fmtMarks(correct * marksCorrect)}</div>
        </div>
        <div className={tile}>
          <div className="text-sm font-semibold text-muted">Wrong</div>
          <div className="font-display text-[32px] font-bold text-wrong">{wrong}</div>
          <div className="text-sm text-muted">−{fmtMarks(wrong * marksWrong)}</div>
        </div>
        <div className={tile}>
          <div className="text-sm font-semibold text-muted">Skipped</div>
          <div className="font-display text-[32px] font-bold">{skipped}</div>
          <div className="text-sm text-muted">
            {accuracy === null ? "nothing answered" : `${accuracy}% accuracy`} · {fmtTime(attempt.time_used_seconds)}
          </div>
        </div>
      </section>

      {test.id ? <DifficultyRating testId={test.id} initial={(ratingRow?.difficulty as number | null | undefined) ?? null} /> : null}

      {unverified > 0 ? (
        <div className="rounded-lg bg-wrong-soft p-4 text-sm text-wrong">
          {unverified} question{unverified === 1 ? "" : "s"} here still need a check against the PDF. The score uses the stored answers and is
          re-computed when a question is corrected.
          {test.id ? (
            <>
              {" "}
              <Link href={`/tests/${test.id}/start`} className="font-semibold">
                See which
              </Link>
            </>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-6">
        <section className="flex min-w-0 flex-[2_1_420px] flex-col gap-3">
          <h2 className="font-display text-[22px] font-bold">By topic</h2>
          <div className="overflow-x-auto rounded-xl border border-line bg-surface">
            <table className="w-full min-w-[560px] border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th scope="col" className={th}>Topic</th>
                  <th scope="col" className={`${th} text-right`}>Questions</th>
                  <th scope="col" className={`${th} text-right`}>Correct</th>
                  <th scope="col" className={`${th} text-right`}>Wrong</th>
                  <th scope="col" className={`${th} text-right`}>Skipped</th>
                  <th scope="col" className={`${th} text-right`}>Marks</th>
                </tr>
              </thead>
              <tbody>
                {topicRows.map(([topic, b]) => (
                  <tr key={topic}>
                    <th scope="row" className={`${td} text-left font-semibold`}>{topic}</th>
                    <td className={`${td} text-right`}>{b.total}</td>
                    <td className={`${td} text-right text-correct`}>{b.correct}</td>
                    <td className={`${td} text-right text-wrong`}>{b.wrong}</td>
                    <td className={`${td} text-right text-muted`}>{b.skipped}</td>
                    <td className={`${td} text-right font-semibold`}>{fmtMarks(Math.round(b.marks * 100) / 100)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {attempt.ask_confidence && confidenceRows.length ? (
          <section className="flex min-w-0 flex-[1_1_300px] flex-col gap-3">
            <h2 className="font-display text-[22px] font-bold">By confidence</h2>
            <div className="overflow-x-auto rounded-xl border border-line bg-surface">
              <table className="w-full min-w-[300px] border-separate border-spacing-0 text-sm">
                <thead>
                  <tr>
                    <th scope="col" className={th}>Sure</th>
                    <th scope="col" className={`${th} text-right`}>Answered</th>
                    <th scope="col" className={`${th} text-right`}>Correct</th>
                    <th scope="col" className={`${th} text-right`}>Wrong</th>
                  </tr>
                </thead>
                <tbody>
                  {confidenceRows.map((c) => {
                    const b = byConfidence.get(c)!;
                    return (
                      <tr key={c}>
                        <th scope="row" className={`${td} text-left font-semibold`}>{c}%</th>
                        <td className={`${td} text-right`}>{b.answered}</td>
                        <td className={`${td} text-right text-correct`}>{b.correct}</td>
                        <td className={`${td} text-right text-wrong`}>{b.wrong}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-[22px] font-bold">Question by question</h2>
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full min-w-[720px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th scope="col" className={th}>Q</th>
                {practice ? <th scope="col" className={th}>Paper</th> : null}
                <th scope="col" className={th}>Topic</th>
                <th scope="col" className={th}>Your answer</th>
                <th scope="col" className={th}>Correct</th>
                <th scope="col" className={th}>Result</th>
                {attempt.ask_confidence ? <th scope="col" className={`${th} text-right`}>Sure</th> : null}
                <th scope="col" className={`${th} text-right`}>Time</th>
              </tr>
            </thead>
            <tbody>
              {questions.map((q, i) => {
                const r = responses.get(q.id);
                const picked = r?.selected_option ?? null;
                const result = !picked ? "skipped" : r?.is_correct ? "correct" : "wrong";
                return (
                  <tr key={q.id}>
                    <th scope="row" className={`${td} text-left font-display font-bold`}>
                      {practice ? i + 1 : q.number}
                      {r?.marked_for_review ? <span className="ml-1 text-xs font-semibold text-review">R</span> : null}
                    </th>
                    {practice ? (
                      <td className={`${td} font-semibold`}>
                        <Link href={`/tests/${q.test_id}/review?q=${q.number}`}>
                          {paperCode.get(q.test_id) ?? "–"} <span className="font-normal text-muted">Q{q.number}</span>
                        </Link>
                      </td>
                    ) : null}
                    <td className={`${td} text-muted`}>{q.topic ?? "–"}</td>
                    <td className={`${td} font-semibold`}>{picked ?? <span className="text-muted">–</span>}</td>
                    <td className={`${td} font-semibold`}>
                      {q.correct_option ?? <span className="text-muted">–</span>}
                      {!q.verified ? <span className="ml-1 text-xs font-semibold text-review">needs check</span> : null}
                    </td>
                    <td className={td}>
                      {result === "correct" ? (
                        <span className="rounded-md bg-correct-soft px-2 py-0.5 text-xs font-semibold text-correct">Correct</span>
                      ) : result === "wrong" ? (
                        <span className="rounded-md bg-wrong-soft px-2 py-0.5 text-xs font-semibold text-wrong">Wrong</span>
                      ) : (
                        <span className="rounded-md bg-field px-2 py-0.5 text-xs font-semibold text-muted">Skipped</span>
                      )}
                    </td>
                    {attempt.ask_confidence ? (
                      <td className={`${td} text-right text-muted`}>{r?.confidence !== null && r?.confidence !== undefined ? `${r.confidence}%` : "–"}</td>
                    ) : null}
                    <td className={`${td} text-right text-muted`}>{r ? fmtTime(r.time_spent_seconds) : "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
