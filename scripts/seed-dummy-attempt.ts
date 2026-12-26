// Seeds a finished, made-up attempt for an allow-listed person on a paper, to try the Compare tab
// before they have really attempted it. Creates their user and profile if they never signed in
// (exactly what the sign-in flow would do). Remove again with scripts/delete-user-data.mjs <email>.
// Usage: pnpm exec tsx scripts/seed-dummy-attempt.ts <email> <code> [accuracy 0-1, default 0.6]
import { createClient } from "@supabase/supabase-js";
import { allowedUser } from "../src/lib/auth/allowlist";
import { scoreResponses } from "../src/lib/scoring";

process.loadEnvFile(".env");
const email = (process.argv[2] ?? "").trim().toLowerCase();
const code = (process.argv[3] ?? "").trim();
const accuracy = Math.min(1, Math.max(0, Number(process.argv[4] ?? 0.6)));
if (!email || !code) {
  console.error("Usage: pnpm exec tsx scripts/seed-dummy-attempt.ts <email> <code> [accuracy]");
  process.exit(1);
}
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// Deterministic pseudo-random so a re-run makes the same attempt.
let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

async function main() {
  const entry = allowedUser(email);
  if (!entry) throw new Error(`${email} is not on ALLOWED_EMAILS`);

  let { data: profile } = await supabase.from("profiles").select("id, display_name").ilike("email", email).maybeSingle();
  if (!profile) {
    const created = await supabase.auth.admin.createUser({ email, email_confirm: true, user_metadata: { display_name: entry.name } });
    if (created.error) throw new Error(`Could not create user: ${created.error.message}`);
    ({ data: profile } = await supabase.from("profiles").select("id, display_name").eq("id", created.data.user.id).single());
    console.log(`created user and profile for ${entry.name}`);
  }
  if (!profile) throw new Error("No profile row after creating the user");

  const { data: test } = await supabase.from("tests").select("id, code, default_minutes, marks_correct, marks_wrong").eq("code", code).maybeSingle();
  if (!test) throw new Error(`No paper with code ${code}`);
  const { data: questions } = await supabase.from("questions").select("id, number, correct_option, verified").eq("test_id", test.id).order("number");
  if (!questions?.length) throw new Error("Paper has no questions");

  const { data: last } = await supabase.from("attempts").select("attempt_no").eq("test_id", test.id).eq("user_id", profile.id).order("attempt_no", { ascending: false }).limit(1).maybeSingle();
  const marksCorrect = Number(test.marks_correct);
  const marksWrong = Number(test.marks_wrong);
  const timer = test.default_minutes ?? 60;
  const timeUsed = Math.round(timer * 60 * (0.8 + rand() * 0.15));
  const submittedAt = new Date(Date.now() - Math.round(rand() * 3) * 86400000);
  const startedAt = new Date(submittedAt.getTime() - timeUsed * 1000);

  // Pick answers: about `accuracy` right, a few skipped, the rest wrong.
  const letters = ["a", "b", "c", "d"];
  const picks = questions.map((q) => {
    const r = rand();
    if (r < 0.08) return { q, selected: null as string | null };
    if (r < 0.08 + accuracy * 0.92 && q.correct_option) return { q, selected: q.correct_option as string };
    const wrongs = letters.filter((l) => l !== q.correct_option);
    return { q, selected: wrongs[Math.floor(rand() * wrongs.length)] };
  });
  const s = scoreResponses(
    picks.map((p) => ({ selected: p.selected, correct: (p.q.correct_option as string | null) ?? null, verified: Boolean(p.q.verified) })),
    marksCorrect,
    marksWrong,
  );

  const { data: attempt, error } = await supabase
    .from("attempts")
    .insert({
      test_id: test.id,
      user_id: profile.id,
      attempt_no: (last?.attempt_no ?? 0) + 1,
      mode: "full",
      timer_minutes: timer,
      marks_correct: marksCorrect,
      marks_wrong: marksWrong,
      ask_confidence: true,
      status: "submitted",
      started_at: startedAt.toISOString(),
      submitted_at: submittedAt.toISOString(),
      time_used_seconds: timeUsed,
      correct_count: s.correct,
      wrong_count: s.wrong,
      skipped_count: s.skipped,
      score: s.score,
    })
    .select("id, attempt_no")
    .single();
  if (error || !attempt) throw new Error(`Could not insert the attempt: ${error?.message}`);

  const confidences = [100, 75, 50, 0];
  const rows = picks.map((p) => ({
    attempt_id: attempt.id,
    question_id: p.q.id,
    selected_option: p.selected,
    is_correct: p.selected ? p.q.correct_option !== null && p.selected === p.q.correct_option : null,
    confidence: p.selected ? confidences[Math.floor(rand() * 4)] : null,
    marked_for_review: rand() < 0.1,
    time_spent_seconds: Math.round(20 + rand() * 100),
  }));
  const { error: rerr } = await supabase.from("responses").insert(rows);
  if (rerr) throw new Error(`Could not insert responses: ${rerr.message}`);
  await supabase.from("test_ratings").upsert({ user_id: profile.id, test_id: test.id, difficulty: 4 + Math.floor(rand() * 4) }, { onConflict: "user_id,test_id" });

  console.log(`${profile.display_name} · ${test.code} attempt ${attempt.attempt_no}: score ${s.score} (${s.correct} right, ${s.wrong} wrong, ${s.skipped} skipped), ${Math.round(timeUsed / 60)} min`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
