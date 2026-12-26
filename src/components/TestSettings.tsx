"use client";

import { useState } from "react";

export type SettingsValue = {
  timerMinutes: number | null;
  marksCorrect: number;
  marksWrong: number;
  askConfidence: boolean;
  mode: "full" | "wrong_only";
};

type Props = {
  defaultMinutes: number | null;
  marksCorrect: number;
  marksWrong: number;
  totalQuestions: number | null;
  wrongOnly?: { count: number; attemptNo: number } | null; // offered when a finished attempt has wrong answers
  disabled?: boolean;
  submitLabel?: string;
  onStart: (value: SettingsValue) => void | Promise<void>;
};

const STANDARD = [30, 45, 60, 90];

export function TestSettings({ defaultMinutes, marksCorrect, marksWrong, totalQuestions, wrongOnly, disabled, submitLabel, onStart }: Props) {
  const [mode, setMode] = useState<"full" | "wrong_only">("full");
  const choices: (number | null)[] = [...STANDARD];
  if (defaultMinutes && !STANDARD.includes(defaultMinutes)) choices.push(defaultMinutes);
  choices.sort((a, b) => (a ?? 0) - (b ?? 0));
  choices.push(null);

  const [timer, setTimer] = useState<number | null>(defaultMinutes ?? 60);
  const [correct, setCorrect] = useState(String(marksCorrect));
  const [wrong, setWrong] = useState(String(marksWrong));
  const [confidence, setConfidence] = useState(true);
  const [busy, setBusy] = useState(false);

  const c = Number(correct);
  const w = Math.abs(Number(wrong));
  const valid = Number.isFinite(c) && Number.isFinite(w) && c > 0;
  const count = mode === "wrong_only" && wrongOnly ? wrongOnly.count : totalQuestions;
  const max = count ? count * c : null;

  async function start() {
    if (!valid || busy) return;
    setBusy(true);
    try {
      await onStart({ timerMinutes: timer, marksCorrect: c, marksWrong: w, askConfidence: confidence, mode });
    } finally {
      setBusy(false);
    }
  }

  const field =
    "min-h-11 w-full rounded-lg border border-muted-2 px-3 font-semibold text-base outline-none focus:border-primary focus:ring-2 focus:ring-primary-soft";

  return (
    <div className="flex flex-col gap-5.5">
      {wrongOnly && wrongOnly.count > 0 ? (
        <div className="flex flex-col gap-2.5">
          <div className="text-sm font-semibold">Questions</div>
          <div role="radiogroup" aria-label="Questions to attempt" className="flex flex-col gap-2">
            {(
              [
                { key: "full", label: `Full paper${totalQuestions ? ` · ${totalQuestions} questions` : ""}` },
                { key: "wrong_only", label: `Only the ${wrongOnly.count} I got wrong in attempt ${wrongOnly.attemptNo}` },
              ] as const
            ).map((o) => {
              const sel = mode === o.key;
              return (
                <button
                  key={o.key}
                  type="button"
                  role="radio"
                  aria-checked={sel}
                  onClick={() => setMode(o.key)}
                  className={`flex min-h-11 items-center rounded-lg border-2 px-4 text-left text-[15px] font-semibold ${
                    sel ? "border-primary bg-primary-soft" : "border-line bg-surface"
                  }`}
                >
                  {o.label}
                </button>
              );
            })}
          </div>
          {mode === "wrong_only" ? (
            <div className="text-[13px] text-muted">Scored on its own; it does not change your latest or best score for the paper.</div>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col gap-2.5">
        <div className="text-sm font-semibold">Timer</div>
        <div className="flex flex-wrap gap-2">
          {choices.map((m) => {
            const sel = timer === m;
            return (
              <button
                key={m ?? "none"}
                type="button"
                aria-pressed={sel}
                onClick={() => setTimer(m)}
                className={`min-h-11 rounded-lg border-2 px-4 text-[15px] font-semibold ${
                  sel ? "border-primary bg-primary-soft" : "border-line bg-surface"
                }`}
              >
                {m === null ? "No timer" : `${m} min`}
              </button>
            );
          })}
        </div>
        <div className="text-[13px] text-muted">
          {defaultMinutes
            ? `The paper says ${defaultMinutes} minutes${totalQuestions ? ` for ${totalQuestions} questions` : ""}.`
            : "The paper does not print a duration, so 60 minutes is preselected."}
        </div>
      </div>

      <div className="flex flex-col gap-2.5">
        <div className="text-sm font-semibold">Marking</div>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5 text-[13px] text-muted">
            Correct
            <input value={correct} onChange={(e) => setCorrect(e.target.value)} inputMode="decimal" className={`${field} text-correct`} />
          </label>
          <label className="flex flex-col gap-1.5 text-[13px] text-muted">
            Wrong
            <input value={wrong} onChange={(e) => setWrong(e.target.value)} inputMode="decimal" className={`${field} text-wrong`} />
          </label>
        </div>
        <div className="text-[13px] text-muted">
          Skipped questions score 0.{max !== null ? ` Maximum ${Number.isInteger(max) ? max : max.toFixed(2)}.` : ""}
        </div>
      </div>

      <label className="flex min-h-11 items-center gap-2.5 text-[15px]">
        <input type="checkbox" checked={confidence} onChange={(e) => setConfidence(e.target.checked)} className="h-5 w-5" />
        Ask my confidence on each answer
      </label>

      <button
        type="button"
        onClick={start}
        disabled={disabled || !valid || busy}
        className="flex min-h-13 items-center justify-center rounded-[10px] bg-primary text-[17px] font-bold text-white hover:bg-primary-deep disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? "Starting…" : (submitLabel ?? "Start test")}
      </button>
    </div>
  );
}
