import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ScoreLine } from "@/components/charts";
import { requireUser } from "@/lib/auth/session";
import { loadHistory, type Cell } from "@/lib/db/history";

export const metadata: Metadata = { title: "Attempts" };

function fmtDate(iso: string | null) {
  if (!iso) return "–";
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
function fmtTime(s: number | null) {
  if (s === null) return "–";
  const m = Math.floor(s / 60);
  return m ? `${m} min` : `${s} s`;
}
function fmtMarks(n: number | null) {
  if (n === null) return "–";
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

const CELL: Record<Cell, { cls: string; glyph: string; label: string }> = {
  correct: { cls: "bg-correct-soft text-correct", glyph: "✓", label: "correct" },
  wrong: { cls: "bg-wrong-soft text-wrong", glyph: "✕", label: "wrong" },
  skipped: { cls: "bg-field text-muted", glyph: "–", label: "skipped" },
  na: { cls: "bg-surface text-muted-3", glyph: "·", label: "not in this attempt" },
};

export default async function AttemptsPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const data = await loadHistory(user.id, id);
  if (!data) notFound();
  const { test, attempts, grid, openAttemptId, alwaysWrong } = data;
  const full = attempts.filter((a) => a.mode === "full" && a.maxScore);
  const points = full.map((a) => ({
    label: `#${a.attemptNo}`,
    value: a.maxScore ? (Number(a.score ?? 0) / a.maxScore) * 100 : 0,
    title: `Attempt ${a.attemptNo}: ${fmtMarks(a.score)} of ${fmtMarks(a.maxScore)} (${a.maxScore ? Math.round((Number(a.score ?? 0) / a.maxScore) * 100) : 0}%)`,
  }));

  const th = "border-b border-line px-3 py-2.5 text-left font-semibold text-muted";
  const td = "border-b border-line-soft px-3 py-2.5";

  return (
    <main className="mx-auto flex max-w-[1160px] flex-col gap-7 px-6 pb-14 pt-9">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-sm font-semibold text-muted">
            {test.coachingName} · {test.code}
          </div>
          <h1 className="font-display text-[34px] font-bold leading-[1.15]">{test.title ?? `Test ${test.code}`}</h1>
          <p className="mt-2 text-base text-muted">Your attempts on this paper. Only you can see them.</p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Link href={`/tests/${id}/review`} className="flex min-h-11 items-center rounded-lg border border-muted-2 bg-surface px-4 text-[15px] font-semibold text-ink hover:text-ink">
            Review
          </Link>
          <Link href={`/tests/${id}/start`} className="flex min-h-11 items-center rounded-lg bg-primary px-5 text-[15px] font-bold text-white hover:bg-primary-deep hover:text-white">
            Reattempt
          </Link>
        </div>
      </div>

      {openAttemptId ? (
        <div className="rounded-lg bg-primary-soft p-4 text-sm font-semibold text-primary">
          You have an attempt in progress. <Link href={`/attempts/${openAttemptId}`}>Continue it</Link>; the question grid is hidden until it is submitted.
        </div>
      ) : null}

      {attempts.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface p-8 text-base text-muted">No finished attempts yet.</div>
      ) : (
        <>
          <div className="flex flex-wrap gap-6">
            <section className="flex min-w-0 flex-[1_1_380px] flex-col gap-3 rounded-xl border border-line bg-surface p-5">
              <h2 className="font-display text-[20px] font-bold">Score over attempts</h2>
              {points.length ? <ScoreLine points={points} /> : <p className="text-sm text-muted">No full attempt yet.</p>}
              <p className="text-xs text-muted">Full-paper attempts, as a share of the maximum marks.</p>
            </section>
            <section className="flex min-w-0 flex-[2_1_480px] flex-col gap-3">
              <h2 className="font-display text-[20px] font-bold">All attempts</h2>
              <div className="overflow-x-auto rounded-xl border border-line bg-surface">
                <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">
                  <thead>
                    <tr>
                      <th scope="col" className={th}>#</th>
                      <th scope="col" className={th}>When</th>
                      <th scope="col" className={`${th} text-right`}>Score</th>
                      <th scope="col" className={`${th} text-right`}>Correct</th>
                      <th scope="col" className={`${th} text-right`}>Wrong</th>
                      <th scope="col" className={`${th} text-right`}>Skipped</th>
                      <th scope="col" className={`${th} text-right`}>Time</th>
                      <th scope="col" className={th}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {attempts
                      .slice()
                      .reverse()
                      .map((a) => (
                        <tr key={a.id}>
                          <th scope="row" className={`${td} text-left font-display font-bold`}>
                            {a.attemptNo}
                            {a.mode === "wrong_only" ? <span className="ml-1.5 rounded-md bg-ground px-1.5 text-xs font-semibold text-muted">wrong only · {a.questionCount}</span> : null}
                          </th>
                          <td className={`${td} text-muted`}>{fmtDate(a.submittedAt)}</td>
                          <td className={`${td} text-right font-semibold text-primary`}>
                            {fmtMarks(a.score)} <span className="font-normal text-muted">/ {fmtMarks(a.maxScore)}</span>
                          </td>
                          <td className={`${td} text-right text-correct`}>{a.correct ?? "–"}</td>
                          <td className={`${td} text-right text-wrong`}>{a.wrong ?? "–"}</td>
                          <td className={`${td} text-right text-muted`}>{a.skipped ?? "–"}</td>
                          <td className={`${td} text-right text-muted`}>{fmtTime(a.timeUsedSeconds)}</td>
                          <td className={`${td} text-right`}>
                            <Link href={`/attempts/${a.id}/result`} className="font-semibold">
                              Result
                            </Link>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {grid ? (
            <section className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <h2 className="font-display text-[20px] font-bold">Question by question</h2>
                <span className="text-sm text-muted">
                  {alwaysWrong.length
                    ? `Wrong in every full attempt: ${alwaysWrong.map((n) => `Q${n}`).join(", ")}`
                    : full.length
                      ? "No question was wrong in every full attempt."
                      : ""}
                </span>
              </div>
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                {(["correct", "wrong", "skipped", "na"] as Cell[]).map((c) => (
                  <li key={c} className="flex items-center gap-1.5">
                    <span className={`flex h-5 w-5 items-center justify-center rounded ${CELL[c].cls} text-[11px] font-bold`}>{CELL[c].glyph}</span>
                    {CELL[c].label}
                  </li>
                ))}
              </ul>
              <div className="overflow-x-auto rounded-xl border border-line bg-surface">
                <table className="border-separate border-spacing-0 text-sm">
                  <thead>
                    <tr>
                      <th scope="col" className={`${th} sticky left-0 bg-surface`}>Q</th>
                      <th scope="col" className={th}>Topic</th>
                      {attempts.map((a) => (
                        <th key={a.id} scope="col" className={`${th} text-center`}>
                          <Link href={`/attempts/${a.id}/result`} className="font-semibold">
                            #{a.attemptNo}
                          </Link>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {grid.questions.map((q) => {
                      const flagged = alwaysWrong.includes(q.number);
                      return (
                        <tr key={q.id} className={flagged ? "bg-wrong-soft/40" : ""}>
                          <th scope="row" className={`${td} sticky left-0 bg-surface text-left font-display font-bold`}>
                            <Link href={`/tests/${id}/review?q=${q.number}`}>{q.number}</Link>
                          </th>
                          <td className={`${td} whitespace-nowrap text-muted`}>{q.topic ?? "–"}</td>
                          {attempts.map((a) => {
                            const c = grid.cells[a.id]?.[q.id] ?? "na";
                            return (
                              <td key={a.id} className={`${td} text-center`}>
                                <span className={`inline-flex h-6 w-6 items-center justify-center rounded ${CELL[c].cls} text-xs font-bold`} aria-label={CELL[c].label} title={CELL[c].label}>
                                  {CELL[c].glyph}
                                </span>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </>
      )}
    </main>
  );
}
