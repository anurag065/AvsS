import type { SupabaseClient } from "@supabase/supabase-js";

export const BUCKET = "papers";

export async function downloadBytes(supabase: SupabaseClient, path: string): Promise<Uint8Array> {
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error || !data) throw new Error(`Could not read ${path}: ${error?.message ?? "no data"}`);
  return new Uint8Array(await data.arrayBuffer());
}

export async function uploadBytes(
  supabase: SupabaseClient,
  path: string,
  bytes: Uint8Array | Buffer,
  contentType: string,
) {
  const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType, upsert: true });
  if (error) throw new Error(`Could not write ${path}: ${error.message}`);
}

export async function moveObject(supabase: SupabaseClient, from: string, to: string) {
  await supabase.storage.from(BUCKET).remove([to]);
  const { error } = await supabase.storage.from(BUCKET).move(from, to);
  if (error) throw new Error(`Could not move ${from}: ${error.message}`);
}

export async function removeObjects(supabase: SupabaseClient, paths: string[]) {
  if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
}

export async function signedUrl(supabase: SupabaseClient, path: string, seconds = 600): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, seconds);
  if (error || !data) throw new Error(`Could not sign ${path}: ${error?.message ?? "no data"}`);
  return data.signedUrl;
}

export async function signedUploadToken(supabase: SupabaseClient, path: string) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw new Error(`Could not prepare upload: ${error?.message ?? "no data"}`);
  return { path: data.path, token: data.token };
}
