"use server";

import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

// Stores how difficult a paper felt to the signed-in user, 1 to 10. One rating per user and paper;
// rating again replaces it. Runs under RLS, so it can only write the caller's own row.
export async function rateTest(testId: string, difficulty: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser();
  const value = Math.round(Number(difficulty));
  if (!Number.isInteger(value) || value < 1 || value > 10) return { ok: false, error: "Pick a number from 1 to 10" };
  const supabase = await createClient();
  const { error } = await supabase
    .from("test_ratings")
    .upsert({ user_id: user.id, test_id: testId, difficulty: value, updated_at: new Date().toISOString() }, { onConflict: "user_id,test_id" });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
