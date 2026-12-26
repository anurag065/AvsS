import "server-only";
import { allowedUsers } from "@/lib/auth/allowlist";
import { createAdminClient } from "@/lib/supabase/admin";

export type CompareUser = { id: string; name: string; isMe: boolean };
export type CompareScore = { score: number; max: number; pct: number; attempts: number; attemptNo: number };
export type CompareRow = {
  testId: string;
  code: string;
  title: string | null;
  scores: Record<string, CompareScore | null>; // by user id; null = not attempted
  leader: string | null; // user id with the higher score, null when tied or only one attempted
};
export type UserTally = {
  user: CompareUser;
  testsAttempted: number; // papers with at least one finished full attempt
  attempts: number; // finished full attempts in total
  wins: number; // papers both attempted where this user scored higher
  ties: number;
  averagePct: number | null; // over the user's latest full attempt per paper
};
export type CompareData = {
  users: CompareUser[]; // the signed-in user first
  byTests: UserTally[]; // ranking by papers attempted
  byWins: UserTally[]; // ranking by papers won head to head
  rows: CompareRow[]; // every paper either user finished, newest first
  bothAttempted: number;
};

// Both users' per-paper scores and attempt counts, read on the server with the service role. Only
// these aggregates leave this function: responses, picks and notes stay private to their owner.
// Returns null until both allow-listed people have signed in at least once.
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

  const [{ data: tests }, { data: attempts }] = await Promise.all([
    admin.from("tests").select("id, code, title, total_questions, created_at").order("created_at", { ascending: false }),
    admin
      .from("attempts")
      .select("user_id, test_id, attempt_no, score, marks_correct")
      .in("user_id", ids)
      .eq("status", "submitted")
      .eq("mode", "full")
      .order("attempt_no", { ascending: false }),
  ]);

  // Latest full attempt per user and paper, and how many full attempts each made.
  const latest = new Map<string, CompareScore>();
  for (const a of attempts ?? []) {
    const key = `${a.user_id}:${a.test_id}`;
    const t = (tests ?? []).find((x) => x.id === a.test_id);
    const max = (t?.total_questions ?? 0) * Number(a.marks_correct);
    const score = Number(a.score ?? 0);
    const cur = latest.get(key);
    if (cur) cur.attempts++;
    else latest.set(key, { score, max, pct: max ? (score / max) * 100 : 0, attempts: 1, attemptNo: a.attempt_no as number });
  }

  const tally = new Map(users.map((u) => [u.id, { user: u, testsAttempted: 0, attempts: 0, wins: 0, ties: 0, pcts: [] as number[] }]));
  const rows: CompareRow[] = [];
  let bothAttempted = 0;
  for (const t of tests ?? []) {
    const scores: Record<string, CompareScore | null> = {};
    for (const u of users) scores[u.id] = latest.get(`${u.id}:${t.id}`) ?? null;
    const present = users.filter((u) => scores[u.id]);
    if (present.length === 0) continue;
    for (const u of present) {
      const s = scores[u.id]!;
      const k = tally.get(u.id)!;
      k.testsAttempted++;
      k.attempts += s.attempts;
      if (s.max) k.pcts.push(s.pct);
    }
    let leader: string | null = null;
    if (present.length === users.length) {
      bothAttempted++;
      const sorted = present.slice().sort((a, b) => scores[b.id]!.pct - scores[a.id]!.pct);
      if (scores[sorted[0].id]!.pct === scores[sorted[1].id]!.pct) for (const u of present) tally.get(u.id)!.ties++;
      else {
        leader = sorted[0].id;
        tally.get(leader)!.wins++;
      }
    }
    rows.push({ testId: t.id as string, code: t.code as string, title: (t.title as string | null) ?? null, scores, leader });
  }

  const tallies: UserTally[] = [...tally.values()].map((k) => ({
    user: k.user,
    testsAttempted: k.testsAttempted,
    attempts: k.attempts,
    wins: k.wins,
    ties: k.ties,
    averagePct: k.pcts.length ? k.pcts.reduce((a, b) => a + b, 0) / k.pcts.length : null,
  }));
  return {
    users,
    byTests: tallies.slice().sort((a, b) => b.testsAttempted - a.testsAttempted || b.attempts - a.attempts || a.user.name.localeCompare(b.user.name)),
    byWins: tallies.slice().sort((a, b) => b.wins - a.wins || (b.averagePct ?? -1) - (a.averagePct ?? -1) || a.user.name.localeCompare(b.user.name)),
    rows,
    bothAttempted,
  };
}
