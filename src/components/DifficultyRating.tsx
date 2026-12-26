"use client";

import { useState, useTransition } from "react";
import { rateTest } from "@/app/(app)/attempts/[id]/result/actions";

type Props = { testId: string; initial: number | null };

const SCALE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

// "How difficult did this paper feel?" on a 1–10 scale, saved as soon as a number is picked.
export function DifficultyRating({ testId, initial }: Props) {
  const [value, setValue] = useState<number | null>(initial);
  const [status, setStatus] = useState<"idle" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function pick(n: number) {
    setValue(n);
    setStatus("idle");
    startTransition(async () => {
      const res = await rateTest(testId, n);
      if (res.ok) setStatus("saved");
      else {
        setStatus("error");
        setError(res.error);
      }
    });
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="font-display text-[20px] font-bold">How difficult did this paper feel?</h2>
        <span className="text-sm text-muted">1 is easy, 10 is the hardest. You can change it later.</span>
      </div>
      <div role="radiogroup" aria-label="Difficulty from 1 to 10" className="flex flex-wrap gap-2">
        {SCALE.map((n) => {
          const sel = value === n;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={sel}
              onClick={() => pick(n)}
              className={`flex h-11 w-11 items-center justify-center rounded-lg border-2 font-display text-base font-bold ${
                sel ? "border-primary bg-primary text-white" : "border-line bg-surface text-ink hover:border-muted-2"
              }`}
            >
              {n}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-2">
        <span>Easy</span>
        <span>Hardest</span>
      </div>
      <div className="text-sm" aria-live="polite">
        {pending ? <span className="text-muted">Saving…</span> : null}
        {!pending && status === "saved" ? <span className="font-semibold text-correct">Saved: {value}/10</span> : null}
        {!pending && status === "error" ? <span className="font-semibold text-wrong">Not saved: {error}</span> : null}
        {!pending && status === "idle" && value !== null ? <span className="text-muted">Your rating: {value}/10</span> : null}
      </div>
    </section>
  );
}
