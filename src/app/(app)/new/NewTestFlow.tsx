"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { TestSettings, type SettingsValue } from "@/components/TestSettings";
import type { PublicTest } from "@/app/api/tests/shared";
import { startAttempt } from "@/app/(app)/tests/[id]/start/actions";

type Stage = "pick" | "uploading" | "detecting" | "parsing" | "verifying" | "ready" | "error";

type Step = { label: string; state: "done" | "working" | "waiting" | "failed" };

type VerifySummary = {
  status: "ready" | "needs_check";
  total: number;
  verified: number;
  failed: { number: number; errors: string[] }[];
  numbering: string[];
  solutionImages: number;
  questionImages: number;
};

async function post<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
  return json;
}

export function NewTestFlow({ coaching }: { coaching: { name: string; slug: string } }) {
  const [stage, setStage] = useState<Stage>("pick");
  const [qpFile, setQpFile] = useState<File | null>(null);
  const [solFile, setSolFile] = useState<File | null>(null);
  const [test, setTest] = useState<PublicTest | null>(null);
  const [existing, setExisting] = useState(false);
  const [steps, setSteps] = useState<Step[]>([]);
  const [verify, setVerify] = useState<VerifySummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancelled = useRef(false);

  const busy = stage === "uploading" || stage === "detecting" || stage === "parsing" || stage === "verifying";

  function setStep(index: number, patch: Partial<Step>) {
    setSteps((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  }

  async function run() {
    if (!qpFile || !solFile) return;
    setError(null);
    cancelled.current = false;
    try {
      // 1. Upload both PDFs straight to the private bucket.
      setStage("uploading");
      const prep = await post<{ uploadId: string; qp: { path: string; token: string }; sol: { path: string; token: string } }>(
        "/api/papers/prepare",
        { coaching: coaching.slug },
      );
      const supabase = createClient();
      const up = async (slot: { path: string; token: string }, file: File) => {
        const { error: upErr } = await supabase.storage.from("papers").uploadToSignedUrl(slot.path, slot.token, file, {
          contentType: "application/pdf",
        });
        if (upErr) throw new Error(`Upload failed: ${upErr.message}`);
      };
      await Promise.all([up(prep.qp, qpFile), up(prep.sol, solFile)]);

      // 2. The server reads the code and checks the library by itself.
      setStage("detecting");
      const det = await post<{ existing: boolean; needsParsing: boolean; test: PublicTest }>("/api/papers/detect", {
        coaching: coaching.slug,
        qpPath: prep.qp.path,
        solPath: prep.sol.path,
      });
      setTest(det.test);
      setExisting(det.existing);
      if (!det.needsParsing) {
        setStage("ready");
        return;
      }

      // 3. Parse batch by batch, then verify.
      setStage("parsing");
      const total = det.test.batches.total;
      const initial: Step[] = [];
      for (let i = 0; i < total; i++) {
        const from = i * 10 + 1;
        const to = Math.min(det.test.totalQuestions ?? from + 9, from + 9);
        initial.push({ label: `Questions ${from}–${to}: text and options from the paper, answer and tags from the key, solution images`, state: "waiting" });
      }
      initial.push({ label: "Final check: numbering, 4 options and 1 answer each, a solution image for every question", state: "waiting" });
      setSteps(initial);

      let current = await post<PublicTest | null>(`/api/tests/${det.test.id}/status`).catch(() => null);
      let done = current?.batches.done ?? det.test.batches.done;
      for (let i = 0; i < done; i++) setStep(i, { state: "done" });

      // The server builds every remaining batch in one request and runs the checks after the last;
      // it only comes back early when its time budget runs out, in which case we ask again.
      let v: VerifySummary | null = null;
      while (done < total) {
        if (cancelled.current) return;
        for (let i = done; i < total; i++) setStep(i, { state: "working" });
        const r = await post<{ complete: boolean; batchIndex: number | null; done: number; error?: string; verify?: VerifySummary }>(
          `/api/tests/${det.test.id}/parse`,
        );
        for (let i = 0; i < r.done; i++) setStep(i, { state: "done" });
        for (let i = r.done; i < total; i++) setStep(i, { state: "waiting" });
        if (r.error) {
          setStep(r.done, { state: "failed", label: `${initial[r.done].label} — ${r.error}` });
          throw new Error(`Questions ${r.done * 10 + 1} onwards could not be built: ${r.error}. Click "Try again" to resume from there.`);
        }
        done = r.done;
        if (r.complete && r.verify) v = r.verify;
      }

      setStage("verifying");
      setStep(total, { state: "working" });
      if (!v) v = await post<VerifySummary>(`/api/tests/${det.test.id}/verify`);
      setStep(total, { state: v.status === "ready" ? "done" : "failed" });
      setVerify(v);
      setTest({ ...det.test, status: v.status, batches: { ...det.test.batches, done: total } });
      current = null;
      setStage("ready");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStage("error");
    }
  }

  async function onStart(value: SettingsValue) {
    if (!test) return;
    await startAttempt({ testId: test.id, ...value });
  }

  const stepNo = stage === "pick" ? 2 : stage === "ready" || stage === "error" ? 3 : 2;
  const progressPct = (() => {
    if (!test || stage === "pick") return 0;
    const total = test.batches.total + 1;
    const doneSteps = steps.filter((s) => s.state === "done").length;
    return Math.round((doneSteps / Math.max(total, 1)) * 100);
  })();

  return (
    <>
      <div className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center gap-x-4 gap-y-2 px-6 py-3 text-sm font-semibold">
          <span className="text-correct">1 Coaching: {coaching.name}</span>
          <span className="text-muted-2">/</span>
          <span className={stepNo >= 2 ? "text-primary" : "text-muted"}>2 Upload</span>
          <span className="text-muted-2">/</span>
          <span className={stepNo >= 3 ? "text-primary" : "text-muted"}>3 Set up</span>
          <span className="text-muted-2">/</span>
          <span className="text-muted">4 Test</span>
          <span className="flex-grow" />
          <Link href="/" className="py-3">
            Cancel
          </Link>
        </div>
      </div>

      <main className="mx-auto flex max-w-[1160px] flex-wrap gap-7 px-6 pb-14 pt-9">
        <section className="flex min-w-0 flex-[999_1_520px] flex-col gap-4.5">
          <div>
            <h1 className="font-display text-[34px] font-bold leading-[1.15]">Add the paper</h1>
            <p className="mt-2 text-base text-muted">Two PDFs: the question paper and the answer key or solutions.</p>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <FileCard label="Question paper" file={qpFile} pages={test?.pages.qp} hint={test?.totalQuestions ? `${test.totalQuestions} questions` : undefined} disabled={busy} onPick={setQpFile} />
            <FileCard label="Answer key / solutions" file={solFile} pages={test?.pages.sol} hint="answers with explanations" disabled={busy} onPick={setSolFile} />
          </div>

          {stage === "pick" ? (
            <button
              type="button"
              disabled={!qpFile || !solFile}
              onClick={run}
              className="flex min-h-12 items-center justify-center self-start rounded-[10px] bg-primary px-6 text-base font-bold text-white hover:bg-primary-deep disabled:cursor-not-allowed disabled:opacity-50"
            >
              Read the test code
            </button>
          ) : null}

          {stage !== "pick" ? (
            <div className="flex flex-col gap-3.5 rounded-xl border border-line bg-surface p-5">
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
                <span className="text-sm text-muted">Test code, read from the PDF</span>
                {test ? (
                  <>
                    <span className="font-display text-[28px] font-bold">{test.code}</span>
                    <span className="text-[15px] font-semibold">{test.title ?? ""}</span>
                  </>
                ) : (
                  <span className="text-[15px] font-semibold text-muted">
                    {stage === "uploading" ? "Uploading the PDFs…" : "Reading…"}
                  </span>
                )}
              </div>

              {test && existing && stage === "ready" ? (
                <div className="flex flex-col gap-1.5">
                  <div className="text-[15px] font-semibold text-correct">
                    Checked the library: {test.code} already exists. All {test.totalQuestions ?? ""} questions loaded, no parsing needed.
                  </div>
                  <div className="text-sm text-muted">The app checks this by itself as soon as it reads the code; you choose nothing.</div>
                </div>
              ) : null}

              {test && !existing && (stage === "parsing" || stage === "verifying" || stage === "ready" || stage === "error") ? (
                <div className="flex flex-col gap-2.5">
                  <div className="text-[15px] font-semibold text-primary">
                    {stage === "ready"
                      ? `Built ${test.code} once; it is now saved for both of you.`
                      : `Checked the library: ${test.code} is new. Building the test once, then it is saved.`}
                  </div>
                  <div className="h-2 overflow-hidden rounded bg-field" aria-hidden="true">
                    <div className="h-full bg-primary transition-[width]" style={{ width: `${progressPct}%` }} />
                  </div>
                  <ul className="flex flex-col gap-1.5 text-sm">
                    {steps.map((s, i) => (
                      <li
                        key={i}
                        className={
                          s.state === "done"
                            ? "font-semibold text-correct"
                            : s.state === "working"
                              ? "font-semibold text-ink"
                              : s.state === "failed"
                                ? "font-semibold text-wrong"
                                : "text-muted"
                        }
                      >
                        {s.state === "done" ? "Done" : s.state === "working" ? "Working" : s.state === "failed" ? "Needs attention" : "Waiting"} · {s.label}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {verify ? <VerifyBox test={test!} verify={verify} /> : null}

              {error ? (
                <div className="flex flex-col gap-2 rounded-lg bg-wrong-soft p-4 text-sm">
                  <div className="font-semibold text-wrong">{error}</div>
                  {test ? (
                    <button type="button" onClick={run} className="self-start font-semibold text-primary">
                      Try again
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </section>

        <aside className="flex min-w-0 flex-[1_1_360px] flex-col gap-5.5 self-start rounded-[14px] border border-line bg-surface p-6">
          <h2 className="font-display text-[22px] font-bold">Test settings</h2>
          <TestSettings
            key={test?.id ?? "none"}
            defaultMinutes={test?.defaultMinutes ?? null}
            marksCorrect={test?.marksCorrect ?? 2}
            marksWrong={test?.marksWrong ?? 0.66}
            totalQuestions={test?.totalQuestions ?? null}
            disabled={stage !== "ready"}
            onStart={onStart}
          />
          {stage !== "ready" ? (
            <div className="text-[13px] text-muted">The test can start once the paper is in the library.</div>
          ) : null}
        </aside>
      </main>
    </>
  );
}

function FileCard({
  label,
  file,
  pages,
  hint,
  disabled,
  onPick,
}: {
  label: string;
  file: File | null;
  pages?: number;
  hint?: string;
  disabled: boolean;
  onPick: (f: File | null) => void;
}) {
  const meta = [pages ? `${pages} pages` : null, hint].filter(Boolean).join(" · ");
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4.5">
      <div className="text-[13px] font-semibold uppercase tracking-[0.06em] text-muted">{label}</div>
      {file ? (
        <>
          <div className="text-[15px] font-semibold break-all">{file.name}</div>
          <div className="text-sm text-muted">{meta || `${(file.size / 1024 / 1024).toFixed(1)} MB`}</div>
        </>
      ) : (
        <div className="text-sm text-muted">PDF, up to 50 MB</div>
      )}
      <label
        className={`flex min-h-11 w-fit cursor-pointer items-center rounded-lg border border-line bg-surface px-3.5 text-sm font-semibold ${
          disabled ? "pointer-events-none opacity-50" : "hover:bg-ground"
        }`}
      >
        {file ? "Replace" : "Choose PDF"}
        <input
          type="file"
          accept="application/pdf"
          className="sr-only"
          disabled={disabled}
          onChange={(e) => onPick(e.target.files?.[0] ?? null)}
        />
      </label>
    </div>
  );
}

function VerifyBox({ test, verify }: { test: PublicTest; verify: VerifySummary }) {
  if (verify.status === "ready") {
    return (
      <div className="rounded-lg bg-correct-soft p-4 text-sm">
        <span className="font-semibold text-correct">All {verify.total} questions passed the checks.</span>{" "}
        {verify.solutionImages ? `${verify.solutionImages} solution image${verify.solutionImages === 1 ? "" : "s"} cut from the answer PDF.` : null}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-wrong-soft p-4 text-sm">
      <div className="font-semibold text-wrong">
        {verify.failed.length} of {verify.total} questions need a check. The paper still opens; those questions carry a flag.
      </div>
      {verify.numbering.length ? <div className="text-wrong">{verify.numbering.join(". ")}</div> : null}
      <ul className="flex flex-col gap-1">
        {verify.failed.map((f) => (
          <li key={f.number}>
            <Link href={`/tests/${test.id}/questions/${f.number}/edit`} className="font-semibold">
              Q{f.number}
            </Link>
            <span className="text-muted"> · {f.errors.join("; ")}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
