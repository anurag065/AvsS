import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { allowedUser, isAllowed } from "./allowlist";

export type SessionUser = { id: string; email: string; displayName: string };

// The signed-in, allow-listed user, or null. Cached per request: the layout and the page both ask,
// and each lookup is a round trip to Supabase Auth.
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isAllowed(user.email)) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name")
    .eq("id", user.id)
    .maybeSingle();

  return {
    id: user.id,
    email: user.email ?? "",
    displayName: profile?.display_name ?? allowedUser(user.email)?.name ?? "You",
  };
});

// Returns the signed-in, allow-listed user or redirects to /login.
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}
