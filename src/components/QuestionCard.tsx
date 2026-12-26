import Link from "next/link";
import type { ReactNode } from "react";
import { QuestionNote } from "@/components/QuestionNote";
import { QuestionText } from "@/components/QuestionText";
import { ZoomImage } from "@/components/ZoomImage";
import type { NoteState } from "@/lib/db/notes";
import type { OptionKey } from "@/lib/db/types";
import type { StoredImage } from "@/lib/parse/pipeline";

export type ReviewQuestion = {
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

function pageLabel(images: StoredImage[]): string {
  const pages = [...new Set(images.map((i) => i.page))].sort((a, b) => a - b);
  if (pages.length === 1) return `page ${pages[0]}`;
  return `pages ${pages[0]}–${pages[pages.length - 1]}`;
}

type Props = {
  testId: string;
  question: ReviewQuestion;
  pick: OptionKey | null; // the user's answer in the attempt being reviewed
  hasAttempt: boolean; // false: no attempt yet, so no "your pick" / "skipped" wording
  note?: NoteState | null; // when given, the private note and revised controls are shown
  eyebrow?: ReactNode; // e.g. the paper code on the Mistakes page
};

// One question as printed, the user's pick against the printed answer, and the solution images
// cut from the answer PDF. Only rendered once the user has no open attempt on the paper (rule 7).
export function QuestionCard({ testId, question: q, pick, hasAttempt, note, eyebrow }: Props) {
  const sol = q.solution_images ?? [];
  const qimg = q.question_image ?? [];
  const img = (i: StoredImage) => `/api/tests/${testId}/image?path=${encodeURIComponent(i.path)}`;

  return (
    <article id={`q${q.number}`} className="flex min-w-0 flex-col gap-4 rounded-xl border border-line bg-surface p-6 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {eyebrow}
        <h2 className="font-display text-[22px] font-bold">Q{q.number}</h2>
        {q.topic ? <span className="rounded-md bg-ground px-2 py-0.5 text-xs font-semibold text-muted">{q.topic}</span> : null}
        {!q.verified ? (
          <Link href={`/tests/${testId}/questions/${q.number}/edit`} className="rounded-md bg-wrong-soft px-2 py-0.5 text-xs font-semibold text-wrong">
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
          const isPick = pick === k;
          const cls = isCorrect ? "border-correct bg-correct-soft" : isPick ? "border-wrong bg-wrong-soft" : "border-line bg-surface";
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
      {hasAttempt && pick === null ? <div className="text-sm text-muted">You skipped this question.</div> : null}
      {!q.correct_option ? <div className="text-sm font-semibold text-wrong">No answer letter was found on the Ans) line.</div> : null}

      <section className="flex flex-col gap-2 border-t border-line-soft pt-4">
        <h3 className="text-sm font-semibold text-muted">{sol.length ? `Solution, from the answer PDF, ${pageLabel(sol)}` : "Solution"}</h3>
        {sol.length ? (
          sol.map((i, k) => <ZoomImage key={k} src={img(i)} alt={`Solution to question ${q.number}, answer PDF page ${i.page}`} width={i.width} height={i.height} />)
        ) : (
          <p className="text-sm text-muted">No solution image could be cut from the answer PDF for this question.</p>
        )}
        {q.source ? <div className="text-xs text-muted">Source: {q.source}</div> : null}
      </section>

      {note !== undefined ? <QuestionNote questionId={q.id} initialNote={note?.note ?? null} initialRevisedAt={note?.revisedAt ?? null} /> : null}
    </article>
  );
}
