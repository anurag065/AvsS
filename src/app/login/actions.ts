"use server";

import { redirect } from "next/navigation";
import { allowedUser } from "@/lib/auth/allowlist";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Signs an allow-listed email straight in: the server mints a one-time magic-link token with the
// service role and redeems it in the same request, so no email is sent. Only addresses on the
// allow list (rule 6) get this far; everything else is turned away before any auth call.
export async function signIn(formData: FormData) {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const rawNext = String(formData.get("next") ?? "/");
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/";
  const entry = allowedUser(email);
  if (!entry) redirect("/login?error=not-allowed");

  const admin = createAdminClient();
  let link = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (link.error) {
    // First sign-in of this person: create the user, then mint the token.
    const created = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { display_name: entry.name },
    });
    if (created.error && !/already/i.test(created.error.message)) {
      console.error("sign-in: could not create user:", created.error.message);
      redirect("/login?error=sign-in-failed");
    }
    link = await admin.auth.admin.generateLink({ type: "magiclink", email });
    if (link.error) {
      console.error("sign-in: could not mint token:", link.error.message);
      redirect("/login?error=sign-in-failed");
    }
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: "magiclink" });
  if (error) {
    console.error("sign-in: token not accepted:", error.message);
    redirect("/login?error=sign-in-failed");
  }
  redirect(next);
}
