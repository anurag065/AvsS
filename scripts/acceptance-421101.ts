// Acceptance test of the code parser against the real database and the sample Forum IAS paper 421101.
// Usage: pnpm acceptance            (needs .env with the Supabase keys)
//        pnpm acceptance --reset    (deletes the stored test and its images first so it is parsed again)
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { claudeCallCount } from "../src/lib/parse/claude";
import { detectAndRegister, imageBase, runBatches } from "../src/lib/parse/pipeline";
import { removeObjects, uploadBytes } from "../src/lib/storage";

process.loadEnvFile(".env");

const EXPECTED_KEY =
  "1c 2d 3c 4b 5d 6a 7c 8b 9a 10d 11a 12a 13b 14c 15b 16c 17d 18c 19c 20a 21a 22a 23b 24b 25b 26b 27d 28c 29c 30b 31a 32b 33b 34d 35a 36a 37c 38c 39d 40c 41c 42d 43b 44a 45c 46b 47d 48b 49c 50c";
const EXPECTED_TOPICS: Record<string, number> = {
  "Salient features of the Constitution": 13,
  Preamble: 11,
  "Making of the Constitution": 8,
  "Territory of the Union": 6,
  "Historical background": 5,
  Citizenship: 4,
  "Constitutional Framework": 2,
  "Basic Structure": 1,
};

const results: string[] = [];
function check(name: string, ok: boolean, detail = "") {
  results.push(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

async function first(dir: string, re: RegExp) {
  const f = (await readdir(dir)).find((name) => re.test(name));
  if (!f) throw new Error(`No file in ${dir} matches ${re}`);
  return path.join(dir, f);
}

async function main() {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const reset = process.argv.includes("--reset");

  const { data: coaching } = await supabase.from("coachings").select("id, slug").eq("slug", "forum-ias").single();
  if (!coaching) throw new Error("coachings table has no forum-ias row; run pnpm migrate first");
  if (reset) {
    const { data: old } = await supabase.from("tests").select("id, sol_pdf_path").eq("coaching_id", coaching.id).eq("code", "421101").maybeSingle();
    if (old) {
      const base = imageBase(old);
      for (const folder of ["questions", "solutions", "figures"]) {
        const { data: files } = await supabase.storage.from("papers").list(`${base}/${folder}`, { limit: 1000 });
        await removeObjects(supabase, (files ?? []).map((f) => `${base}/${folder}/${f.name}`));
      }
      await removeObjects(supabase, [`${base}/question-paper.pdf`, `${base}/solutions.pdf`]);
      await supabase.from("tests").delete().eq("id", old.id);
      console.log("reset: deleted stored test 421101, its PDFs and images");
    }
  }

  const qpBytes = await readFile(await first("samples", /QP_Eng_.*\.pdf$/));
  const solBytes = await readFile(await first("samples", /Sol_Eng.*\.pdf$/));

  async function uploadPair(tag: string) {
    const qpPath = `uploads/acceptance/${tag}/question-paper.pdf`;
    const solPath = `uploads/acceptance/${tag}/solutions.pdf`;
    await uploadBytes(supabase, qpPath, qpBytes, "application/pdf");
    await uploadBytes(supabase, solPath, solBytes, "application/pdf");
    return { qpPath, solPath };
  }

  // First upload: parse if new.
  const t0 = Date.now();
  const callsBefore = claudeCallCount();
  const up1 = await uploadPair("run1");
  const det1 = await detectAndRegister(supabase, { coachingSlug: "forum-ias", ...up1, userId: null });
  console.log(`detect: code=${det1.test.code} existing=${det1.existing} needsParsing=${det1.needsParsing}`);
  if (det1.needsParsing) {
    // Same call as the parse API route: every batch in one go, checks after the last.
    const t = Date.now();
    const r = await runBatches(supabase, det1.test.id);
    console.log(`build: done ${r.done}/${r.total} saved=${r.questionsSaved} complete=${r.complete} in ${((Date.now() - t) / 1000).toFixed(1)}s${r.error ? ` error=${r.error}` : ""}`);
    if (r.error) throw new Error(r.error);
    if (!r.complete || !r.verify) throw new Error("build did not finish in one run");
    const v = r.verify;
    console.log(`verify: status=${v.status} verified=${v.verified}/${v.total} solutionImages=${v.solutionImages} questionImages=${v.questionImages}`);
    for (const f of v.failed) console.log(`  Q${f.number}: ${f.errors.join("; ")}`);
  }
  const firstRunCalls = claudeCallCount() - callsBefore;
  console.log(`first run: ${((Date.now() - t0) / 1000).toFixed(0)}s, Claude calls=${firstRunCalls}`);

  const { data: test } = await supabase.from("tests").select("*").eq("id", det1.test.id).single();
  const { data: questions } = await supabase.from("questions").select("*").eq("test_id", det1.test.id).order("number");
  const qs = questions ?? [];

  check("50 questions", qs.length === 50, String(qs.length));
  check("zero Claude calls while parsing", firstRunCalls === 0 && (test?.parse_progress?.fallback ?? []).length === 0, `${firstRunCalls} calls`);
  check("all verified", qs.every((q) => q.verified), `${qs.filter((q) => !q.verified).map((q) => q.number).join(",") || "none"} unverified`);
  check("status ready", test?.status === "ready", String(test?.status));
  check("subject Polity", test?.subject === "Polity", String(test?.subject));
  check("default 60 minutes", test?.default_minutes === 60, String(test?.default_minutes));
  check("title read from header", test?.title === "SFG 2027 · Level 1 · Test 1", String(test?.title));
  const key = qs.map((q) => `${q.number}${q.correct_option}`).join(" ");
  check("answer key exact", key === EXPECTED_KEY, key === EXPECTED_KEY ? "" : key);
  const topics = new Map<string, number>();
  for (const q of qs) topics.set(q.topic ?? "null", (topics.get(q.topic ?? "null") ?? 0) + 1);
  const topicOk = Object.entries(EXPECTED_TOPICS).every(([t, n]) => topics.get(t) === n) && topics.size === Object.keys(EXPECTED_TOPICS).length;
  check("topic counts", topicOk, [...topics.entries()].map(([t, n]) => `${t}=${n}`).join(", "));
  check("every question has text and 4 options", qs.every((q) => (q.body ?? "").length > 10 && ["a", "b", "c", "d"].every((k) => (q.options?.[k] ?? "").length > 0)));
  check("no explanation text stored", qs.every((q) => q.explanation === null));
  const solCount = qs.reduce((s, q) => s + ((q.solution_images as unknown[] | null)?.length ?? 0), 0);
  check("solution image(s) for every question", qs.every((q) => ((q.solution_images as unknown[] | null)?.length ?? 0) >= 1), `${solCount} images`);
  check("question image for every question", qs.every((q) => ((q.question_image as unknown[] | null)?.length ?? 0) >= 1));
  check("sol_page set", qs.every((q) => typeof q.sol_page === "number"));
  const base = imageBase(test!);
  const { data: solFiles } = await supabase.storage.from("papers").list(`${base}/solutions`, { limit: 1000 });
  check("solution images in storage", (solFiles ?? []).length === solCount, `${(solFiles ?? []).length} files`);

  // Second upload of the same PDFs: zero Claude calls, PDFs not stored again.
  const callsMid = claudeCallCount();
  const up2 = await uploadPair("run2");
  const det2 = await detectAndRegister(supabase, { coachingSlug: "forum-ias", ...up2, userId: null });
  check("second upload found in library", det2.existing && det2.test.id === det1.test.id);
  check("second upload made zero Claude calls", claudeCallCount() - callsMid === 0, String(claudeCallCount() - callsMid));
  const { data: leftovers } = await supabase.storage.from("papers").list("uploads/acceptance/run2");
  check("duplicate PDFs removed", (leftovers ?? []).length === 0, `${(leftovers ?? []).length} files left`);
  await removeObjects(supabase, [up2.qpPath, up2.solPath]);

  console.log("\n" + results.join("\n"));
  process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
