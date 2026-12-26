import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DuelBar, OutcomeBar, PairedBars, PercentBar, ScoreLine } from "@/components/charts";
import { Tabs } from "@/components/Tabs";
import { allowedUsers } from "@/lib/auth/allowlist";
import { requireUser } from "@/lib/auth/session";
import { loadAnalytics, type AnalyticsData } from "@/lib/db/analytics";
import { loadCompare, type CompareData, type UserTally } from "@/lib/db/compare";

export const metadata: Metadata = { title: "Analytics" };

type TabKey = "you" | "compare";

const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);
const secs = (v: number | null) => (v === null ? "–" : v >= 60 ? `${Math.floor(v / 60)} min ${Math.round(v % 60)} s` : `${Math.round(v)} s`);
const fmtMarks = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

const th = "border-b border-line px-3 py-2.5 text-left font-semibold text-muted";
const td = "border-b border-line-soft px-3 py-2.5";
const tile = "flex flex-col gap-1 rounded-xl border border-line bg-surface p-5";

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireUser();
  const { tab } = await searchParams;
  const [a, compare] = await Promise.all([loadAnalytics(user.id), loadCompare(user.id)]);
  const other = compare?.users.find((u) => !u.isMe)?.name ?? allowedUsers().find((u) => u.email !== user.email.toLowerCase())?.name ?? null;
  const initial: TabKey = tab === "compare" ? "compare" : "you";

  return (
    <main className="mx-auto flex max-w-[1160px] flex-col gap-6 px-6 pb-14 pt-9">
      <h1 className="font-display text-[34px] font-bold leading-[1.15]">Analytics</h1>
      <Suspense fallback={null}>
        <Tabs<TabKey>
          label="Analytics"
          initial={initial}
          tabs={[
            { key: "you", label: "Your numbers" },
            { key: "compare", label: other ? `Compare with ${other}` : "Compare" },
          ]}
          panels={{
            you: <YourNumbers a={a} />,
            compare: <Compare data={compare} meName={user.displayName} otherName={other} />,
          }}
        />
      </Suspense>
    </main>
  );
}

function YourNumbers({ a }: { a: AnalyticsData }) {
  if (a.papersAttempted === 0) {
    return (
      <div className="flex flex-col items-start gap-4 rounded-xl border border-line bg-surface p-8">
        <div className="text-base text-muted">Finish a test and your numbers will appear here.</div>
        <Link href="/" className="flex min-h-11 items-center rounded-lg bg-primary px-5 text-[15px] font-bold text-white hover:bg-primary-deep hover:text-white">
          Your tests
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <p className="text-base text-muted">
        From your latest full attempt of each paper ({a.papersAttempted} paper{a.papersAttempted === 1 ? "" : "s"}). Practice attempts are not counted.
      </p>

      <section className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
        <div className="flex flex-col gap-1 rounded-xl bg-ink p-5 text-ground">
          <div className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">Average score</div>
          <div className="font-display text-[36px] font-bold leading-[1.1]">{pct(a.averagePct === null ? null : a.averagePct / 100)}</div>
          <div className="text-sm text-ink-muted">of the maximum</div>
        </div>
        <div className={tile}>
          <div className="text-sm font-semibold text-muted">Accuracy</div>
          <div className="font-display text-[32px] font-bold text-correct">{pct(a.accuracy)}</div>
          <div className="text-sm text-muted">
            {a.totals.correct} right of {a.totals.answered} answered
          </div>
        </div>
        <div className={tile}>
          <div className="text-sm font-semibold text-muted">Attempted</div>
          <div className="font-display text-[32px] font-bold">{pct(a.attemptRate)}</div>
          <div className="text-sm text-muted">
            {a.totals.skipped} of {a.totals.questions} skipped
          </div>
        </div>
        <div className={tile}>
          <div className="text-sm font-semibold text-muted">Time per answer</div>
          <div className="font-display text-[32px] font-bold">{secs(a.time.avgPerAnswered)}</div>
          <div className="text-sm text-muted">
            right {secs(a.time.avgCorrect)} · wrong {secs(a.time.avgWrong)}
          </div>
        </div>
      </section>

      <div className="flex flex-wrap gap-6">
        <section className="flex min-w-0 flex-[1_1_420px] flex-col gap-3 rounded-xl border border-line bg-surface p-5">
          <h2 className="font-display text-[20px] font-bold">Scores over time</h2>
          <ScoreLine
            points={a.timeline.map((p) => ({
              label: `${p.code} #${p.attemptNo}`,
              value: p.pct,
              title: `${p.code} attempt ${p.attemptNo}: ${p.score} of ${p.maxScore} (${Math.round(p.pct)}%) on ${new Date(p.submittedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`,
            }))}
          />
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th scope="col" className={th}>Paper</th>
                <th scope="col" className={th}>When</th>
                <th scope="col" className={`${th} text-right`}>Score</th>
              </tr>
            </thead>
            <tbody>
              {a.timeline
                .slice()
                .reverse()
                .map((p) => (
                  <tr key={p.attemptId}>
                    <td className={`${td} font-semibold`}>
                      <Link href={`/tests/${p.testId}/attempts`}>{p.code}</Link> <span className="font-normal text-muted">#{p.attemptNo}</span>
                    </td>
                    <td className={`${td} text-muted`}>{new Date(p.submittedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</td>
                    <td className={`${td} text-right`}>
                      <span className="font-semibold text-primary">{p.score}</span> <span className="text-muted">/ {p.maxScore}</span>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </section>

        {a.confidence.length ? (
          <section className="flex min-w-0 flex-[1_1_320px] flex-col gap-3 rounded-xl border border-line bg-surface p-5">
            <h2 className="font-display text-[20px] font-bold">Confidence vs result</h2>
            <p className="text-sm text-muted">How often you were right at each confidence you gave.</p>
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th scope="col" className={th}>Said</th>
                  <th scope="col" className={th}>Were right</th>
                  <th scope="col" className={`${th} text-right`}>Answered</th>
                </tr>
              </thead>
              <tbody>
                {a.confidence.map((c) => (
                  <tr key={c.level}>
                    <th scope="row" className={`${td} text-left font-display font-bold`}>{c.level}%</th>
                    <td className={`${td} w-1/2`}>
                      <div className="flex items-center gap-2">
                        <PercentBar pct={c.accuracy * 100} label={`Right when ${c.level}% sure`} />
                        <span className="w-10 text-right font-semibold">{Math.round(c.accuracy * 100)}%</span>
                      </div>
                    </td>
                    <td className={`${td} text-right text-muted`}>{c.answered}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}
      </div>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 className="font-display text-[20px] font-bold">By topic</h2>
          <span className="text-sm text-muted">Weakest first: most wrong, then lowest accuracy.</span>
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-correct" /> correct</li>
          <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-wrong" /> wrong</li>
          <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-muted-3" /> skipped</li>
        </ul>
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th scope="col" className={th}>Topic</th>
                <th scope="col" className={`${th} w-2/5`}>Outcomes</th>
                <th scope="col" className={`${th} text-right`}>Questions</th>
                <th scope="col" className={`${th} text-right`}>Correct</th>
                <th scope="col" className={`${th} text-right`}>Wrong</th>
                <th scope="col" className={`${th} text-right`}>Skipped</th>
                <th scope="col" className={`${th} text-right`}>Accuracy</th>
              </tr>
            </thead>
            <tbody>
              {a.topics.map((t) => (
                <tr key={t.topic}>
                  <th scope="row" className={`${td} text-left font-semibold`}>{t.topic}</th>
                  <td className={td}>
                    <OutcomeBar correct={t.correct} wrong={t.wrong} skipped={t.skipped} label={t.topic} />
                  </td>
                  <td className={`${td} text-right`}>{t.total}</td>
                  <td className={`${td} text-right text-correct`}>{t.correct}</td>
                  <td className={`${td} text-right text-wrong`}>{t.wrong}</td>
                  <td className={`${td} text-right text-muted`}>{t.skipped}</td>
                  <td className={`${td} text-right font-semibold`}>{pct(t.accuracy)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// ---- compare -------------------------------------------------------------------------------------

const RANK = [
  { badge: "bg-rank1 text-white", text: "text-rank1", soft: "bg-rank1-soft", border: "border-rank1" },
  { badge: "bg-rank2 text-white", text: "text-rank2", soft: "bg-rank2-soft", border: "border-rank2" },
] as const;
const NEUTRAL = { badge: "bg-field text-muted", text: "text-ink", soft: "bg-surface", border: "border-line" } as const;

const fmtPct = (v: number | null) => (v === null ? "–" : `${Math.round(v)}%`);
const fmtMin = (s: number | null) => (s === null ? "–" : `${Math.round(s / 60)} min`);

function Ranking({ title, note, rows, value, sub, tie }: { title: string; note: string; rows: UserTally[]; value: (t: UserTally) => string; sub: (t: UserTally) => string; tie: boolean }) {
  return (
    <section className="flex min-w-0 flex-[1_1_300px] flex-col gap-3 rounded-xl border border-line bg-surface p-5">
      <div>
        <h3 className="font-display text-[18px] font-bold">{title}</h3>
        <p className="mt-0.5 text-sm text-muted">{note}</p>
      </div>
      <ol className="flex flex-col gap-2">
        {rows.map((t, i) => {
          const c = tie ? NEUTRAL : (RANK[i] ?? NEUTRAL);
          return (
            <li key={t.user.id} className={`flex items-center gap-3 rounded-lg border px-3.5 py-3 ${c.soft} ${c.border}`}>
              <span className={`flex h-8 w-8 flex-none items-center justify-center rounded-full font-display text-sm font-bold ${c.badge}`}>{tie ? "=" : i + 1}</span>
              <div className="min-w-0 flex-grow">
                <div className="font-semibold">
                  {t.user.name}
                  {t.user.isMe ? <span className="ml-1.5 text-xs font-semibold text-muted">you</span> : null}
                </div>
                <div className="text-xs text-muted">{sub(t)}</div>
              </div>
              <div className={`font-display text-[26px] font-bold leading-none ${c.text}`}>{value(t)}</div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

type Metric = {
  key: string;
  label: string;
  note: string;
  get: (t: UserTally) => number | null;
  fmt: (v: number | null) => string;
  higherIsBetter: boolean;
  max: (a: number | null, b: number | null) => number;
};

const count = (v: number | null) => (v === null ? "–" : String(v));
const maxOf = (a: number | null, b: number | null) => Math.max(a ?? 0, b ?? 0, 1);

function Compare({ data, meName, otherName }: { data: CompareData | null; meName: string; otherName: string | null }) {
  if (!data) {
    return (
      <div className="rounded-xl border border-line bg-surface p-8 text-base text-muted">
        {otherName ? `${otherName} has not signed in yet. The comparison appears once you both have.` : "Only one person is on the allow-list, so there is nobody to compare with."}
      </div>
    );
  }
  const [me, other] = data.users;
  const [tMe, tOther] = data.tallies;
  const overall = data.byAverage;
  const overallTie = overall[0].averagePct === overall[1].averagePct;
  const rankOf = (id: string) => (overallTie ? NEUTRAL : (RANK[overall.findIndex((t) => t.user.id === id)] ?? NEUTRAL));

  const metrics: Metric[] = [
    { key: "avg", label: "Average score", note: "of the maximum, latest attempt per paper", get: (t) => t.averagePct, fmt: fmtPct, higherIsBetter: true, max: () => 100 },
    { key: "acc", label: "Accuracy", note: "right answers among those attempted", get: (t) => (t.accuracy === null ? null : t.accuracy * 100), fmt: fmtPct, higherIsBetter: true, max: () => 100 },
    { key: "rate", label: "Questions attempted", note: "share of questions answered", get: (t) => (t.attemptRate === null ? null : t.attemptRate * 100), fmt: fmtPct, higherIsBetter: true, max: () => 100 },
    { key: "correct", label: "Correct answers", note: "total across papers", get: (t) => t.totals.correct, fmt: count, higherIsBetter: true, max: maxOf },
    { key: "wrong", label: "Wrong answers", note: "total across papers, fewer is better", get: (t) => t.totals.wrong, fmt: count, higherIsBetter: false, max: maxOf },
    { key: "skipped", label: "Skipped", note: "total across papers, fewer is better", get: (t) => t.totals.skipped, fmt: count, higherIsBetter: false, max: maxOf },
    { key: "time", label: "Time per paper", note: "average time used, less is faster", get: (t) => t.avgTimeSeconds, fmt: fmtMin, higherIsBetter: false, max: maxOf },
    { key: "felt", label: "Felt difficulty", note: "average rating given, 1 to 10", get: (t) => t.avgDifficulty, fmt: (v) => (v === null ? "–" : `${v.toFixed(1)}/10`), higherIsBetter: false, max: () => 10 },
  ];
  const better = (m: Metric): boolean | null => {
    const a = m.get(tMe);
    const b = m.get(tOther);
    if (a === null || b === null || a === b) return null;
    return m.higherIsBetter ? a > b : a < b;
  };

  const chartRows = data.rows.slice().reverse();
  const scoreCell = (row: CompareData["rows"][number], userId: string) => {
    const s = row.scores[userId];
    if (!s) return <span className="text-muted">not attempted</span>;
    const c = row.leader === null ? NEUTRAL : row.leader === userId ? RANK[0] : RANK[1];
    return (
      <div className="flex flex-col gap-0.5">
        <div>
          <span className={`font-display text-[20px] font-bold ${c.text}`}>{fmtMarks(s.score)}</span>
          <span className="ml-1 text-xs text-muted">
            / {fmtMarks(s.max)} · {Math.round(s.pct)}%
          </span>
        </div>
        <div className="text-xs text-muted">
          <span className="text-correct">{s.correct} right</span> · <span className="text-wrong">{s.wrong} wrong</span> · {s.skipped} skipped · {fmtMin(s.timeUsedSeconds)}
          {s.difficulty !== null ? ` · felt ${s.difficulty}/10` : ""}
          {s.attempts > 1 ? ` · ${s.attempts} attempts` : ""}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-8">
      <p className="text-base text-muted">
        {meName} and {other.name}, paper by paper, from each person&apos;s latest full attempt. <span className="font-semibold text-rank1">Red</span> leads,{" "}
        <span className="font-semibold text-rank2">orange</span> follows. Answers, notes and question-level results stay private.
      </p>

      <section aria-label="Overall standing" className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        {data.tallies.map((t) => {
          const c = rankOf(t.user.id);
          const pos = overall.findIndex((x) => x.user.id === t.user.id);
          return (
            <div key={t.user.id} className={`flex flex-col gap-4 rounded-2xl border-2 p-6 ${c.soft} ${c.border}`}>
              <div className="flex items-center gap-3">
                <span className={`flex h-12 w-12 items-center justify-center rounded-full font-display text-xl font-bold ${c.badge}`}>{t.user.name.charAt(0).toUpperCase()}</span>
                <div className="min-w-0">
                  <div className="font-display text-[22px] font-bold leading-tight">
                    {t.user.name}
                    {t.user.isMe ? <span className="ml-2 text-sm font-semibold text-muted">you</span> : null}
                  </div>
                  <div className={`text-sm font-semibold ${c.text}`}>{overallTie ? "Level on average score" : pos === 0 ? "Ahead on average score" : "Behind on average score"}</div>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <div className="text-xs font-semibold text-muted">Average</div>
                  <div className={`font-display text-[32px] font-bold leading-none ${c.text}`}>{fmtPct(t.averagePct)}</div>
                </div>
                <div>
                  <div className="text-xs font-semibold text-muted">Papers</div>
                  <div className="font-display text-[32px] font-bold leading-none">{t.testsAttempted}</div>
                </div>
                <div>
                  <div className="text-xs font-semibold text-muted">Wins</div>
                  <div className="font-display text-[32px] font-bold leading-none">{t.wins}</div>
                </div>
              </div>
              <div className="text-sm text-muted">
                Accuracy {fmtPct(t.accuracy === null ? null : t.accuracy * 100)} · best {t.best ? `${t.best.code} at ${Math.round(t.best.pct)}%` : "–"} · {t.attempts} attempt
                {t.attempts === 1 ? "" : "s"} in all
              </div>
            </div>
          );
        })}
      </section>

      <div className="flex flex-wrap gap-4">
        <Ranking
          title="Tests attempted"
          note="Papers with at least one finished full attempt."
          rows={data.byTests}
          value={(t) => String(t.testsAttempted)}
          sub={(t) => `${t.attempts} full attempt${t.attempts === 1 ? "" : "s"} in total`}
          tie={data.byTests[0].testsAttempted === data.byTests[1].testsAttempted}
        />
        <Ranking
          title="Head to head"
          note={`Papers won, over the ${data.bothAttempted} paper${data.bothAttempted === 1 ? "" : "s"} you both attempted.`}
          rows={data.byWins}
          value={(t) => String(t.wins)}
          sub={(t) => `${t.losses} lost${t.ties ? ` · ${t.ties} tied` : ""}`}
          tie={data.byWins[0].wins === data.byWins[1].wins}
        />
        <Ranking
          title="Average score"
          note="Mean of score over maximum, latest attempt per paper."
          rows={data.byAverage}
          value={(t) => fmtPct(t.averagePct)}
          sub={(t) => `accuracy ${fmtPct(t.accuracy === null ? null : t.accuracy * 100)}`}
          tie={overallTie}
        />
      </div>

      <section className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h3 className="font-display text-[18px] font-bold">Score per paper</h3>
          <span className="text-sm text-muted">
            Left bar {me.name}, right bar {other.name}; a flat mark means not attempted.
          </span>
        </div>
        {chartRows.length ? (
          <PairedBars
            names={[me.name, other.name]}
            points={chartRows.map((r) => {
              const a = r.scores[me.id];
              const b = r.scores[other.id];
              const part = (name: string, s: typeof a) => (s ? `${name} ${fmtMarks(s.score)} of ${fmtMarks(s.max)}` : `${name} not attempted`);
              return {
                label: r.code,
                title: `${r.code}: ${part(me.name, a)} · ${part(other.name, b)}`,
                a: a ? a.pct : null,
                b: b ? b.pct : null,
                aLeads: r.leader === null ? null : r.leader === me.id,
              };
            })}
          />
        ) : (
          <p className="text-sm text-muted">Neither of you has finished a paper yet.</p>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h3 className="font-display text-[18px] font-bold">Metric by metric</h3>
          <span className="text-sm text-muted">
            Top bar {me.name}, bottom bar {other.name}. Red marks the better side of each metric.
          </span>
        </div>
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {metrics.map((m) => {
            const a = m.get(tMe);
            const b = m.get(tOther);
            const aBetter = better(m);
            const ca = aBetter === null ? NEUTRAL : aBetter ? RANK[0] : RANK[1];
            const cb = aBetter === null ? NEUTRAL : aBetter ? RANK[1] : RANK[0];
            return (
              <div key={m.key} className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
                <div>
                  <div className="font-semibold">{m.label}</div>
                  <div className="text-xs text-muted">{m.note}</div>
                </div>
                <div className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-sm">
                  <span className="font-semibold">{me.name}</span>
                  <span className={`font-display text-[18px] font-bold ${ca.text}`}>{m.fmt(a)}</span>
                  <span className="col-span-2">
                    <DuelBar a={a} b={b} max={m.max(a, b)} aBetter={aBetter} label={`${m.label}: ${me.name} ${m.fmt(a)}, ${other.name} ${m.fmt(b)}`} />
                  </span>
                  <span className="font-semibold">{other.name}</span>
                  <span className={`font-display text-[18px] font-bold ${cb.text}`}>{m.fmt(b)}</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="font-display text-[18px] font-bold">Paper by paper</h3>
        {data.rows.length === 0 ? (
          <div className="rounded-xl border border-line bg-surface p-6 text-sm text-muted">Neither of you has finished a paper yet.</div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-line bg-surface">
            <table className="w-full min-w-[720px] border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th scope="col" className={th}>Paper</th>
                  <th scope="col" className={th}>{me.name} (you)</th>
                  <th scope="col" className={th}>{other.name}</th>
                  <th scope="col" className={th}>Verdict</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => {
                  const leaderName = r.leader ? data.users.find((u) => u.id === r.leader)?.name : null;
                  return (
                    <tr key={r.testId}>
                      <td className={`${td} align-top`}>
                        <Link href={`/tests/${r.testId}/attempts`} className="font-display text-base font-bold">
                          {r.code}
                        </Link>
                        {r.title ? <div className="text-xs text-muted">{r.title}</div> : null}
                        <div className="text-xs text-muted">{r.totalQuestions} questions</div>
                      </td>
                      <td className={`${td} align-top`}>{scoreCell(r, me.id)}</td>
                      <td className={`${td} align-top`}>{scoreCell(r, other.id)}</td>
                      <td className={`${td} align-top`}>
                        {leaderName ? (
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-rank1-soft px-2 py-1 text-xs font-bold text-rank1">
                            {leaderName} by {fmtMarks(r.margin ?? 0)}
                          </span>
                        ) : r.scores[me.id] && r.scores[other.id] ? (
                          <span className="rounded-md bg-field px-2 py-1 text-xs font-semibold text-muted">Tied</span>
                        ) : (
                          <span className="rounded-md bg-field px-2 py-1 text-xs font-semibold text-muted">Only one attempted</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
