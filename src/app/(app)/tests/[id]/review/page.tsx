import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { QuestionText } from "@/components/QuestionText";
import { ZoomImage } from "@/components/ZoomImage";
import { requireUser } from "@/lib/auth/session";
import type { OptionKey } from "@/lib/db/types";
import type { StoredImage } from "@/lib/parse/pipeline";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Review" };

type QuestionRow = {
  id: string;
  number: number;
  body: string;
  options: Record<string, string | null> | null;
  correct_option: OptionKey | null;
  topic: string | null;
  source: string | null;
  verified: boolean;
  solution_images: StoredImage[] | null;
  question_image: StoredImage[] | null;
};

const LETTERS: OptionKey[] = ["a", "b", "c", "d"];

const FILTERS = ["all", "correct", "wrong", "skipped"] as const;
type Filter = (typeof FILTERS)[number];
const FILTER_LABEL: Record<Filter, string> = { all: "All", correct: "Correct", wrong: "Wrong", skipped: "Skipped" };

// Outcome of a question in the latest submitted attempt, from the stored pick and the printed answer.
function outcome(pick: OptionKey | null | undefined, correct: OptionKey | null): Exclude<Filter, "all"> {
  if (!pick) return "skipped";
  return correct !== null && pick === correct ? "correct" : "wrong";
}

function pageLabel(images: StoredImage[]): string {
  const pages = [...new Set(images.map((i) => i.page))].sort((a, b) => a - b);
  if (pages.length === 1) return `page ${pages[0]}`;
  return `pages ${pages[0]}–${pages[pages.length - 1]}`;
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
  const all = (rows ?? []) as QuestionRow[];
  const counts: Record<Filter, number> = { all: all.length, correct: 0, wrong: 0, skipped: 0 };
  if (latest) for (const q of all) counts[outcome(picks.get(q.id), q.correct_option)]++;
  const questions = latest && show !== "all" ? all.filter((q) => outcome(picks.get(q.id), q.correct_option) === show) : all;
  const coaching = (test.coachings as unknown as { name: string } | null)?.name ?? "";
  const img = (i: StoredImage) => `/api/tests/${id}/image?path=${encodeURIComponent(i.path)}`;

  return (
    <main className="mx-auto flex max-w-[900px] flex-col gap-6 px-6 pb-14 pt-9">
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
        <nav aria-label="Filter questions" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => {
            const active = f === show && !only;
            return (
              <Link
                key={f}
                href={f === "all" ? `/tests/${id}/review` : `/tests/${id}/review?show=${f}`}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-10 items-center gap-2 rounded-lg border-2 px-4 text-[15px] font-semibold ${
                  active ? "border-primary bg-primary-soft text-primary hover:text-primary" : "border-line bg-white text-ink hover:border-muted-2 hover:text-ink"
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

      {questions.length === 0 ? (
        <div className="rounded-xl border border-line bg-white p-6 text-sm text-muted">
          No {show === "all" ? "" : `${FILTER_LABEL[show].toLowerCase()} `}questions in your latest attempt.
        </div>
      ) : null}

      {questions.map((q) => {
        const picked = picks.get(q.id) ?? null;
        const sol = q.solution_images ?? [];
        const qimg = q.question_image ?? [];
        return (
          <article key={q.id} id={`q${q.number}`} className="flex flex-col gap-4 rounded-xl border border-line bg-white p-6">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <h2 className="font-display text-[22px] font-bold">Q{q.number}</h2>
              {q.topic ? <span className="rounded-md bg-ground px-2 py-0.5 text-xs font-semibold text-muted">{q.topic}</span> : null}
              {!q.verified ? (
                <Link href={`/tests/${id}/questions/${q.number}/edit`} className="rounded-md bg-wrong-soft px-2 py-0.5 text-xs font-semibold text-wrong">
                  Needs check
                </Link>
              ) : null}
              <span className="flex-grow" />
              {qimg.length ? (
                <a href={img(qimg[0])} target="_blank" rel="noreferrer" className="text-sm font-semibold">
                  View original
                </a>
              ) : null}
            </div>

            {q.body?.trim() ? (
              <QuestionText text={q.body} className="text-[16px]" />
            ) : qimg.length ? (
              <div className="flex flex-col gap-2">
                {qimg.map((i, k) => (
                  <ZoomImage key={k} src={img(i)} alt={`Question ${q.number} as printed`} width={i.width} height={i.height} />
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted">Question text not available.</p>
            )}

            <ol className="flex flex-col gap-2">
              {LETTERS.map((k) => {
                const text = q.options?.[k];
                if (!text) return null;
                const isCorrect = q.correct_option === k;
                const isPick = picked === k;
                const cls = isCorrect
                  ? "border-correct bg-correct-soft"
                  : isPick
                    ? "border-wrong bg-wrong-soft"
                    : "border-line bg-white";
                return (
                  <li key={k} className={`flex items-start gap-3 rounded-lg border-2 px-4 py-2.5 text-[15px] leading-relaxed ${cls}`}>
                    <span className="mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-full bg-field font-display text-xs font-bold text-muted">{k}</span>
                    <span className="whitespace-pre-line">{text}</span>
                    <span className="ml-auto flex-none text-xs font-semibold">
                      {isCorrect ? <span className="text-correct">Answer</span> : null}
                      {isPick && !isCorrect ? <span className="text-wrong">Your pick</span> : null}
                      {isPick && isCorrect ? <span className="text-correct"> · yours</span> : null}
                    </span>
                  </li>
                );
              })}
            </ol>
            {latest && picked === null ? <div className="text-sm text-muted">You skipped this question.</div> : null}
            {!q.correct_option ? <div className="text-sm font-semibold text-wrong">No answer letter was found on the Ans) line.</div> : null}

            <section className="flex flex-col gap-2 border-t border-line-soft pt-4">
              <h3 className="text-sm font-semibold text-muted">
                {sol.length ? `Solution, from the answer PDF, ${pageLabel(sol)}` : "Solution"}
              </h3>
              {sol.length ? (
                sol.map((i, k) => <ZoomImage key={k} src={img(i)} alt={`Solution to question ${q.number}, answer PDF page ${i.page}`} width={i.width} height={i.height} />)
              ) : (
                <p className="text-sm text-muted">No solution image could be cut from the answer PDF for this question.</p>
              )}
              {q.source ? <div className="text-xs text-muted">Source: {q.source}</div> : null}
            </section>
          </article>
        );
      })}
    </main>
  );
}
