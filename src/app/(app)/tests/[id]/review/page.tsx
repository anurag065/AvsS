import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { QuestionCard, type ReviewQuestion } from "@/components/QuestionCard";
import { requireUser } from "@/lib/auth/session";
import { loadNotes } from "@/lib/db/notes";
import { openPracticeQuestionIds } from "@/lib/db/practice";
import type { OptionKey } from "@/lib/db/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Review" };

const FILTERS = ["all", "correct", "wrong", "skipped"] as const;
type Filter = (typeof FILTERS)[number];
const FILTER_LABEL: Record<Filter, string> = { all: "All", correct: "Correct", wrong: "Wrong", skipped: "Skipped" };

// Outcome of a question in the latest submitted attempt, from the stored pick and the printed answer.
function outcome(pick: OptionKey | null | undefined, correct: OptionKey | null): Exclude<Filter, "all"> {
  if (!pick) return "skipped";
  return correct !== null && pick === correct ? "correct" : "wrong";
}

export default async function ReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ q?: string; show?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const { q: only, show: showRaw } = await searchParams;
  const show: Filter = FILTERS.includes(showRaw as Filter) ? (showRaw as Filter) : "all";

  const supabase = await createClient();
  const { data: test } = await supabase.from("tests").select("id, code, title, subject, status, coachings(name)").eq("id", id).maybeSingle();
  if (!test) notFound();

  // Answers are never shown while this user has an open attempt on the paper (rule 7).
  const { data: attempts } = await supabase
    .from("attempts")
    .select("id, status, attempt_no, mode")
    .eq("test_id", id)
    .eq("user_id", user.id)
    .order("attempt_no", { ascending: false });
  const open = (attempts ?? []).find((a) => a.status === "in_progress");
  if (open) redirect(`/attempts/${open.id}`);
  const latest = (attempts ?? []).find((a) => a.status === "submitted" && a.mode === "full") ?? (attempts ?? []).find((a) => a.status === "submitted");

  const picks = new Map<string, OptionKey | null>();
  if (latest) {
    const { data: responses } = await supabase.from("responses").select("question_id, selected_option").eq("attempt_id", latest.id);
    for (const r of responses ?? []) picks.set(r.question_id as string, (r.selected_option as OptionKey | null) ?? null);
  }

  // Full rows, server side with the service role; the attempt is closed so answers may be shown.
  const admin = createAdminClient();
  let query = admin
    .from("questions")
    .select("id, number, body, options, correct_option, topic, source, verified, solution_images, question_image")
    .eq("test_id", id)
    .order("number");
  if (only && /^\d+$/.test(only)) query = query.eq("number", Number(only));
  const { data: rows } = await query;
  // Questions inside an open practice attempt keep their answers hidden until it is submitted (rule 7).
  const inPractice = await openPracticeQuestionIds(supabase, user.id);
  const all = ((rows ?? []) as ReviewQuestion[]).filter((q) => !inPractice.has(q.id));
  const hiddenCount = (rows ?? []).length - all.length;
  const counts: Record<Filter, number> = { all: all.length, correct: 0, wrong: 0, skipped: 0 };
  if (latest) for (const q of all) counts[outcome(picks.get(q.id), q.correct_option)]++;
  const questions = latest && show !== "all" ? all.filter((q) => outcome(picks.get(q.id), q.correct_option) === show) : all;
  const notes = await loadNotes(questions.map((q) => q.id));
  const coaching = (test.coachings as unknown as { name: string } | null)?.name ?? "";

  return (
    <main className="mx-auto flex max-w-[900px] flex-col gap-6 px-6 pb-14 pt-9">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-sm font-semibold text-muted">
            {coaching} · {test.code}
            {latest ? ` · your attempt ${latest.attempt_no}` : ""}
          </div>
          <h1 className="font-display text-[34px] font-bold leading-[1.15]">{test.title ?? `Test ${test.code}`}</h1>
          <p className="mt-2 text-base text-muted">
            {latest ? "Each question with your answer, the printed answer and the solution as printed in the answer PDF." : "You have not attempted this paper yet; the printed answers and solutions are shown."}
          </p>
        </div>
        {latest ? (
          <Link href={`/tests/${id}/attempts`} className="flex min-h-11 items-center rounded-lg border border-muted-2 bg-surface px-4 text-[15px] font-semibold text-ink hover:text-ink">
            All attempts
          </Link>
        ) : null}
      </div>

      {latest ? (
        <nav aria-label="Filter questions" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => {
            const active = f === show && !only;
            return (
              <Link
                key={f}
                href={f === "all" ? `/tests/${id}/review` : `/tests/${id}/review?show=${f}`}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-10 items-center gap-2 rounded-lg border-2 px-4 text-[15px] font-semibold ${
                  active ? "border-primary bg-primary-soft text-primary hover:text-primary" : "border-line bg-surface text-ink hover:border-muted-2 hover:text-ink"
                }`}
              >
                {FILTER_LABEL[f]}
                <span className={`rounded-md px-1.5 text-xs ${f === "correct" ? "bg-correct-soft text-correct" : f === "wrong" ? "bg-wrong-soft text-wrong" : "bg-field text-muted"}`}>
                  {counts[f]}
                </span>
              </Link>
            );
          })}
        </nav>
      ) : null}

      {only ? (
        <Link href={`/tests/${id}/review`} className="self-start text-sm font-semibold">
          ← All questions
        </Link>
      ) : null}

      {hiddenCount ? (
        <div className="rounded-lg bg-primary-soft p-4 text-sm font-semibold text-primary">
          {hiddenCount} question{hiddenCount === 1 ? " is" : "s are"} in your open practice and hidden until you submit it.
        </div>
      ) : null}

      {questions.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface p-6 text-sm text-muted">
          No {show === "all" ? "" : `${FILTER_LABEL[show].toLowerCase()} `}questions in your latest attempt.
        </div>
      ) : null}

      {questions.map((q) => (
        <QuestionCard key={q.id} testId={id} question={q} pick={picks.get(q.id) ?? null} hasAttempt={Boolean(latest)} note={latest ? (notes.get(q.id) ?? null) : undefined} />
      ))}
    </main>
  );
}
