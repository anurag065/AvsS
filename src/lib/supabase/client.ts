"use client";
import { createBrowserClient } from "@supabase/ssr";
import { supabasePublicEnv } from "./public-env";

export function createClient() {
  const { url, key } = supabasePublicEnv();
  return createBrowserClient(url, key);
}
