"use server";

import { redirect } from "next/navigation";
import { allowedUser } from "@/lib/auth/allowlist";
import { createClient } from "@/lib/supabase/server";

export async function sendMagicLink(formData: FormData) {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const next = String(formData.get("next") ?? "/");
  const entry = allowedUser(email);
  if (!entry) redirect("/login?error=not-allowed");

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const callback = new URL("/auth/callback", siteUrl);
  if (next.startsWith("/") && !next.startsWith("//")) callback.searchParams.set("next", next);

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: true,
      emailRedirectTo: callback.toString(),
      data: { display_name: entry.name },
    },
  });
  if (error) {
    console.error("magic link failed:", error.message);
    redirect("/login?error=send-failed");
  }
  redirect(`/login?sent=${encodeURIComponent(email)}`);
}
