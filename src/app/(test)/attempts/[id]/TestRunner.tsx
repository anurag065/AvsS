"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Wordmark } from "@/components/AppHeader";
import { ThemeToggle } from "@/components/ThemeToggle";
import { QuestionText } from "@/components/QuestionText";
import type { AttemptQuestion, AttemptResponse, AttemptTest } from "@/lib/db/attempt";
import type { Confidence, OptionKey } from "@/lib/db/types";
import { saveResponse, submit } from "./actions";

type Props = {
  attemptId: string;
  test: AttemptTest;
  askConfidence: boolean;
  remainingSeconds: number | null; // null = no timer
  questions: AttemptQuestion[];
  initialResponses: AttemptResponse[];
};

type Local = { selected: OptionKey | null; confidence: Confidence | null; marked: boolean };

const LETTERS: OptionKey[] = ["a", "b", "c", "d"];
const CONFIDENCES: Confidence[] = [100, 75, 50, 0];
const SAVE_DELAY_MS = 400;

function clock(total: number) {
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function TestRunner({ attemptId, test, askConfidence, remainingSeconds, questions, initialResponses }: Props) {
  const [responses, setResponses] = useState<Record<string, Local>>(() => {
    const map: Record<string, Local> = {};
    for (const r of initialResponses) map[r.questionId] = { selected: r.selected, confidence: r.confidence, marked: r.marked };
    return map;
  });
  const [index, setIndex] = useState(0);
  const [visited, setVisited] = useState<Set<string>>(() => new Set(questions[0] ? [questions[0].id] : []));
  const [secondsLeft, setSecondsLeft] = useState<number | null>(remainingSeconds);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Mirrors of state for use inside timers and event handlers.
  const responsesRef = useRef(responses);
  const indexRef = useRef(index);
  useEffect(() => {
    responsesRef.current = responses;
  }, [responses]);
  useEffect(() => {
    indexRef.current = index;
  }, [index]);

  // Wall-clock anchors, set once on mount (not during render).
  const endAtRef = useRef<number | null>(null);
  const enteredAtRef = useRef<number>(0);
  useEffect(() => {
    const now = Date.now();
    if (endAtRef.current === null && remainingSeconds !== null) endAtRef.current = now + remainingSeconds * 1000;
    if (enteredAtRef.current === 0) enteredAtRef.current = now;
  }, [remainingSeconds]);
  const saveTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const pendingDelta = useRef<Map<string, number>>(new Map());
  const submittedRef = useRef(false);

  const total = questions.length;
  const current = questions[index];
  const local = (current && responses[current.id]) || { selected: null, confidence: null, marked: false };

  // ---- persistence -------------------------------------------------------------------------

  const flushOne = useCallback(
    async (questionId: string) => {
      const t = saveTimers.current.get(questionId);
      if (t) clearTimeout(t);
      saveTimers.current.delete(questionId);
      const delta = pendingDelta.current.get(questionId) ?? 0;
      pendingDelta.current.delete(questionId);
      const r = responsesRef.current[questionId] ?? { selected: null, confidence: null, marked: false };
      const res = await saveResponse({
        attemptId,
        questionId,
        selected: r.selected,
        confidence: r.confidence,
        marked: r.marked,
        timeSpentDelta: delta,
      });
      if (!res.ok) {
        pendingDelta.current.set(questionId, (pendingDelta.current.get(questionId) ?? 0) + delta);
        setSaveError(res.error);
      } else {
        setSaveError(null);
      }
    },
    [attemptId],
  );

  const queueSave = useCallback(
    (questionId: string, delta = 0) => {
      if (delta > 0) pendingDelta.current.set(questionId, (pendingDelta.current.get(questionId) ?? 0) + delta);
      const t = saveTimers.current.get(questionId);
      if (t) clearTimeout(t);
      saveTimers.current.set(
        questionId,
        setTimeout(() => void flushOne(questionId), SAVE_DELAY_MS),
      );
    },
    [flushOne],
  );

  const flushAll = useCallback(async () => {
    const ids = new Set<string>([...saveTimers.current.keys(), ...pendingDelta.current.keys()]);
    await Promise.all([...ids].map((id) => flushOne(id)));
  }, [flushOne]);

  // Seconds spent on the question on screen since it was opened; resets the clock.
  const takeTimeOnCurrent = useCallback(() => {
    const now = Date.now();
    const delta = enteredAtRef.current === 0 ? 0 : Math.floor((now - enteredAtRef.current) / 1000);
    enteredAtRef.current = now;
    return delta;
  }, []);

  const update = useCallback(
    (questionId: string, patch: Partial<Local>) => {
      setResponses((prev) => {
        const before = prev[questionId] ?? { selected: null, confidence: null, marked: false };
        const next = { ...before, ...patch };
        if (next.selected === null) next.confidence = null;
        const map = { ...prev, [questionId]: next };
        responsesRef.current = map; // so a save that fires before the next render sees the new value
        return map;
      });
      queueSave(questionId);
    },
    [queueSave],
  );

  const goTo = useCallback(
    (nextIndex: number) => {
      if (nextIndex < 0 || nextIndex >= total || nextIndex === indexRef.current) return;
      const leaving = questions[indexRef.current];
      if (leaving) queueSave(leaving.id, takeTimeOnCurrent());
      else enteredAtRef.current = Date.now();
      setIndex(nextIndex);
      setVisited((v) => {
        const n = new Set(v);
        n.add(questions[nextIndex].id);
        return n;
      });
    },
    [questions, total, queueSave, takeTimeOnCurrent],
  );

  const doSubmit = useCallback(async () => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);
    try {
      const q = questions[indexRef.current];
      if (q) pendingDelta.current.set(q.id, (pendingDelta.current.get(q.id) ?? 0) + takeTimeOnCurrent());
      await flushAll();
      await submit(attemptId); // redirects to the result
    } catch (err) {
      // A Next.js redirect is thrown as an error and must propagate.
      if (err && typeof err === "object" && "digest" in err && String((err as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw err;
      submittedRef.current = false;
      setSubmitting(false);
      setSaveError(err instanceof Error ? err.message : String(err));
    }
  }, [attemptId, flushAll, questions, takeTimeOnCurrent]);

  // ---- timer ---------------------------------------------------------------------------------

  useEffect(() => {
    if (remainingSeconds === null) return;
    const tick = () => {
      if (endAtRef.current === null) return;
      const left = Math.max(0, Math.ceil((endAtRef.current - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left === 0) void doSubmit();
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [doSubmit, remainingSeconds]);

  // Save the time spent so far when the tab goes to the background.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState !== "hidden") return;
      const q = questions[indexRef.current];
      if (!q) return;
      pendingDelta.current.set(q.id, (pendingDelta.current.get(q.id) ?? 0) + takeTimeOnCurrent());
      void flushOne(q.id).catch(() => undefined);
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [questions, flushOne, takeTimeOnCurrent]);

  // ---- keyboard ------------------------------------------------------------------------------

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (confirming || submitting) return;
      const target = e.target as HTMLElement | null;
      if (target && /^(input|textarea|select)$/i.test(target.tagName)) return;
      const q = questions[indexRef.current];
      if (!q) return;
      const k = e.key.toLowerCase();
      if (k === "arrowright" || k === "n") goTo(indexRef.current + 1);
      else if (k === "arrowleft" || k === "p") goTo(indexRef.current - 1);
      else if (k === "m") update(q.id, { marked: !(responsesRef.current[q.id]?.marked ?? false) });
      else if (LETTERS.includes(k as OptionKey) && q.options[k as OptionKey]) update(q.id, { selected: k as OptionKey });
      else if (/^[1-4]$/.test(k)) {
        const letter = LETTERS[Number(k) - 1];
        if (q.options[letter]) update(q.id, { selected: letter });
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirming, submitting, questions, goTo, update]);

  // ---- derived -------------------------------------------------------------------------------

  const counts = useMemo(() => {
    let answered = 0;
    let marked = 0;
    for (const q of questions) {
      const r = responses[q.id];
      if (r?.selected) answered++;
      if (r?.marked) marked++;
    }
    return { answered, marked, unanswered: total - answered };
  }, [questions, responses, total]);

  const lowTime = secondsLeft !== null && secondsLeft <= 5 * 60;

  if (!current) {
    return (
      <main className="mx-auto max-w-[720px] px-6 py-16 text-center text-muted">This paper has no questions yet.</main>
    );
  }

  const optionButton = (k: OptionKey) => {
    const text = current.options[k];
    if (!text) return null;
    const sel = local.selected === k;
    return (
      <button
        key={k}
        type="button"
        role="radio"
        aria-checked={sel}
        onClick={() => update(current.id, { selected: sel ? null : k })}
        className={`flex min-h-12 w-full items-start gap-3 rounded-lg border-2 px-4 py-3 text-left text-[16px] leading-relaxed ${
          sel ? "border-primary bg-primary-soft" : "border-line bg-surface hover:border-muted-2"
        }`}
      >
        <span
          className={`mt-0.5 flex h-7 w-7 flex-none items-center justify-center rounded-full font-display text-sm font-bold ${
            sel ? "bg-primary text-white" : "bg-field text-muted"
          }`}
        >
          {k}
        </span>
        <span className="whitespace-pre-line">{text}</span>
      </button>
    );
  };

  const paletteClass = (q: AttemptQuestion, i: number) => {
    const r = responses[q.id];
    const isCurrent = i === index;
    let cls = "min-h-10 rounded-lg border-2 font-display text-sm font-bold ";
    if (r?.selected && r?.marked) cls += "border-review bg-primary text-white";
    else if (r?.selected) cls += "border-primary bg-primary text-white";
    else if (r?.marked) cls += "border-review bg-surface text-review";
    else if (visited.has(q.id)) cls += "border-field bg-field text-ink";
    else cls += "border-line bg-surface text-muted";
    if (isCurrent) cls += " ring-2 ring-ink ring-offset-1";
    return cls;
  };

  const btn = "flex min-h-11 items-center justify-center rounded-lg border border-muted-2 bg-surface px-4 text-[15px] font-semibold text-ink hover:border-ink disabled:cursor-not-allowed disabled:opacity-40";
  const primaryBtn = "flex min-h-11 items-center justify-center rounded-lg bg-primary px-5 text-[15px] font-bold text-white hover:bg-primary-deep disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-10 border-b border-line bg-surface">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3">
          <Wordmark />
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="font-display text-lg font-bold">{test.code}</span>
            <span className="truncate text-sm text-muted">{test.title ?? ""}</span>
          </div>
          <span className="flex-grow" />
          <div className="text-sm font-semibold text-muted">
            Q {current.number} <span className="text-muted-2">/</span> {total}
          </div>
          {secondsLeft === null ? (
            <div className="text-sm font-semibold text-muted">No timer</div>
          ) : (
            <div
              aria-live="polite"
              aria-label="Time left"
              className={`rounded-lg px-3 py-1.5 font-display text-[22px] font-bold tabular-nums ${
                lowTime ? "bg-wrong-soft text-wrong" : "bg-ground text-ink"
              }`}
            >
              {clock(secondsLeft)}
            </div>
          )}
          <ThemeToggle />
          <button type="button" onClick={() => setConfirming(true)} disabled={submitting} className={primaryBtn}>
            Submit
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1280px] flex-wrap gap-6 px-6 pb-14 pt-6">
        <section className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
          <div className="rounded-xl border border-line bg-surface p-6">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <h1 className="font-display text-[22px] font-bold">Question {current.number}</h1>
              {current.origin ? (
                <span className="rounded-md bg-ground px-2 py-0.5 text-xs font-semibold text-muted">
                  {current.origin.code} · Q{current.origin.number}
                </span>
              ) : null}
              {local.marked ? (
                <span className="rounded-md border border-review px-2 py-0.5 text-xs font-semibold text-review">Marked for review</span>
              ) : null}
            </div>

            {current.body.trim() ? (
              <QuestionText text={current.body} className="mt-4 text-[17px]" />
            ) : current.questionImage?.length ? (
              <div className="mt-4 flex flex-col gap-2">
                {current.questionImage.map((img, k) => (
                  // eslint-disable-next-line @next/next/no-img-element -- served through a signed redirect
                  <img
                    key={k}
                    src={`/api/tests/${current.testId}/image?path=${encodeURIComponent(img.path)}`}
                    alt={`Question ${current.number} as printed`}
                    width={img.width}
                    height={img.height}
                    className="block h-auto w-full rounded-lg border border-line"
                  />
                ))}
              </div>
            ) : (
              <p className="mt-4 text-sm text-muted">Question text is not available for this paper.</p>
            )}

            <div role="radiogroup" aria-label="Options" className="mt-5 flex flex-col gap-2.5">
              {LETTERS.map(optionButton)}
            </div>

            {askConfidence && local.selected ? (
              <div className="mt-5 flex flex-col gap-2">
                <div className="text-sm font-semibold">How sure are you?</div>
                <div className="flex flex-wrap gap-2">
                  {CONFIDENCES.map((c) => {
                    const sel = local.confidence === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        aria-pressed={sel}
                        onClick={() => update(current.id, { confidence: sel ? null : c })}
                        className={`min-h-10 rounded-lg border-2 px-4 text-[15px] font-semibold ${
                          sel ? "border-ink bg-ink text-ground" : "border-line bg-surface text-ink"
                        }`}
                      >
                        {c}%
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="mt-6 flex flex-wrap gap-2.5">
              <button type="button" onClick={() => update(current.id, { selected: null })} disabled={!local.selected} className={btn}>
                Clear response
              </button>
              <button
                type="button"
                aria-pressed={local.marked}
                onClick={() => update(current.id, { marked: !local.marked })}
                className={`${btn} ${local.marked ? "border-review text-review" : ""}`}
              >
                {local.marked ? "Unmark review" : "Mark for review"}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button type="button" onClick={() => goTo(index - 1)} disabled={index === 0} className={btn}>
              ← Previous
            </button>
            <div className="text-sm text-muted" aria-live="polite">
              {saveError ? <span className="font-semibold text-wrong">Not saved: {saveError}</span> : "Answers save automatically"}
            </div>
            {index < total - 1 ? (
              <button type="button" onClick={() => goTo(index + 1)} className={btn}>
                Next →
              </button>
            ) : (
              <button type="button" onClick={() => setConfirming(true)} className={primaryBtn}>
                Review &amp; submit
              </button>
            )}
          </div>
          <div className="text-xs text-muted-2">Keys: a–d or 1–4 to answer, ← → to move, m to mark.</div>
        </section>

        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4 self-start rounded-xl border border-line bg-surface p-5 lg:sticky lg:top-[76px]">
          <h2 className="font-display text-lg font-bold">Questions</h2>
          <div className="grid grid-cols-5 gap-2 sm:grid-cols-8 lg:grid-cols-5">
            {questions.map((q, i) => (
              <button
                key={q.id}
                type="button"
                aria-current={i === index ? "true" : undefined}
                onClick={() => goTo(i)}
                className={paletteClass(q, i)}
              >
                {q.number}
              </button>
            ))}
          </div>
          <ul className="flex flex-col gap-1.5 text-sm">
            <li className="flex items-center gap-2">
              <span className="h-4 w-4 rounded border-2 border-primary bg-primary" /> Answered · {counts.answered}
            </li>
            <li className="flex items-center gap-2">
              <span className="h-4 w-4 rounded border-2 border-review bg-surface" /> Marked for review · {counts.marked}
            </li>
            <li className="flex items-center gap-2">
              <span className="h-4 w-4 rounded border-2 border-field bg-field" /> Not answered · {counts.unanswered}
            </li>
          </ul>
          <button type="button" onClick={() => setConfirming(true)} disabled={submitting} className={primaryBtn}>
            Submit test
          </button>
        </aside>
      </main>

      {confirming ? (
        <div role="dialog" aria-modal="true" aria-labelledby="submit-title" className="fixed inset-0 z-20 flex items-center justify-center bg-black/60 p-6">
          <div className="flex w-full max-w-[460px] flex-col gap-4 rounded-xl bg-surface p-6">
            <h2 id="submit-title" className="font-display text-[22px] font-bold">
              Submit the test?
            </h2>
            <p className="text-[15px] leading-relaxed text-muted">
              {counts.answered} answered · {counts.marked} marked for review · {counts.unanswered} not answered. Unanswered questions
              score 0. You cannot change answers after submitting.
            </p>
            <div className="flex flex-wrap justify-end gap-2.5">
              <button type="button" onClick={() => setConfirming(false)} disabled={submitting} className={btn}>
                Keep going
              </button>
              <button type="button" onClick={() => void doSubmit()} disabled={submitting} className={primaryBtn}>
                {submitting ? "Submitting…" : "Submit now"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
