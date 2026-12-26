import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";
import { isCoachingEnabled } from "@/lib/coachings";
import { BuildResume } from "@/components/BuildResume";
import { SearchBox } from "@/components/SearchBox";
import { Tabs } from "@/components/Tabs";
import { loadHome, type LibraryTest } from "@/lib/db/home";
import { discardUnfinishedTest } from "./tests/actions";

type TabKey = "to-attempt" | "attempted";

function fmtDate(iso: string | null) {
  if (!iso) return "–";
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function fmtScore(n: number) {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

function timeLeft(seconds: number | null) {
  if (seconds === null) return "No timer";
  if (seconds <= 0) return "Time up";
  if (seconds < 60) return "<1 min left";
  return `${Math.ceil(seconds / 60)} min left`;
}

const btnPrimary =
  "flex min-h-11 items-center justify-center rounded-lg bg-primary px-5 text-[15px] font-bold text-white hover:bg-primary-deep hover:text-white";
const btnGhost =
  "flex min-h-11 items-center justify-center rounded-lg border border-muted-2 bg-surface px-4 text-[15px] font-semibold text-ink hover:border-ink hover:text-ink";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; coaching?: string; q?: string }>;
}) {
  const user = await requireUser();
  const { tab: tabParam, coaching: coachingParam, q } = await searchParams;
  const { coachings, tests, progress, openPractice } = await loadHome(user.id);

  // Coaching filter: only coachings that can be picked or already hold tests.
  const filterable = coachings.filter((c) => isCoachingEnabled(c.slug) || c.testCount > 0);
  const activeCoaching = filterable.find((c) => c.slug === coachingParam) ?? null;
  const byCoaching = activeCoaching ? tests.filter((t) => t.coachingId === activeCoaching.id) : tests;
  // Search by the paper code (as printed), falling back to the title and subject.
  const query = (q ?? "").trim().toLowerCase();
  const visible = query
    ? byCoaching.filter((t) => [t.code, t.title ?? "", t.subject ?? ""].some((s) => s.toLowerCase().includes(query)))
    : byCoaching;

  const building = visible.filter((t) => t.build);
  const toAttempt = visible
    .filter((t) => (t.status === "ready" || t.status === "needs_check") && !t.latest)
    .sort((a, b) => Number(Boolean(b.inProgress)) - Number(Boolean(a.inProgress)) || b.createdAt.localeCompare(a.createdAt));
  const attempted = visible
    .filter((t) => t.latest)
    .sort((a, b) => (b.lastAttemptedAt ?? "").localeCompare(a.lastAttemptedAt ?? ""));

  const initialTab: TabKey =
    tabParam === "attempted" || tabParam === "to-attempt" ? tabParam : toAttempt.length > 0 ? "to-attempt" : "attempted";

  const hrefWith = (coaching: string | null) => {
    const p = new URLSearchParams();
    if (coaching) p.set("coaching", coaching);
    if (tabParam) p.set("tab", tabParam);
    if (query) p.set("q", q!.trim());
    const s = p.toString();
    return s ? `/?${s}` : "/";
  };

  return (
    <main className="mx-auto flex max-w-[1160px] flex-col gap-7 px-6 pb-14 pt-9">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
        <h1 className="font-display text-[34px] font-bold leading-[1.15]">Your tests</h1>
        <Link href="/new" className={btnPrimary}>
          Add a new paper
        </Link>
        <aside className="flex w-full flex-wrap items-center gap-x-6 gap-y-3 rounded-xl bg-ink px-5 py-4 text-ground md:ml-auto md:w-auto">
          <div>
            <div className="text-xs font-semibold text-ink-muted">Average score</div>
            <div className="font-display text-[26px] font-bold leading-[1.1]">
              {progress.averageScore === null ? "–" : progress.averageScore.toFixed(2)}
            </div>
          </div>
          <div>
            <div className="text-xs font-semibold text-ink-muted">Attempted</div>
            <div className="font-display text-[26px] font-bold leading-[1.1]">{progress.testsAttempted}</div>
          </div>
          <div>
            <div className="text-xs font-semibold text-ink-muted">To revise</div>
            <div className="font-display text-[26px] font-bold leading-[1.1]">{progress.mistakesToRevise}</div>
          </div>
          <Link href="/review" className="flex min-h-10 items-center rounded-lg bg-surface px-3.5 text-sm font-bold text-ink hover:text-ink">
            Open mistakes
          </Link>
          {openPractice ? (
            <Link href={`/attempts/${openPractice.attemptId}`} className="flex min-h-10 items-center rounded-lg bg-primary px-3.5 text-sm font-bold text-white hover:bg-primary-deep hover:text-white">
              Continue practice · {timeLeft(openPractice.remainingSeconds)}
            </Link>
          ) : null}
        </aside>
      </div>

      <section id="tests" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Suspense fallback={null}>
            <SearchBox placeholder="Search by paper code, e.g. 421101" label="Search tests by paper code" />
          </Suspense>
          {query ? (
            <span className="text-sm text-muted">
              {visible.length} paper{visible.length === 1 ? "" : "s"} match &ldquo;{q!.trim()}&rdquo; ·{" "}
              <Link href={activeCoaching ? `/?coaching=${activeCoaching.slug}` : "/"} className="font-semibold">
                Clear
              </Link>
            </span>
          ) : null}
        </div>
        {filterable.length > 0 ? (
          <nav aria-label="Filter by coaching" className="flex flex-wrap gap-2">
            {[{ slug: null as string | null, name: "All" }, ...filterable.map((c) => ({ slug: c.slug as string | null, name: c.name }))].map((c) => {
              const active = (activeCoaching?.slug ?? null) === c.slug;
              return (
                <Link
                  key={c.slug ?? "all"}
                  href={hrefWith(c.slug)}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-9 items-center rounded-full border px-3.5 text-sm font-semibold ${
                    active ? "border-primary bg-primary-soft text-primary hover:text-primary" : "border-line bg-surface text-muted hover:border-muted-2 hover:text-ink"
                  }`}
                >
                  {c.name}
                </Link>
              );
            })}
          </nav>
        ) : null}

        {building.length ? <BuildingList tests={building} /> : null}

        <Suspense fallback={null}>
          <Tabs<TabKey>
            label="Your tests"
            tabs={[
              { key: "to-attempt", label: "To attempt", count: toAttempt.length },
              { key: "attempted", label: "Attempted", count: attempted.length },
            ]}
            initial={initialTab}
            panels={{
              "to-attempt": <ToAttemptList tests={toAttempt} />,
              attempted: <AttemptedList tests={attempted} />,
            }}
          />
        </Suspense>
      </section>
    </main>
  );
}

function TitleCell({ test }: { test: LibraryTest }) {
  const meta = [test.coachingName, test.subject, test.totalQuestions ? `${test.totalQuestions} questions` : null].filter(Boolean).join(" · ");
  return (
    <div className="min-w-0">
      <div className="font-semibold">{test.title ?? `Test ${test.code}`}</div>
      <div className="mt-0.5 text-sm text-muted">{meta}</div>
      {test.status === "needs_check" ? <div className="mt-1 text-xs font-semibold text-review">Some questions need a check</div> : null}
    </div>
  );
}

// Papers whose build stopped half way. They are not attemptable until every part is built and
// checked; finish them here or throw them away.
function BuildingList({ tests }: { tests: LibraryTest[] }) {
  return (
    <section aria-label="Papers being built" className="flex flex-col gap-3 rounded-xl border border-review/40 bg-surface p-5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="font-display text-[20px] font-bold">Being built</h2>
        <span className="text-sm text-muted">A paper opens only once all of it is built and checked.</span>
      </div>
      <ul className="flex flex-col divide-y divide-line-soft">
        {tests.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 py-3">
            <div className="font-display text-lg font-bold">{t.code}</div>
            <div className="min-w-0 flex-grow">
              <div className="font-semibold">{t.title ?? `Test ${t.code}`}</div>
              <div className="mt-0.5 text-sm text-muted">
                {t.coachingName} · {t.build!.done} of {t.build!.total} parts built
                {t.build!.error ? <span className="text-wrong"> · stopped: {t.build!.error}</span> : null}
              </div>
            </div>
            <BuildResume testId={t.id} done={t.build!.done} total={t.build!.total} />
            <form action={discardUnfinishedTest}>
              <input type="hidden" name="testId" value={t.id} />
              <button type="submit" className="flex min-h-11 items-center rounded-lg border border-muted-2 bg-surface px-4 text-[15px] font-semibold text-wrong hover:border-wrong">
                Discard
              </button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ToAttemptList({ tests }: { tests: LibraryTest[] }) {
  if (tests.length === 0) {
    return (
      <div className="flex flex-col items-start gap-4 rounded-xl border border-line bg-surface p-8">
        <div className="text-base text-muted">Nothing here. Add a new paper, or clear the search.</div>
        <Link href="/new" className={btnPrimary}>
          Add a new paper
        </Link>
      </div>
    );
  }
  return (
    <ul className="flex flex-col divide-y divide-line-soft rounded-xl border border-line bg-surface">
      {tests.map((t) => (
        <li key={t.id} className="grid grid-cols-1 gap-x-6 gap-y-3 px-5 py-4 md:grid-cols-[84px_minmax(0,1fr)_auto_auto] md:items-center">
          <div className="font-display text-lg font-bold">{t.code}</div>
          <TitleCell test={t} />
          <div className="text-sm text-muted md:text-right">
            Added by {t.addedByMe ? "you" : (t.addedBy ?? "–")} · {fmtDate(t.createdAt)}
          </div>
          {t.inProgress ? (
            <Link href={`/attempts/${t.inProgress.attemptId}`} className={btnPrimary}>
              Continue · {timeLeft(t.inProgress.remainingSeconds)}
            </Link>
          ) : (
            <Link href={`/tests/${t.id}/start`} className={btnGhost}>
              Start test
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}

function AttemptedList({ tests }: { tests: LibraryTest[] }) {
  if (tests.length === 0) {
    return <div className="rounded-xl border border-line bg-surface p-8 text-base text-muted">No finished test here yet.</div>;
  }
  const stat = (label: string, value: string, cls = "") => (
    <div className="flex flex-col">
      <span className="text-xs font-semibold text-muted">{label}</span>
      <span className={`font-display text-[17px] font-bold ${cls}`}>{value}</span>
    </div>
  );
  return (
    <ul className="flex flex-col divide-y divide-line-soft rounded-xl border border-line bg-surface">
      {tests.map((t) => (
        <li key={t.id} className="grid grid-cols-1 gap-x-6 gap-y-3 px-5 py-4 md:grid-cols-[84px_minmax(0,1fr)_auto] md:grid-rows-[auto_auto] md:items-center">
          <div className="font-display text-lg font-bold md:row-span-2 md:self-start">{t.code}</div>
          <TitleCell test={t} />
          <dl className="grid grid-cols-3 gap-x-5 gap-y-2 sm:grid-cols-6 md:col-start-2 md:row-start-2">
            {stat("Latest", fmtScore(t.latest!.score), "text-primary")}
            {stat("Best", t.best === null ? "–" : fmtScore(t.best))}
            <div className="flex flex-col">
              <span className="text-xs font-semibold text-muted">Attempts</span>
              <Link href={`/tests/${t.id}/attempts`} className="font-display text-[17px] font-bold">
                {t.attemptsCount}
              </Link>
            </div>
            {stat("Wrong", String(t.latest!.wrong), "text-wrong")}
            {stat("Last", fmtDate(t.lastAttemptedAt))}
            {stat("Felt", t.difficulty === null ? "–" : `${t.difficulty}/10`, t.difficulty === null ? "text-muted-2" : "")}
          </dl>
          <div className="flex flex-wrap gap-2 md:col-start-3 md:row-span-2 md:row-start-1 md:self-center">
            <Link href={`/tests/${t.id}/review`} className={btnGhost}>
              Review
            </Link>
            <Link href={`/tests/${t.id}/start`} className={btnPrimary}>
              Reattempt
            </Link>
          </div>
        </li>
      ))}
    </ul>
  );
}
