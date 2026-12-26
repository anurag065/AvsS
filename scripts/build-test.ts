// Finishes building an unfinished paper from the command line: runs every pending batch and the
// checks, exactly as the parse API route does. Usage: pnpm exec tsx scripts/build-test.ts <code>
import { createClient } from "@supabase/supabase-js";
import { runBatches } from "../src/lib/parse/pipeline";

process.loadEnvFile(".env");
const code = (process.argv[2] ?? "").trim();
if (!code) {
  console.error("Usage: pnpm exec tsx scripts/build-test.ts <code>");
  process.exit(1);
}
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
});
async function main() {
  const { data: test } = await supabase.from("tests").select("id, code, status").eq("code", code).maybeSingle();
  if (!test) {
    console.error(`No paper with code ${code}`);
    process.exit(1);
  }
  console.log(`${test.code}: status ${test.status}`);
  const t0 = Date.now();
  for (let guard = 0; guard < 20; guard++) {
    const r = await runBatches(supabase, test.id as string);
    console.log(`  parts ${r.done}/${r.total}${r.questionsSaved ? `, saved ${r.questionsSaved} questions` : ""}${r.error ? `, stopped: ${r.error}` : ""}`);
    if (r.error) process.exit(1);
    if (r.complete) {
      const v = r.verify;
      console.log(`  done in ${((Date.now() - t0) / 1000).toFixed(0)}s: ${v ? `${v.status}, ${v.verified}/${v.total} verified, ${v.solutionImages} solution images` : "already finished"}`);
      break;
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
