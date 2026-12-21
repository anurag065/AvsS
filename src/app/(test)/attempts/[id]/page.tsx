import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { submitAttempt } from "@/lib/attempts/submit";
import { requireUser } from "@/lib/auth/session";
import { loadAttempt, remainingSeconds } from "@/lib/db/attempt";
import { TestRunner } from "./TestRunner";

export const metadata: Metadata = { title: "Test" };

export default async function AttemptPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const data = await loadAttempt(id);
  if (!data) notFound();

  if (data.attempt.status === "submitted") redirect(`/attempts/${id}/result`);

  // The clock ran out while the tab was closed: close the attempt with what was saved.
  const remaining = remainingSeconds(data.attempt);
  if (remaining === 0) {
    await submitAttempt(id, user.id);
    redirect(`/attempts/${id}/result`);
  }

  return (
    <TestRunner
      attemptId={data.attempt.id}
      test={data.test}
      askConfidence={data.attempt.ask_confidence}
      remainingSeconds={remaining}
      questions={data.questions}
      initialResponses={data.responses}
    />
  );
}
