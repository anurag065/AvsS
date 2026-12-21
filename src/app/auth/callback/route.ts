import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { isAllowed } from "@/lib/auth/allowlist";
import { createClient } from "@/lib/supabase/server";

// Target of the magic link. Supports both the PKCE "code" flow and the token_hash flow.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const rawNext = searchParams.get("next") ?? "/";
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/";

  const supabase = await createClient();
  let email: string | null | undefined;

  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      console.error("auth callback (code):", error.message);
      return NextResponse.redirect(`${origin}/login?error=link-invalid`);
    }
    email = data.user?.email;
  } else if (tokenHash && type) {
    const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (error) {
      console.error("auth callback (token_hash):", error.message);
      return NextResponse.redirect(`${origin}/login?error=link-invalid`);
    }
    email = data.user?.email;
  } else {
    return NextResponse.redirect(`${origin}/login?error=link-invalid`);
  }

  if (!isAllowed(email)) {
    await supabase.auth.signOut();
    return NextResponse.redirect(`${origin}/login?error=not-allowed`);
  }
  return NextResponse.redirect(`${origin}${next}`);
}
