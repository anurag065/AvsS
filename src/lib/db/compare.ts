import "server-only";
import { allowedUsers } from "@/lib/auth/allowlist";
import { createAdminClient } from "@/lib/supabase/admin";

export type CompareUser = { id: string; name: string; isMe: boolean };

// One person's latest full attempt on one paper: whole-paper figures only, never a question.
export type CompareScore = {
  score: number;
  max: number;
  pct: number;
  correct: number;
  wrong: number;
  skipped: number;
  timeUsedSeconds: number | null;
  attempts: number; // finished full attempts on this paper
  attemptNo: number;
  difficulty: number | null; // felt difficulty 1-10, if rated
  submittedAt: string | null;
};

export type CompareRow = {
  testId: string;
  code: string;
  title: string | null;
  totalQuestions: number;
  scores: Record<string, CompareScore | null>; // by user id; null = not attempted
  leader: string | null; // user id with the higher score, null when tied or only one attempted
  margin: number | null; // leader's score minus the other's, when both attempted
};

export type UserTally = {
  user: CompareUser;
  testsAttempted: number;
  attempts: number;
  wins: number;
  ties: number;
  losses: number;
  averagePct: number | null; // mean of score/max over latest attempts
  accuracy: number | null; // correct / answered
  attemptRate: number | null; // answered / questions
  totals: { questions: number; correct: number; wrong: number; skipped: number };
  avgTimeSeconds: number | null; // per paper
  best: { code: string; pct: number } | null;
  avgDifficulty: number | null; // mean felt difficulty over rated papers
};

export type CompareData = {
  users: CompareUser[]; // the signed-in user first
  tallies: UserTally[]; // same order as users
  byTests: UserTally[]; // ranking by papers attempted
  byWins: UserTally[]; // ranking by papers won head to head
  byAverage: UserTally[]; // ranking by average score
  rows: CompareRow[]; // every paper either user finished, newest first
  bothAttempted: number;
};

// Both users' per-paper figures, read on the server with the service role. Only whole-paper
// aggregates leave this function: responses, picks and notes stay private to their owner.
// Returns null until both allow-listed people have a profile.
export async function loadCompare(meId: string): Promise<CompareData | null> {
  const admin = createAdminClient();
  const allowed = new Set(allowedUsers().map((u) => u.email));
  const { data: profiles } = await admin.from("profiles").select("id, display_name, email");
  const people = (profiles ?? []).filter((p) => allowed.has(String(p.email).toLowerCase()));
  if (people.length < 2 || !people.some((p) => p.id === meId)) return null;
  const users: CompareUser[] = people
    .map((p) => ({ id: p.id as string, name: p.display_name as string, isMe: p.id === meId }))
    .sort((a, b) => Number(b.isMe) - Number(a.isMe) || a.name.localeCompare(b.name));
  const ids = users.map((u) => u.id);

  const [{ data: tests }, { data: attempts }, { data: ratings }] = await Promise.all([
    admin.from("tests").select("id, code, title, total_questions, created_at").order("created_at", { ascending: false }),
    admin
      .from("attempts")
      .select("user_id, test_id, attempt_no, score, marks_correct, correct_count, wrong_count, skipped_count, time_used_seconds, submitted_at")
      .in("user_id", ids)
      .eq("status", "submitted")
      .eq("mode", "full")
      .order("attempt_no", { ascending: false }),
    admin.from("test_ratings").select("user_id, test_id, difficulty").in("user_id", ids),
  ]);
  const testById = new Map((tests ?? []).map((t) => [t.id as string, t]));
  const rating = new Map((ratings ?? []).map((r) => [`${r.user_id}:${r.test_id}`, Number(r.difficulty)]));

  // Latest full attempt per user and paper, and how many full attempts each made on it.
  const latest = new Map<string, CompareScore>();
  for (const a of attempts ?? []) {
    const key = `${a.user_id}:${a.test_id}`;
    const t = testById.get(a.test_id as string);
    const max = (t?.total_questions ?? 0) * Number(a.marks_correct);
    const score = Number(a.score ?? 0);
    const cur = latest.get(key);
    if (cur) cur.attempts++;
    else
      latest.set(key, {
        score,
        max,
        pct: max ? (score / max) * 100 : 0,
        correct: a.correct_count ?? 0,
        wrong: a.wrong_count ?? 0,
        skipped: a.skipped_count ?? 0,
        timeUsedSeconds: a.time_used_seconds ?? null,
        attempts: 1,
        attemptNo: a.attempt_no as number,
        difficulty: rating.get(key) ?? null,
        submittedAt: (a.submitted_at as string | null) ?? null,
      });
  }

  type Acc = UserTally & { pcts: number[]; times: number[]; difficulties: number[] };
  const acc = new Map<string, Acc>(
    users.map((u) => [
      u.id,
      {
        user: u,
        testsAttempted: 0,
        attempts: 0,
        wins: 0,
        ties: 0,
        losses: 0,
        averagePct: null,
        accuracy: null,
        attemptRate: null,
        totals: { questions: 0, correct: 0, wrong: 0, skipped: 0 },
        avgTimeSeconds: null,
        best: null,
        avgDifficulty: null,
        pcts: [],
        times: [],
        difficulties: [],
      },
    ]),
  );

  const rows: CompareRow[] = [];
  let bothAttempted = 0;
  for (const t of tests ?? []) {
    const scores: Record<string, CompareScore | null> = {};
    for (const u of users) scores[u.id] = latest.get(`${u.id}:${t.id}`) ?? null;
    const present = users.filter((u) => scores[u.id]);
    if (present.length === 0) continue;
    for (const u of present) {
      const s = scores[u.id]!;
      const k = acc.get(u.id)!;
      k.testsAttempted++;
      k.attempts += s.attempts;
      k.totals.questions += t.total_questions ?? 0;
      k.totals.correct += s.correct;
      k.totals.wrong += s.wrong;
      k.totals.skipped += s.skipped;
      if (s.max) {
        k.pcts.push(s.pct);
        if (!k.best || s.pct > k.best.pct) k.best = { code: t.code as string, pct: s.pct };
      }
      if (s.timeUsedSeconds !== null) k.times.push(s.timeUsedSeconds);
      if (s.difficulty !== null) k.difficulties.push(s.difficulty);
    }
    let leader: string | null = null;
    let margin: number | null = null;
    if (present.length === users.length) {
      bothAttempted++;
      const sorted = present.slice().sort((a, b) => scores[b.id]!.score - scores[a.id]!.score);
      const top = scores[sorted[0].id]!;
      const second = scores[sorted[1].id]!;
      margin = Math.round((top.score - second.score) * 100) / 100;
      if (top.score === second.score) for (const u of present) acc.get(u.id)!.ties++;
      else {
        leader = sorted[0].id;
        acc.get(leader)!.wins++;
        for (const u of sorted.slice(1)) acc.get(u.id)!.losses++;
      }
    }
    rows.push({ testId: t.id as string, code: t.code as string, title: (t.title as string | null) ?? null, totalQuestions: t.total_questions ?? 0, scores, leader, margin });
  }

  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const tallies: UserTally[] = users.map((u) => {
    const k = acc.get(u.id)!;
    const answered = k.totals.correct + k.totals.wrong;
    return {
      user: k.user,
      testsAttempted: k.testsAttempted,
      attempts: k.attempts,
      wins: k.wins,
      ties: k.ties,
      losses: k.losses,
      averagePct: mean(k.pcts),
      accuracy: answered ? k.totals.correct / answered : null,
      attemptRate: k.totals.questions ? answered / k.totals.questions : null,
      totals: k.totals,
      avgTimeSeconds: mean(k.times),
      best: k.best,
      avgDifficulty: mean(k.difficulties),
    };
  });
  const byName = (a: UserTally, b: UserTally) => a.user.name.localeCompare(b.user.name);
  return {
    users,
    tallies,
    byTests: tallies.slice().sort((a, b) => b.testsAttempted - a.testsAttempted || b.attempts - a.attempts || byName(a, b)),
    byWins: tallies.slice().sort((a, b) => b.wins - a.wins || (b.averagePct ?? -1) - (a.averagePct ?? -1) || byName(a, b)),
    byAverage: tallies.slice().sort((a, b) => (b.averagePct ?? -1) - (a.averagePct ?? -1) || byName(a, b)),
    rows,
    bothAttempted,
  };
}
