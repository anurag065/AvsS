"use client";

import { useEffect, useRef, useState } from "react";
import { saveNote } from "@/lib/notes/actions";

type Props = { questionId: string; initialNote: string | null; initialRevisedAt: string | null };

// A private note and a "revised" toggle for one question. The note autosaves; both are the
// signed-in user's own and never shown to anyone else.
export function QuestionNote({ questionId, initialNote, initialRevisedAt }: Props) {
  const [note, setNote] = useState(initialNote ?? "");
  const [revisedAt, setRevisedAt] = useState<string | null>(initialRevisedAt);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);

  useEffect(() => {
    if (!dirty.current) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setState("saving");
      const r = await saveNote({ questionId, note });
      setState(r.ok ? "saved" : "error");
    }, 600);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [note, questionId]);

  async function toggleRevised() {
    const next = !revisedAt;
    setState("saving");
    const r = await saveNote({ questionId, revised: next });
    if (r.ok) {
      setRevisedAt(r.revisedAt);
      setState("saved");
    } else setState("error");
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg bg-ground p-3.5">
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={`note-${questionId}`} className="text-sm font-semibold">
          My note
        </label>
        <span className="text-xs text-muted" aria-live="polite">
          {state === "saving" ? "Saving…" : state === "saved" ? "Saved" : state === "error" ? "Not saved" : "Private to you"}
        </span>
        <span className="flex-grow" />
        <button
          type="button"
          aria-pressed={Boolean(revisedAt)}
          onClick={toggleRevised}
          className={`flex min-h-9 items-center rounded-lg border px-3 text-sm font-semibold ${
            revisedAt ? "border-correct bg-correct-soft text-correct" : "border-muted-2 bg-surface text-ink hover:border-ink"
          }`}
        >
          {revisedAt ? "Revised ✓" : "Mark as revised"}
        </button>
      </div>
      <textarea
        id={`note-${questionId}`}
        value={note}
        onChange={(e) => {
          dirty.current = true;
          setNote(e.target.value);
        }}
        rows={2}
        placeholder="Why I got it wrong, what to remember…"
        className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-[15px] leading-relaxed outline-none focus:border-primary focus:ring-2 focus:ring-primary-soft"
      />
    </div>
  );
}
