import "server-only";
import { createClient } from "@/lib/supabase/server";

export type NoteState = { note: string | null; revisedAt: string | null };

// The signed-in user's notes for a set of questions, under RLS (own rows only).
export async function loadNotes(questionIds: string[]): Promise<Map<string, NoteState>> {
  const out = new Map<string, NoteState>();
  if (questionIds.length === 0) return out;
  const supabase = await createClient();
  const { data } = await supabase.from("question_notes").select("question_id, note, revised_at").in("question_id", questionIds);
  for (const r of data ?? []) out.set(r.question_id as string, { note: (r.note as string | null) ?? null, revisedAt: (r.revised_at as string | null) ?? null });
  return out;
}
