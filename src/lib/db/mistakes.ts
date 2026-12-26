import "server-only";
import type { ReviewQuestion } from "@/components/QuestionCard";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { loadNotes, type NoteState } from "./notes";
import type { OptionKey } from "./types";

export type MistakeItem = { question: ReviewQuestion; pick: OptionKey | null; note: NoteState | null };
export type MistakeGroup = {
  test: { id: string; code: string; title: string | null; coachingName: string };
  attemptNo: number;
  items: MistakeItem[]; // in question order
};
export type MistakesData = {
  groups: MistakeGroup[];
  openAttempts: number; // papers skipped because an attempt is still open (answers stay hidden)
  hiddenInPractice: number; // questions left out because they are in an open practice attempt
};

// Every question the signed-in user got wrong in their latest finished full attempt of each paper,
// with their private note and revised flag. Attempt data is the user's own; question rows are read
// with the service role only for papers where the user has no open attempt (rule 7).
export async function loadMistakes(userId: string): Promise<MistakesData> {
  const supabase = await createClient();
  const [{ data: tests }, { data: attempts }, { data: coachings }] = await Promise.all([
    supabase.from("tests").select("id, code, title, coaching_id").order("created_at", { ascending: false }),
    supabase.from("attempts").select("id, test_id, attempt_no, status, mode, question_ids").eq("user_id", userId).order("attempt_no", { ascending: false }),
    supabase.from("coachings").select("id, name"),
  ]);
  const coachingName = new Map((coachings ?? []).map((c) => [c.id as string, c.name as string]));
  const latest = new Map<string, { id: string; attempt_no: number }>();
  const open = new Set<string>();
  const inPractice = new Set<string>(); // questions inside an open practice attempt: answers stay hidden
  for (const a of attempts ?? []) {
    if (a.mode === "practice") {
      if (a.status === "in_progress") for (const id of (a.question_ids as string[] | null) ?? []) inPractice.add(id);
      continue;
    }
    if (a.status === "in_progress") open.add(a.test_id as string);
    else if (a.mode === "full" && !latest.has(a.test_id as string)) latest.set(a.test_id as string, { id: a.id as string, attempt_no: a.attempt_no as number });
  }

  const groups: MistakeGroup[] = [];
  let openAttempts = 0;
  let hiddenInPractice = 0;
  const admin = createAdminClient();
  for (const t of tests ?? []) {
    const l = latest.get(t.id as string);
    if (!l) continue;
    if (open.has(t.id as string)) {
      openAttempts++;
      continue;
    }
    const { data: wrong } = await supabase.from("responses").select("question_id, selected_option").eq("attempt_id", l.id).eq("is_correct", false);
    if (!wrong?.length) continue;
    const picks = new Map<string, OptionKey | null>();
    for (const r of wrong) {
      if (inPractice.has(r.question_id as string)) hiddenInPractice++;
      else picks.set(r.question_id as string, (r.selected_option as OptionKey | null) ?? null);
    }
    if (picks.size === 0) continue;
    const { data: rows } = await admin
      .from("questions")
      .select("id, number, body, options, correct_option, topic, source, verified, solution_images, question_image")
      .in("id", [...picks.keys()])
      .order("number");
    const notes = await loadNotes([...picks.keys()]);
    groups.push({
      test: { id: t.id as string, code: t.code as string, title: (t.title as string | null) ?? null, coachingName: coachingName.get(t.coaching_id as string) ?? "" },
      attemptNo: l.attempt_no,
      items: ((rows ?? []) as ReviewQuestion[]).map((q) => ({ question: q, pick: picks.get(q.id) ?? null, note: notes.get(q.id) ?? null })),
    });
  }
  return { groups, openAttempts, hiddenInPractice };
}
