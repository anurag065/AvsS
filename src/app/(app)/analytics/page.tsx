import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { OutcomeBar, PercentBar, ScoreLine } from "@/components/charts";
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

function Ranking({ title, note, rows, value, sub }: { title: string; note: string; rows: UserTally[]; value: (t: UserTally) => string; sub: (t: UserTally) => string }) {
  return (
    <section className="flex min-w-0 flex-[1_1_320px] flex-col gap-3 rounded-xl border border-line bg-surface p-5">
      <div>
        <h2 className="font-display text-[20px] font-bold">{title}</h2>
        <p className="mt-1 text-sm text-muted">{note}</p>
      </div>
      <ol className="flex flex-col divide-y divide-line-soft">
        {rows.map((t, i) => (
          <li key={t.user.id} className="flex items-center gap-4 py-3">
            <span
              className={`flex h-9 w-9 flex-none items-center justify-center rounded-full font-display text-base font-bold ${
                i === 0 ? "bg-ink text-ground" : "bg-field text-muted"
              }`}
            >
              {i + 1}
            </span>
            <div className="min-w-0 flex-grow">
              <div className="font-semibold">
                {t.user.name}
                {t.user.isMe ? <span className="ml-1.5 text-xs font-semibold text-muted">you</span> : null}
              </div>
              <div className="text-sm text-muted">{sub(t)}</div>
            </div>
            <div className="font-display text-[26px] font-bold leading-none">{value(t)}</div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Compare({ data, meName, otherName }: { data: CompareData | null; meName: string; otherName: string | null }) {
  if (!data) {
    return (
      <div className="rounded-xl border border-line bg-surface p-8 text-base text-muted">
        {otherName ? `${otherName} has not signed in yet. The comparison appears once you both have.` : "Only one person is on the allow-list, so there is nobody to compare with."}
      </div>
    );
  }
  const [me, other] = data.users;
  const scoreCell = (row: CompareData["rows"][number], userId: string) => {
    const s = row.scores[userId];
    if (!s) return <span className="text-muted">–</span>;
    const lead = row.leader === userId;
    return (
      <span className={lead ? "font-bold text-primary" : "font-semibold"}>
        {fmtMarks(s.score)} <span className="font-normal text-muted">/ {fmtMarks(s.max)}</span>
        <span className="ml-2 text-muted">{Math.round(s.pct)}%</span>
        {s.attempts > 1 ? <span className="ml-2 text-xs font-normal text-muted-2">{s.attempts} attempts</span> : null}
      </span>
    );
  };

  return (
    <div className="flex flex-col gap-8">
      <p className="text-base text-muted">
        {meName} and {other.name}, paper by paper. Scores are each person&apos;s latest full attempt. Answers, notes and question-level results stay
        private.
      </p>

      <div className="flex flex-wrap gap-6">
        <Ranking
          title="Tests attempted"
          note="Papers with at least one finished full attempt."
          rows={data.byTests}
          value={(t) => String(t.testsAttempted)}
          sub={(t) => `${t.attempts} full attempt${t.attempts === 1 ? "" : "s"} in total`}
        />
        <Ranking
          title="Head to head"
          note={`Papers won, over the ${data.bothAttempted} paper${data.bothAttempted === 1 ? "" : "s"} you both attempted.`}
          rows={data.byWins}
          value={(t) => String(t.wins)}
          sub={(t) => `${t.ties ? `${t.ties} tied · ` : ""}average ${t.averagePct === null ? "–" : `${Math.round(t.averagePct)}%`}`}
        />
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-[20px] font-bold">Per test</h2>
        {data.rows.length === 0 ? (
          <div className="rounded-xl border border-line bg-surface p-6 text-sm text-muted">Neither of you has finished a paper yet.</div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-line bg-surface">
            <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th scope="col" className={th}>Paper</th>
                  <th scope="col" className={th}>{me.name} (you)</th>
                  <th scope="col" className={th}>{other.name}</th>
                  <th scope="col" className={th}>Ahead</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.testId}>
                    <td className={td}>
                      <Link href={`/tests/${r.testId}/attempts`} className="font-semibold">
                        {r.code}
                      </Link>
                      {r.title ? <span className="ml-2 text-muted">{r.title}</span> : null}
                    </td>
                    <td className={td}>{scoreCell(r, me.id)}</td>
                    <td className={td}>{scoreCell(r, other.id)}</td>
                    <td className={`${td} font-semibold`}>
                      {r.leader ? (
                        data.users.find((u) => u.id === r.leader)?.name
                      ) : r.scores[me.id] && r.scores[other.id] ? (
                        <span className="text-muted">Tied</span>
                      ) : (
                        <span className="text-muted">Only one attempted</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
