"use server";

import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export type NoteInput = { questionId: string; note?: string | null; revised?: boolean };

// Saves the signed-in user's private note and revised flag for a question. Runs under RLS as the
// user, so the row can only ever be their own (rule 5).
export async function saveNote(input: NoteInput): Promise<{ ok: true; revisedAt: string | null } | { ok: false; error: string }> {
  const user = await requireUser();
  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("question_notes")
    .select("note, revised_at")
    .eq("user_id", user.id)
    .eq("question_id", input.questionId)
    .maybeSingle();

  const note = input.note === undefined ? (existing?.note ?? null) : (input.note?.trim() || null);
  const revisedAt =
    input.revised === undefined ? (existing?.revised_at ?? null) : input.revised ? (existing?.revised_at ?? new Date().toISOString()) : null;

  if (note === null && revisedAt === null) {
    if (existing) {
      const { error } = await supabase.from("question_notes").delete().eq("user_id", user.id).eq("question_id", input.questionId);
      if (error) return { ok: false, error: error.message };
    }
    return { ok: true, revisedAt: null };
  }

  const { error } = await supabase
    .from("question_notes")
    .upsert({ user_id: user.id, question_id: input.questionId, note, revised_at: revisedAt, updated_at: new Date().toISOString() }, { onConflict: "user_id,question_id" });
  if (error) return { ok: false, error: error.message };
  return { ok: true, revisedAt };
}
