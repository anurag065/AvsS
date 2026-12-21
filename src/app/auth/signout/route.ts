import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

async function signOut(request: NextRequest) {
  const supabase = await createClient();
  await supabase.auth.signOut();
  const reason = request.nextUrl.searchParams.get("reason");
  const target = new URL("/login", request.nextUrl.origin);
  if (reason === "not-allowed") target.searchParams.set("error", "not-allowed");
  return NextResponse.redirect(target, { status: 303 });
}

export async function POST(request: NextRequest) {
  return signOut(request);
}

// Used by proxy.ts to eject a signed-in user whose email is not on the allow list.
export async function GET(request: NextRequest) {
  if (request.nextUrl.searchParams.get("reason") !== "not-allowed") {
    return NextResponse.redirect(new URL("/", request.nextUrl.origin));
  }
  return signOut(request);
}
