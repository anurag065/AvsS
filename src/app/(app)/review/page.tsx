import type { Metadata } from "next";
import Link from "next/link";
import { PracticePanel } from "@/components/PracticePanel";
import { QuestionCard } from "@/components/QuestionCard";
import { requireUser } from "@/lib/auth/session";
import { loadMistakes } from "@/lib/db/mistakes";
import { loadPractice } from "@/lib/db/practice";

export const metadata: Metadata = { title: "Mistakes" };

function chip(active: boolean) {
  return `flex min-h-9 items-center rounded-full border px-3.5 text-sm font-semibold ${
    active ? "border-primary bg-primary-soft text-primary hover:text-primary" : "border-line bg-surface text-muted hover:border-muted-2 hover:text-ink"
  }`;
}

function fmtMarks(n: number | null) {
  if (n === null) return "–";
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

function timeLeft(seconds: number | null) {
  if (seconds === null) return "no timer";
  if (seconds <= 0) return "time up";
  return `${Math.ceil(seconds / 60)} min left`;
}

export default async function MistakesPage({
  searchParams,
}: {
  searchParams: Promise<{ paper?: string; topic?: string; revised?: string }>;
}) {
  const user = await requireUser();
  const { paper, topic, revised } = await searchParams;
  const showRevised = revised === "1";
  const [{ groups, openAttempts, hiddenInPractice }, practice] = await Promise.all([loadMistakes(user.id), loadPractice(user.id)]);

  const papers = groups.map((g) => g.test);
  const topics = [...new Set(groups.flatMap((g) => g.items.map((i) => i.question.topic ?? "Untagged")))].sort();
  const href = (p: { paper?: string | null; topic?: string | null; revised?: boolean }) => {
    const s = new URLSearchParams();
    const pp = p.paper === undefined ? paper : p.paper;
    const tt = p.topic === undefined ? topic : p.topic;
    const rr = p.revised === undefined ? showRevised : p.revised;
    if (pp) s.set("paper", pp);
    if (tt) s.set("topic", tt);
    if (rr) s.set("revised", "1");
    const q = s.toString();
    return q ? `/review?${q}` : "/review";
  };

  const visible = groups
    .filter((g) => !paper || g.test.id === paper)
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => (!topic || (i.question.topic ?? "Untagged") === topic) && (showRevised || !i.note?.revisedAt)),
    }))
    .filter((g) => g.items.length > 0);
  const totalWrong = groups.reduce((s, g) => s + g.items.length, 0);
  const totalRevised = groups.reduce((s, g) => s + g.items.filter((i) => i.note?.revisedAt).length, 0);
  const shown = visible.reduce((s, g) => s + g.items.length, 0);
  const hiddenNotes = [
    openAttempts ? `${openAttempts} paper${openAttempts === 1 ? "" : "s"} hidden while an attempt is open` : null,
    hiddenInPractice ? `${hiddenInPractice} question${hiddenInPractice === 1 ? "" : "s"} hidden while your practice is open` : null,
  ].filter(Boolean);

  const th = "border-b border-line px-3 py-2.5 text-left font-semibold text-muted";
  const td = "border-b border-line-soft px-3 py-2.5";

  return (
    <main className="mx-auto flex w-full max-w-[900px] min-w-0 flex-col gap-6 px-6 pb-14 pt-9">
      <div>
        <h1 className="font-display text-[34px] font-bold leading-[1.15]">Mistakes</h1>
        <p className="mt-2 text-base text-muted">
          Every question you got wrong in your latest attempt of each paper, in one place. Mark one as revised once you have understood it, or
          practise them again as a short shuffled test.
        </p>
        <p className="mt-1 text-sm text-muted">
          {totalWrong - totalRevised} to revise · {totalRevised} revised
          {hiddenNotes.length ? ` · ${hiddenNotes.join(" · ")}` : ""}
        </p>
      </div>

      {practice.open ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-primary-soft p-4 text-sm font-semibold text-primary">
          <span>
            Practice {practice.open.attemptNo} is in progress: {practice.open.count} questions, {timeLeft(practice.open.remainingSeconds)}.
          </span>
          <Link href={`/attempts/${practice.open.attemptId}`} className="flex min-h-10 items-center rounded-lg bg-primary px-4 text-white hover:bg-primary-deep hover:text-white">
            Continue practice
          </Link>
        </div>
      ) : shown > 0 ? (
        <PracticePanel pool={shown} paper={paper ?? null} topic={topic ?? null} includeRevised={showRevised} />
      ) : null}

      {groups.length ? (
        <div className="flex flex-col gap-3">
          {papers.length > 1 ? (
            <nav aria-label="Filter by paper" className="flex flex-wrap gap-2">
              <Link href={href({ paper: null })} aria-current={!paper ? "page" : undefined} className={chip(!paper)}>
                All papers
              </Link>
              {papers.map((p) => (
                <Link key={p.id} href={href({ paper: p.id })} aria-current={paper === p.id ? "page" : undefined} className={chip(paper === p.id)}>
                  {p.code}
                </Link>
              ))}
            </nav>
          ) : null}
          <nav aria-label="Filter by topic" className="flex flex-wrap gap-2">
            <Link href={href({ topic: null })} aria-current={!topic ? "page" : undefined} className={chip(!topic)}>
              All topics
            </Link>
            {topics.map((t) => (
              <Link key={t} href={href({ topic: t })} aria-current={topic === t ? "page" : undefined} className={chip(topic === t)}>
                {t}
              </Link>
            ))}
          </nav>
          <Link href={href({ revised: !showRevised })} className="self-start text-sm font-semibold">
            {showRevised ? "Hide revised" : `Show revised (${totalRevised})`}
          </Link>
        </div>
      ) : null}

      {groups.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface p-8 text-base text-muted">
          {openAttempts
            ? "Finish your open attempt to see its mistakes here."
            : hiddenInPractice
              ? "All your mistakes are in the open practice. Finish it to see them here again."
              : "No mistakes yet. Finish a test and the questions you got wrong will collect here."}
        </div>
      ) : shown === 0 ? (
        <div className="rounded-xl border border-line bg-surface p-8 text-base text-muted">
          {showRevised ? "Nothing matches these filters." : "Everything here is revised. Show revised to see them again."}
        </div>
      ) : null}

      {visible.map((g) => (
        <section key={g.test.id} className="flex flex-col gap-4">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="font-display text-[22px] font-bold">{g.test.code}</h2>
            <span className="text-sm text-muted">
              {[g.test.coachingName, g.test.title].filter(Boolean).join(" · ")} · attempt {g.attemptNo} · {g.items.length} shown
            </span>
            <span className="flex-grow" />
            <Link href={`/tests/${g.test.id}/review?show=wrong`} className="text-sm font-semibold">
              Open paper review
            </Link>
          </div>
          {g.items.map((i) => (
            <QuestionCard key={i.question.id} testId={g.test.id} question={i.question} pick={i.pick} hasAttempt note={i.note} />
          ))}
        </section>
      ))}

      {practice.finished.length ? (
        <section className="flex flex-col gap-3">
          <h2 className="font-display text-[22px] font-bold">Past practices</h2>
          <div className="overflow-x-auto rounded-xl border border-line bg-surface">
            <table className="w-full min-w-[520px] border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th scope="col" className={th}>Practice</th>
                  <th scope="col" className={th}>When</th>
                  <th scope="col" className={`${th} text-right`}>Questions</th>
                  <th scope="col" className={`${th} text-right`}>Correct</th>
                  <th scope="col" className={`${th} text-right`}>Wrong</th>
                  <th scope="col" className={`${th} text-right`}>Score</th>
                </tr>
              </thead>
              <tbody>
                {practice.finished.map((p) => (
                  <tr key={p.id}>
                    <td className={`${td} font-semibold`}>
                      <Link href={`/attempts/${p.id}/result`}>#{p.attemptNo}</Link>
                    </td>
                    <td className={`${td} text-muted`}>
                      {p.submittedAt ? new Date(p.submittedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "–"}
                    </td>
                    <td className={`${td} text-right`}>{p.count}</td>
                    <td className={`${td} text-right text-correct`}>{p.correct ?? "–"}</td>
                    <td className={`${td} text-right text-wrong`}>{p.wrong ?? "–"}</td>
                    <td className={`${td} text-right`}>
                      <span className="font-semibold text-primary">{fmtMarks(p.score)}</span> <span className="text-muted">/ {fmtMarks(p.maxScore)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </main>
  );
}
