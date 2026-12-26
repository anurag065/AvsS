import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BuildResume } from "@/components/BuildResume";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { discardUnfinishedTest } from "../../actions";
import { StartPanel } from "./StartPanel";

export const metadata: Metadata = { title: "Set up test" };

export default async function StartTestPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const supabase = await createClient();
  const { data: test } = await supabase
    .from("tests")
    .select("id, code, title, subject, total_questions, default_minutes, marks_correct, marks_wrong, status, parse_progress, coachings(name)")
    .eq("id", id)
    .maybeSingle();
  if (!test) notFound();

  const { data: flagged } = await supabase
    .from("questions_safe")
    .select("number")
    .eq("test_id", id)
    .eq("verified", false)
    .order("number");
  const coaching = (test.coachings as unknown as { name: string } | null)?.name ?? "";
  const unfinished = test.status === "parsing" || test.status === "failed";
  const progress = (test.parse_progress as { batches?: unknown[]; done?: number[]; errors?: Record<string, string> } | null) ?? null;
  const build = { done: progress?.done?.length ?? 0, total: progress?.batches?.length ?? 0, error: Object.values(progress?.errors ?? {})[0] ?? null };

  // Offer a wrong-only reattempt when the user's latest finished full attempt has wrong answers (own data only).
  const { data: latestFull } = await supabase
    .from("attempts")
    .select("id, attempt_no")
    .eq("test_id", id)
    .eq("user_id", user.id)
    .eq("status", "submitted")
    .eq("mode", "full")
    .order("attempt_no", { ascending: false })
    .limit(1)
    .maybeSingle();
  let wrongOnly: { count: number; attemptNo: number } | null = null;
  if (latestFull) {
    const { count } = await supabase.from("responses").select("id", { count: "exact", head: true }).eq("attempt_id", latestFull.id).eq("is_correct", false);
    if (count) wrongOnly = { count, attemptNo: latestFull.attempt_no };
  }

  return (
    <main className="mx-auto flex max-w-[1160px] flex-wrap gap-7 px-6 pb-14 pt-9">
      <section className="flex min-w-0 flex-[999_1_520px] flex-col gap-4.5">
        <div>
          <div className="text-sm font-semibold text-muted">{coaching}</div>
          <h1 className="font-display text-[34px] font-bold leading-[1.15]">
            {test.code} <span className="text-muted">·</span> {test.title ?? "Test"}
          </h1>
          <p className="mt-2 text-base text-muted">
            {[test.subject, test.total_questions ? `${test.total_questions} questions` : null].filter(Boolean).join(" · ")}
          </p>
        </div>

        {unfinished ? (
          <div className="flex flex-col gap-3 rounded-xl border border-review/40 bg-surface p-5">
            <div className="text-sm font-semibold">
              This paper is not finished: {build.done} of {build.total} parts built. It opens only once all of it is built and checked.
              {build.error ? <span className="text-wrong"> Last run stopped: {build.error}</span> : null}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <BuildResume testId={test.id} done={build.done} total={build.total} />
              <form action={discardUnfinishedTest}>
                <input type="hidden" name="testId" value={test.id} />
                <button type="submit" className="flex min-h-11 items-center rounded-lg border border-muted-2 bg-surface px-4 text-[15px] font-semibold text-wrong hover:border-wrong">
                  Discard
                </button>
              </form>
            </div>
          </div>
        ) : null}

        {flagged && flagged.length ? (
          <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-5 text-sm">
            <div className="font-semibold text-review">
              {flagged.length} question{flagged.length === 1 ? "" : "s"} need a check. They are scored with the stored answer until corrected.
            </div>
            <div className="flex flex-wrap gap-2">
              {flagged.map((q) => (
                <Link key={q.number} href={`/tests/${id}/questions/${q.number}/edit`} className="rounded-md bg-wrong-soft px-2.5 py-1 font-semibold text-wrong">
                  Q{q.number}
                </Link>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      <aside className="flex min-w-0 flex-[1_1_360px] flex-col gap-5.5 self-start rounded-[14px] border border-line bg-surface p-6">
        <h2 className="font-display text-[22px] font-bold">Test settings</h2>
        <StartPanel
          testId={test.id}
          defaultMinutes={test.default_minutes}
          marksCorrect={Number(test.marks_correct)}
          marksWrong={Number(test.marks_wrong)}
          totalQuestions={test.total_questions}
          wrongOnly={wrongOnly}
          disabled={unfinished}
        />
      </aside>
    </main>
  );
}
