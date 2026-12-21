import type { TestRecord } from "@/lib/parse/pipeline";

export type PublicTest = {
  id: string;
  code: string;
  title: string | null;
  subject: string | null;
  totalQuestions: number | null;
  defaultMinutes: number | null;
  marksCorrect: number;
  marksWrong: number;
  status: TestRecord["status"];
  batches: { done: number; total: number; errors: Record<string, string> };
  pages: { qp: number; sol: number };
};

// What the browser may see about a test during upload and parsing. Never question content.
export function publicTest(t: TestRecord): PublicTest {
  const p = t.parse_progress;
  return {
    id: t.id,
    code: t.code,
    title: t.title,
    subject: t.subject,
    totalQuestions: t.total_questions,
    defaultMinutes: t.default_minutes,
    marksCorrect: Number(t.marks_correct),
    marksWrong: Number(t.marks_wrong),
    status: t.status,
    batches: { done: p?.done.length ?? 0, total: p?.batches.length ?? 0, errors: p?.errors ?? {} },
    pages: { qp: p?.qpPages ?? 0, sol: p?.solPages ?? 0 },
  };
}
