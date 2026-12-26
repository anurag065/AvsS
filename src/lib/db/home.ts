import "server-only";
import { createClient } from "@/lib/supabase/server";
import { remainingSeconds } from "./attempt";
import type { Coaching, TestStatus } from "./types";

export type LibraryTest = {
  id: string;
  code: string;
  title: string | null;
  subject: string | null;
  totalQuestions: number | null;
  status: TestStatus;
  coachingId: string;
  coachingName: string;
  createdAt: string;
  addedBy: string | null;
  addedByMe: boolean;
  // The signed-in user's own data only (rule 5).
  latest: { attemptId: string; attemptNo: number; score: number; wrong: number; submittedAt: string | null } | null;
  best: number | null;
  attemptsCount: number; // submitted full attempts
  lastAttemptedAt: string | null;
  inProgress: { attemptId: string; attemptNo: number; remainingSeconds: number | null } | null;
  difficulty: number | null; // how hard the paper felt to this user, 1-10
  build: { done: number; total: number; error: string | null } | null; // while the paper is still being built
};

export type HomeData = {
  coachings: (Coaching & { testCount: number })[];
  tests: LibraryTest[];
  progress: { averageScore: number | null; testsAttempted: number; mistakesToRevise: number };
  openPractice: { attemptId: string; count: number; remainingSeconds: number | null } | null;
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
  parse_progress: { batches?: unknown[]; done?: number[]; errors?: Record<string, string> } | null;
};

type AttemptQueryRow = {
  id: string;
  test_id: string;
  attempt_no: number;
  mode: "full" | "wrong_only" | "practice";
  status: "in_progress" | "submitted";
  score: number | string | null;
  wrong_count: number | null;
  submitted_at: string | null;
  timer_minutes: number | null;
  started_at: string;
  question_ids: string[] | null;
};

export async function loadHome(userId: string): Promise<HomeData> {
  const supabase = await createClient();

  const [coachingsRes, testsRes, attemptsRes, ratingsRes] = await Promise.all([
    supabase.from("coachings").select("id, name, slug").order("created_at"),
    supabase
      .from("tests")
      .select(
        "id, coaching_id, code, title, subject, total_questions, status, created_by, created_at, parse_progress, profiles:created_by(display_name)",
      )
      .order("created_at", { ascending: false }),
    supabase
      .from("attempts")
      .select("id, test_id, attempt_no, mode, status, score, wrong_count, submitted_at, timer_minutes, started_at, question_ids")
      .eq("user_id", userId)
      .order("attempt_no", { ascending: false }),
    supabase.from("test_ratings").select("test_id, difficulty").eq("user_id", userId),
  ]);
  const difficulty = new Map((ratingsRes.data ?? []).map((r) => [r.test_id as string, Number(r.difficulty)]));

  const coachings = (coachingsRes.data ?? []) as Coaching[];
  const tests = (testsRes.data ?? []) as unknown as TestQueryRow[];
  const attempts = (attemptsRes.data ?? []) as AttemptQueryRow[];
  const coachingName = new Map(coachings.map((c) => [c.id, c.name]));

  // Per test: latest and best submitted full attempt, how many, and any open attempt.
  const latestByTest = new Map<string, AttemptQueryRow>();
  const bestByTest = new Map<string, number>();
  const countByTest = new Map<string, number>();
  const lastByTest = new Map<string, string>();
  const inProgressByTest = new Map<string, AttemptQueryRow>();
  let openPractice: HomeData["openPractice"] = null;
  for (const a of attempts) {
    if (a.mode === "practice") {
      // Practice attempts belong to no paper; only an open one matters here.
      if (a.status === "in_progress" && !openPractice) openPractice = { attemptId: a.id, count: (a.question_ids ?? []).length, remainingSeconds: remainingSeconds(a) };
      continue;
    }
    if (a.status === "in_progress" && !inProgressByTest.has(a.test_id)) inProgressByTest.set(a.test_id, a);
    if (a.status !== "submitted") continue;
    if (a.submitted_at && (lastByTest.get(a.test_id) ?? "") < a.submitted_at) lastByTest.set(a.test_id, a.submitted_at);
    if (a.mode !== "full") continue;
    if (!latestByTest.has(a.test_id)) latestByTest.set(a.test_id, a);
    const score = Number(a.score ?? 0);
    bestByTest.set(a.test_id, Math.max(bestByTest.get(a.test_id) ?? -Infinity, score));
    countByTest.set(a.test_id, (countByTest.get(a.test_id) ?? 0) + 1);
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
        coachingName: coachingName.get(t.coaching_id) ?? "",
        createdAt: t.created_at,
        addedBy: t.profiles?.display_name ?? null,
        addedByMe: t.created_by === userId,
        latest: latest
          ? {
              attemptId: latest.id,
              attemptNo: latest.attempt_no,
              score: Number(latest.score ?? 0),
              wrong: latest.wrong_count ?? 0,
              submittedAt: latest.submitted_at,
            }
          : null,
        best: bestByTest.has(t.id) ? bestByTest.get(t.id)! : null,
        attemptsCount: countByTest.get(t.id) ?? 0,
        lastAttemptedAt: lastByTest.get(t.id) ?? null,
        inProgress: open
          ? { attemptId: open.id, attemptNo: open.attempt_no, remainingSeconds: remainingSeconds(open) }
          : null,
        difficulty: difficulty.get(t.id) ?? null,
        build:
          t.status === "parsing" || t.status === "failed"
            ? {
                done: t.parse_progress?.done?.length ?? 0,
                total: t.parse_progress?.batches?.length ?? 0,
                error: Object.values(t.parse_progress?.errors ?? {})[0] ?? null,
              }
            : null,
      };
    }),
    progress: { averageScore, testsAttempted: latestByTest.size, mistakesToRevise },
    openPractice,
  };
}
