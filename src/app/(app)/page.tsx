import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { loadHome, type LibraryTest } from "@/lib/db/home";

const ACTIVE_COACHING = "forum-ias";

export default async function HomePage() {
  const user = await requireUser();
  const { coachings, tests, progress } = await loadHome(user.id);
  const active = coachings.find((c) => c.slug === ACTIVE_COACHING) ?? coachings[0];
  const libraryTests = active ? tests.filter((t) => t.coachingId === active.id) : tests;

  return (
    <main className="mx-auto flex max-w-[1160px] flex-col gap-9 px-6 pb-14 pt-9">
      <div className="flex flex-wrap gap-7">
        <section className="flex min-w-0 flex-[999_1_560px] flex-col gap-4.5">
          <div>
            <h1 className="font-display text-[34px] font-bold leading-[1.15]">Start a test</h1>
            <p className="mt-2 text-base text-muted">
              Pick the coaching, then add the question paper and its answer key.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            {coachings.map((c) => {
              const isActive = c.id === active?.id;
              const sub =
                c.testCount > 0
                  ? `${c.testCount} test${c.testCount === 1 ? "" : "s"} in library`
                  : isActive
                    ? "No tests yet"
                    : "Coming later";
              return isActive ? (
                <Link
                  key={c.id}
                  href={`/new?coaching=${c.slug}`}
                  className="flex flex-col gap-1.5 rounded-xl border-2 border-primary bg-white p-5 text-ink hover:text-ink"
                >
                  <span className="font-display text-xl font-bold">{c.name}</span>
                  <span className="text-sm text-muted">{sub}</span>
                </Link>
              ) : (
                <div
                  key={c.id}
                  aria-disabled="true"
                  className="flex flex-col gap-1.5 rounded-xl border border-line bg-white p-5 opacity-60"
                >
                  <span className="font-display text-xl font-bold">{c.name}</span>
                  <span className="text-sm text-muted">{sub}</span>
                </div>
              );
            })}
            <div
              aria-disabled="true"
              className="flex flex-col gap-1.5 rounded-xl border border-dashed border-muted-2 bg-ground p-5 opacity-60"
            >
              <span className="font-display text-xl font-bold">+ Add coaching</span>
              <span className="text-sm text-muted">Any institute with a test code · coming later</span>
            </div>
          </div>
        </section>

        <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-4.5 rounded-[14px] bg-ink p-6 text-white">
          <div className="text-[13px] font-semibold uppercase tracking-[0.08em] text-muted-3">
            Your progress
          </div>
          <div>
            <div className="text-sm font-semibold text-muted-3">Average score</div>
            <div className="font-display text-[44px] font-bold leading-[1.1]">
              {progress.averageScore === null ? "–" : progress.averageScore.toFixed(2)}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="font-display text-[26px] font-bold">{progress.testsAttempted}</div>
              <div className="text-sm text-muted-3">
                {progress.testsAttempted === 1 ? "test attempted" : "tests attempted"}
              </div>
            </div>
            <div>
              <div className="font-display text-[26px] font-bold">{progress.mistakesToRevise}</div>
              <div className="text-sm text-muted-3">mistakes to revise</div>
            </div>
          </div>
          <Link
            href="/review"
            className="flex min-h-11 items-center justify-center rounded-lg bg-white text-[15px] font-bold text-ink hover:text-ink"
          >
            Open mistakes
          </Link>
        </aside>
      </div>

      <section id="tests" className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-[22px] font-bold">
            Test library{active ? ` · ${active.name}` : ""}
          </h2>
          <span className="text-sm text-muted">
            Shared between both of you. A paper is parsed once, then reused by its code.
          </span>
        </div>
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full min-w-[720px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="text-muted">
                <th scope="col" className="w-[10%] border-b border-line px-4 py-3 text-left font-semibold">
                  Code
                </th>
                <th scope="col" className="w-[36%] border-b border-line px-4 py-3 text-left font-semibold">
                  Test
                </th>
                <th scope="col" className="w-[14%] border-b border-line px-4 py-3 text-right font-semibold">
                  Your score
                </th>
                <th scope="col" className="w-[14%] border-b border-line px-4 py-3 text-right font-semibold">
                  Wrong
                </th>
                <th scope="col" className="w-[26%] border-b border-line px-4 py-3 text-right font-semibold">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {libraryTests.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-muted">
                    No tests yet. Pick {active?.name ?? "a coaching"} above and add the first paper.
                  </td>
                </tr>
              ) : (
                libraryTests.map((t, i) => (
                  <LibraryRow
                    key={t.id}
                    test={t}
                    coachingName={active?.name ?? ""}
                    last={i === libraryTests.length - 1}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

function LibraryRow({
  test,
  coachingName,
  last,
}: {
  test: LibraryTest;
  coachingName: string;
  last: boolean;
}) {
  const cell = `px-4 py-4 ${last ? "" : "border-b border-line-soft"}`;
  const meta = [
    coachingName,
    test.subject,
    test.totalQuestions ? `${test.totalQuestions} questions` : null,
    test.addedBy && !test.addedByMe ? `added by ${test.addedBy}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <tr>
      <th scope="row" className={`${cell} text-left font-display font-bold`}>
        {test.code}
      </th>
      <td className={cell}>
        <div className="font-semibold">{test.title ?? `Test ${test.code}`}</div>
        <div className="mt-0.5 text-muted">{meta}</div>
        {test.status === "needs_check" ? (
          <div className="mt-1 text-xs font-semibold text-review">Some questions need a check</div>
        ) : test.status === "parsing" ? (
          <div className="mt-1 text-xs font-semibold text-primary">Still being built</div>
        ) : test.status === "failed" ? (
          <div className="mt-1 text-xs font-semibold text-wrong">Parsing failed</div>
        ) : null}
      </td>
      <td className={`${cell} text-right`}>
        {test.latest ? (
          <span className="font-bold text-primary">{test.latest.score.toFixed(2)}</span>
        ) : (
          <span className="text-muted">Not attempted</span>
        )}
      </td>
      <td className={`${cell} text-right`}>
        {test.latest ? test.latest.wrong : <span className="text-muted">–</span>}
      </td>
      <td className={`${cell} text-right font-semibold`}>
        {test.inProgress ? (
          <Link href={`/attempts/${test.inProgress.attemptId}`}>Resume</Link>
        ) : test.latest ? (
          <>
            <Link href={`/tests/${test.id}/review`}>Review</Link>
            <span className="text-muted-2"> · </span>
            <Link href={`/tests/${test.id}/start`}>Reattempt</Link>
          </>
        ) : (
          <Link href={`/tests/${test.id}/start`}>Start test</Link>
        )}
      </td>
    </tr>
  );
}
