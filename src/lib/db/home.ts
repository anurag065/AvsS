import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Coaching, TestStatus } from "./types";

export type LibraryTest = {
  id: string;
  code: string;
  title: string | null;
  subject: string | null;
  totalQuestions: number | null;
  status: TestStatus;
  coachingId: string;
  addedBy: string | null;
  addedByMe: boolean;
  // The signed-in user's own data only.
  latest: { attemptId: string; attemptNo: number; score: number; wrong: number } | null;
  inProgress: { attemptId: string; attemptNo: number } | null;
};

export type HomeData = {
  coachings: (Coaching & { testCount: number })[];
  tests: LibraryTest[];
  progress: { averageScore: number | null; testsAttempted: number; mistakesToRevise: number };
};

type TestQueryRow = {
  id: string;
  coaching_id: string;
  code: string;
  title: string | null;
  subject: string | null;
  total_questions: number | null;
  status: TestStatus;
  created_by: string | null;
  created_at: string;
  profiles: { display_name: string } | null;
};

type AttemptQueryRow = {
  id: string;
  test_id: string;
  attempt_no: number;
  mode: "full" | "wrong_only";
  status: "in_progress" | "submitted";
  score: number | string | null;
  wrong_count: number | null;
  submitted_at: string | null;
};

export async function loadHome(userId: string): Promise<HomeData> {
  const supabase = await createClient();

  const [coachingsRes, testsRes, attemptsRes] = await Promise.all([
    supabase.from("coachings").select("id, name, slug").order("created_at"),
    supabase
      .from("tests")
      .select(
        "id, coaching_id, code, title, subject, total_questions, status, created_by, created_at, profiles:created_by(display_name)",
      )
      .order("created_at", { ascending: false }),
    supabase
      .from("attempts")
      .select("id, test_id, attempt_no, mode, status, score, wrong_count, submitted_at")
      .eq("user_id", userId)
      .order("attempt_no", { ascending: false }),
  ]);

  const coachings = (coachingsRes.data ?? []) as Coaching[];
  const tests = (testsRes.data ?? []) as unknown as TestQueryRow[];
  const attempts = (attemptsRes.data ?? []) as AttemptQueryRow[];

  // Latest submitted full attempt and any in-progress attempt, per test.
  const latestByTest = new Map<string, AttemptQueryRow>();
  const inProgressByTest = new Map<string, AttemptQueryRow>();
  for (const a of attempts) {
    if (a.status === "in_progress" && !inProgressByTest.has(a.test_id)) inProgressByTest.set(a.test_id, a);
    if (a.status === "submitted" && a.mode === "full" && !latestByTest.has(a.test_id)) {
      latestByTest.set(a.test_id, a);
    }
  }

  // Mistakes still to revise: wrong answers in those latest attempts, minus questions marked revised.
  let mistakesToRevise = 0;
  const latestIds = [...latestByTest.values()].map((a) => a.id);
  if (latestIds.length > 0) {
    const [wrongRes, revisedRes] = await Promise.all([
      supabase.from("responses").select("question_id").in("attempt_id", latestIds).eq("is_correct", false),
      supabase
        .from("question_notes")
        .select("question_id")
        .eq("user_id", userId)
        .not("revised_at", "is", null),
    ]);
    const revised = new Set((revisedRes.data ?? []).map((r) => r.question_id as string));
    const wrong = new Set((wrongRes.data ?? []).map((r) => r.question_id as string));
    for (const q of wrong) if (!revised.has(q)) mistakesToRevise += 1;
  }

  const scores = [...latestByTest.values()].map((a) => Number(a.score ?? 0));
  const averageScore = scores.length ? scores.reduce((s, v) => s + v, 0) / scores.length : null;

  return {
    coachings: coachings.map((c) => ({
      ...c,
      testCount: tests.filter((t) => t.coaching_id === c.id).length,
    })),
    tests: tests.map((t) => {
      const latest = latestByTest.get(t.id);
      const open = inProgressByTest.get(t.id);
      return {
        id: t.id,
        code: t.code,
        title: t.title,
        subject: t.subject,
        totalQuestions: t.total_questions,
        status: t.status,
        coachingId: t.coaching_id,
        addedBy: t.profiles?.display_name ?? null,
        addedByMe: t.created_by === userId,
        latest: latest
          ? {
              attemptId: latest.id,
              attemptNo: latest.attempt_no,
              score: Number(latest.score ?? 0),
              wrong: latest.wrong_count ?? 0,
            }
          : null,
        inProgress: open ? { attemptId: open.id, attemptNo: open.attempt_no } : null,
      };
    }),
    progress: { averageScore, testsAttempted: latestByTest.size, mistakesToRevise },
  };
}
