// Discards an unfinished paper (status parsing or failed): its row, questions, PDFs and crops.
// Usage: pnpm exec tsx scripts/delete-test.ts <code>   (reads .env; refuses a finished paper)
import { createClient } from "@supabase/supabase-js";
import { discardTest } from "../src/lib/parse/pipeline";

process.loadEnvFile(".env");
const code = (process.argv[2] ?? "").trim();
if (!code) {
  console.error("Usage: pnpm exec tsx scripts/delete-test.ts <code>");
  process.exit(1);
}
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
});
async function main() {
  const { data: tests } = await supabase.from("tests").select("id, code, status").eq("code", code);
  if (!tests?.length) {
    console.error(`No paper with code ${code}`);
    process.exit(1);
  }
  for (const t of tests) {
    const r = await discardTest(supabase, t.id as string);
    console.log(`discarded ${r.code} (was ${t.status}): ${r.objects} stored files removed, questions deleted by cascade`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
