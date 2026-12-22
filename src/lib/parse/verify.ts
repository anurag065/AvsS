// Code-only checks on what the parser stored. A failure flags the question and the paper; the
// paper still opens and is scored with what is stored.

export type StoredQuestion = {
  number: number;
  body: string | null;
  options: Record<string, string | null> | null;
  correct_option: string | null;
  solution_images: unknown[] | null;
  question_image: unknown[] | null;
};

export function verifyQuestion(q: StoredQuestion): string[] {
  const errors: string[] = [];
  if (!q.body || !q.body.trim()) errors.push("Question text not found in the question paper's text layer");
  const present = ["a", "b", "c", "d"].filter((k) => (q.options?.[k] ?? "").trim().length > 0);
  if (present.length !== 4) errors.push(`Expected 4 options, found ${present.length}`);
  if (!q.correct_option) errors.push("No answer letter found on the 'Ans)' line");
  else if (!/^[a-d]$/.test(q.correct_option)) errors.push(`Answer '${q.correct_option}' is not one of a-d`);
  if (!q.solution_images?.length) errors.push("No solution image could be cut from the answer PDF");
  if (!q.question_image?.length) errors.push("No question image could be cut from the question paper");
  return errors;
}

// Test-level check: numbers 1..N present once each.
export function verifyNumbering(numbers: number[], total: number): string[] {
  const errors: string[] = [];
  const seen = new Set<number>();
  for (const n of numbers) {
    if (seen.has(n)) errors.push(`Question ${n} appears twice`);
    seen.add(n);
  }
  for (let n = 1; n <= total; n++) if (!seen.has(n)) errors.push(`Question ${n} is missing`);
  for (const n of seen) if (n < 1 || n > total) errors.push(`Unexpected question number ${n}`);
  return errors;
}
