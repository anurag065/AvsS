"use client";

import { useState } from "react";
import { startPractice } from "@/app/(app)/review/actions";

type Props = {
  pool: number; // mistakes matching the page's current filters
  paper: string | null;
  topic: string | null;
  includeRevised: boolean;
};

const QUICK = [10, 20, 30, 50];
const MIN_PER_QUESTION = 1.2;

// Starts a practice attempt from the mistakes on screen: pick how many, they come shuffled.
export function PracticePanel({ pool, paper, topic, includeRevised }: Props) {
  const [count, setCount] = useState(String(Math.min(20, pool)));
  const [timed, setTimed] = useState(true);
  const [minutes, setMinutes] = useState(String(Math.ceil(Math.min(20, pool) * MIN_PER_QUESTION)));
  const [correct, setCorrect] = useState("2");
  const [wrong, setWrong] = useState("0.66");
  const [confidence, setConfidence] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const n = Math.min(pool, Math.max(1, Math.round(Number(count)) || 0));
  const c = Number(correct);
  const w = Math.abs(Number(wrong));
  const m = Math.round(Number(minutes));
  const valid = n >= 1 && Number.isFinite(c) && c > 0 && Number.isFinite(w) && (!timed || m >= 1);

  function pick(k: number) {
    const v = Math.min(k, pool);
    setCount(String(v));
    setMinutes(String(Math.ceil(v * MIN_PER_QUESTION)));
  }

  async function start() {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      await startPractice({ count: n, timerMinutes: timed ? m : null, marksCorrect: c, marksWrong: w, askConfidence: confidence, paper, topic, includeRevised });
    } catch (err) {
      // A Next.js redirect is thrown as an error and must propagate.
      if (err && typeof err === "object" && "digest" in err && String((err as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw err;
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  const field = "min-h-10 rounded-lg border border-muted-2 bg-surface px-3 text-base font-semibold text-ink outline-none focus:border-primary focus:ring-2 focus:ring-primary-soft";
  const chip = (sel: boolean) =>
    `min-h-10 rounded-lg border-2 px-3.5 text-sm font-semibold ${sel ? "border-primary bg-primary-soft text-primary" : "border-line bg-surface text-ink hover:border-muted-2"}`;

  return (
    <section id="practice" className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="font-display text-[20px] font-bold">Practice these mistakes</h2>
        <span className="text-sm text-muted">
          A short test built from the {pool} mistake{pool === 1 ? "" : "s"} shown, in a shuffled order. It does not change your paper scores.
        </span>
      </div>

      <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
        <div className="flex flex-col gap-2">
          <label htmlFor="practice-count" className="text-sm font-semibold">
            Questions
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="practice-count"
              type="number"
              min={1}
              max={pool}
              value={count}
              onChange={(e) => setCount(e.target.value)}
              className={`${field} w-20`}
            />
            <span className="text-sm text-muted">of {pool}</span>
            {QUICK.filter((k) => k < pool).map((k) => (
              <button key={k} type="button" onClick={() => pick(k)} className={chip(n === k)}>
                {k}
              </button>
            ))}
            <button type="button" onClick={() => pick(pool)} className={chip(n === pool)}>
              All
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold">Timer</span>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" aria-pressed={timed} onClick={() => setTimed(true)} className={chip(timed)}>
              Timed
            </button>
            <button type="button" aria-pressed={!timed} onClick={() => setTimed(false)} className={chip(!timed)}>
              No timer
            </button>
            {timed ? (
              <label className="flex items-center gap-2 text-sm text-muted">
                <input type="number" min={1} value={minutes} onChange={(e) => setMinutes(e.target.value)} aria-label="Minutes" className={`${field} w-20`} />
                min
              </label>
            ) : null}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold">Marking</span>
          <div className="flex items-center gap-2 text-sm text-muted">
            <input value={correct} onChange={(e) => setCorrect(e.target.value)} inputMode="decimal" aria-label="Marks for a correct answer" className={`${field} w-16 text-correct`} />
            correct
            <input value={wrong} onChange={(e) => setWrong(e.target.value)} inputMode="decimal" aria-label="Marks taken for a wrong answer" className={`${field} w-16 text-wrong`} />
            wrong
          </div>
        </div>

        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" checked={confidence} onChange={(e) => setConfidence(e.target.checked)} className="h-4 w-4" />
          Ask my confidence
        </label>

        <button
          type="button"
          onClick={start}
          disabled={!valid || busy}
          className="flex min-h-11 items-center justify-center rounded-lg bg-primary px-5 text-[15px] font-bold text-white hover:bg-primary-deep disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? "Starting…" : `Start practice · ${n} question${n === 1 ? "" : "s"}`}
        </button>
      </div>
      {error ? <div className="text-sm font-semibold text-wrong">{error}</div> : null}
    </section>
  );
}
