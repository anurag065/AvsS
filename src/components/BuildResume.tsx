"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Props = { testId: string; done: number; total: number; error?: string | null; className?: string };

type RunResponse = { complete?: boolean; done?: number; total?: number; error?: string };

// Finishes building a paper whose earlier run stopped: keeps asking the server until every batch
// is done and the checks have run, then reloads the page so the paper appears as ready.
export function BuildResume({ testId, done, total, error, className = "" }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done, total });
  const [failure, setFailure] = useState<string | null>(error ?? null);

  async function finish() {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      for (let guard = 0; guard < 20; guard++) {
        const res = await fetch(`/api/tests/${testId}/parse`, { method: "POST" });
        const json = (await res.json().catch(() => ({}))) as RunResponse;
        if (!res.ok || json.error) throw new Error(json.error ?? `Request failed (${res.status})`);
        setProgress({ done: json.done ?? progress.done, total: json.total ?? progress.total });
        if (json.complete) {
          router.refresh();
          return;
        }
      }
      throw new Error("The build is taking longer than expected. Try again.");
    } catch (err) {
      setFailure(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`flex flex-wrap items-center gap-3 ${className}`}>
      <button
        type="button"
        onClick={finish}
        disabled={busy}
        className="flex min-h-11 items-center justify-center rounded-lg bg-primary px-5 text-[15px] font-bold text-white hover:bg-primary-deep disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? `Building… ${progress.done} of ${progress.total} parts` : progress.done ? "Finish building" : "Build now"}
      </button>
      {failure ? <span className="text-sm font-semibold text-wrong">{failure}</span> : null}
    </div>
  );
}
