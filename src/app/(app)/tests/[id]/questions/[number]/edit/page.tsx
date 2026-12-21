import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { saveCorrection } from "./actions";

export const metadata: Metadata = { title: "Check a question" };

export default async function EditQuestionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; number: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  await requireUser();
  const { id, number } = await params;
  const { saved } = await searchParams;

  // Full rows (answer and explanation included) are read on the server only. This page is a
  // correction tool for flagged questions, not a test screen.
  const supabase = createAdminClient();
  const { data: q } = await supabase
    .from("questions")
    .select("*")
    .eq("test_id", id)
    .eq("number", Number(number))
    .maybeSingle();
  if (!q) notFound();
  const { data: test } = await supabase.from("tests").select("code, title").eq("id", id).single();
  const options = (q.options ?? {}) as Record<string, string | null>;
  const errors = (q.verify_errors ?? []) as string[];

  const field =
    "w-full rounded-lg border border-muted-2 px-3 py-2 text-[15px] leading-relaxed outline-none focus:border-primary focus:ring-2 focus:ring-primary-soft";

  return (
    <main className="mx-auto flex max-w-[900px] flex-col gap-6 px-6 pb-14 pt-9">
      <div>
        <div className="text-sm font-semibold text-muted">
          <Link href={`/tests/${id}/start`}>{test?.code}</Link> · {test?.title}
        </div>
        <h1 className="font-display text-[34px] font-bold leading-[1.15]">Q{q.number}: check against the PDF</h1>
        <p className="mt-2 text-base text-muted">
          Everything below must match the PDF word for word. Fix only what the PDF shows differently, then save.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <a
          href={`/api/tests/${id}/pdf?which=sol&page=${q.sol_page ?? 1}`}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-11 items-center rounded-lg border border-muted-2 bg-white px-4 text-sm font-semibold text-ink"
        >
          Open solutions PDF{q.sol_page ? ` at page ${q.sol_page}` : ""}
        </a>
        <a
          href={`/api/tests/${id}/pdf?which=qp&page=1`}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-11 items-center rounded-lg border border-muted-2 bg-white px-4 text-sm font-semibold text-ink"
        >
          Open question paper
        </a>
        {q.verified ? (
          <span className="rounded-md bg-correct-soft px-2.5 py-1 text-sm font-semibold text-correct">Verified</span>
        ) : (
          <span className="rounded-md bg-wrong-soft px-2.5 py-1 text-sm font-semibold text-wrong">Needs check</span>
        )}
      </div>

      {errors.length ? (
        <ul className="flex flex-col gap-1 rounded-lg bg-wrong-soft p-4 text-sm text-wrong">
          {errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      ) : null}
      {saved ? <div className="rounded-lg bg-correct-soft p-4 text-sm font-semibold text-correct">Saved. Scores were recalculated.</div> : null}

      <form action={saveCorrection} className="flex flex-col gap-5 rounded-[14px] border border-line bg-white p-6">
        <input type="hidden" name="testId" value={id} />
        <input type="hidden" name="questionId" value={q.id} />

        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Question text (Markdown for tables)
          <textarea name="body" defaultValue={q.body} rows={6} className={field} />
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {(["a", "b", "c", "d"] as const).map((k) => (
            <label key={k} className="flex flex-col gap-1.5 text-sm font-semibold">
              Option {k}
              <textarea name={`option_${k}`} defaultValue={options[k] ?? ""} rows={2} className={field} />
            </label>
          ))}
        </div>

        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Correct option (letter on the Ans line)
          <select name="correct_option" defaultValue={q.correct_option ?? ""} className={`${field} max-w-40`}>
            <option value="">not printed</option>
            {["a", "b", "c", "d"].map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Explanation (the whole Exp block)
          <textarea name="explanation" defaultValue={q.explanation ?? ""} rows={14} className={field} />
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            Subject
            <input name="subject" defaultValue={q.subject ?? ""} className={field} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            Topic
            <input name="topic" defaultValue={q.topic ?? ""} className={field} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            Source (exam origin)
            <input name="source" defaultValue={q.source ?? ""} className={field} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            Solutions PDF page
            <input name="sol_page" type="number" defaultValue={q.sol_page ?? ""} className={field} />
          </label>
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Sources (reference lines)
          <textarea name="sources" defaultValue={q.sources ?? ""} rows={3} className={field} />
        </label>

        <div className="flex flex-wrap items-center gap-3 border-t border-line-soft pt-4">
          <button type="submit" className="flex min-h-12 items-center rounded-[10px] bg-primary px-6 text-base font-bold text-white hover:bg-primary-deep">
            Save and mark as verified
          </button>
          <span className="text-sm text-muted">Submitted attempts on this test are re-scored with the saved answer.</span>
        </div>
      </form>
    </main>
  );
}
