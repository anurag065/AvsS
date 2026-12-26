export type TestStatus = "parsing" | "ready" | "needs_check" | "failed";
export type AttemptStatus = "in_progress" | "submitted";
export type AttemptMode = "full" | "wrong_only" | "practice";
export type OptionKey = "a" | "b" | "c" | "d";
export type Confidence = 100 | 75 | 50 | 0;

export type Coaching = { id: string; name: string; slug: string };

export type TestRow = {
  id: string;
  coaching_id: string;
  code: string;
  title: string | null;
  subject: string | null;
  total_questions: number | null;
  default_minutes: number | null;
  marks_correct: number;
  marks_wrong: number;
  status: TestStatus;
  created_by: string | null;
  created_at: string;
};

export type AttemptRow = {
  id: string;
  test_id: string | null; // null for a practice attempt (questions drawn across papers)
  user_id: string;
  attempt_no: number;
  mode: AttemptMode;
  timer_minutes: number | null;
  marks_correct: number;
  marks_wrong: number;
  ask_confidence: boolean;
  status: AttemptStatus;
  started_at: string;
  submitted_at: string | null;
  time_used_seconds: number | null;
  correct_count: number | null;
  wrong_count: number | null;
  skipped_count: number | null;
  score: number | null;
  question_ids: string[] | null; // wrong-only reattempts: the fixed subset; practice: the questions in play order
};
