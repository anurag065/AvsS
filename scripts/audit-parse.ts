// Runs the code parser on a paper's two PDFs and flags anything odd in every question, without a
// database. Usage: pnpm exec tsx scripts/audit-parse.ts [question-paper.pdf solutions.pdf]
// With no arguments it uses the Forum IAS sample in samples/.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { buildDoc, declaredTotal, hasTextLayer, questionLayout, solutionLayout } from "../src/lib/pdf/layout";
import { extractText } from "../src/lib/pdf/text";

async function first(dir: string, re: RegExp) {
  const f = (await readdir(dir)).find((name) => re.test(name));
  if (!f) throw new Error(`No file in ${dir} matches ${re}`);
  return path.join(dir, f);
}

async function main() {
  const qpPath = process.argv[2] ?? (await first("samples", /QP_Eng_.*\.pdf$/));
  const solPath = process.argv[3] ?? (await first("samples", /Sol_Eng.*\.pdf$/));
  const [qpBytes, solBytes] = await Promise.all([readFile(qpPath), readFile(solPath)]);
  const [qp, sol] = await Promise.all([extractText(new Uint8Array(qpBytes)), extractText(new Uint8Array(solBytes))]);
  const total = declaredTotal(qp.fullText);
  const qs = questionLayout(buildDoc(qp));
  const ss = solutionLayout(buildDoc(sol));
  console.log(`${path.basename(qpPath)}: text layers qp=${hasTextLayer(qp)} sol=${hasTextLayer(sol)} declared=${total} parsedQ=${qs.length} parsedSol=${ss.length}`);

  const sMap = new Map(ss.map((s) => [s.number, s]));
  const issues: string[] = [];
  const topics = new Map<string, number>();
  const answers = { a: 0, b: 0, c: 0, d: 0 };
  for (let n = 1; n <= (total ?? qs.length); n++) {
    const q = qs.find((x) => x.number === n);
    const s = sMap.get(n);
    if (!q) {
      issues.push(`Q${n}: missing from question paper`);
      continue;
    }
    if (!s) issues.push(`Q${n}: missing from solutions`);
    const body = q.body ?? "";
    if (body.trim().length < 15) issues.push(`Q${n}: body very short (${JSON.stringify(body)})`);
    if (/\bQ\.\s*\d+\)/.test(body)) issues.push(`Q${n}: body contains another question marker`);
    if (/100\s*%.*0\s*%/.test(body)) issues.push(`Q${n}: body contains the confidence line`);
    if (/[ऀ-ॿ]/.test(body)) issues.push(`Q${n}: body contains Devanagari`);
    for (const k of ["a", "b", "c", "d"] as const) {
      const o = q.options?.[k];
      if (!o || !o.trim()) issues.push(`Q${n}: option ${k} missing`);
      else if (/^\(?[a-d]\)/.test(o.trim())) issues.push(`Q${n}: option ${k} still starts with a letter label: ${JSON.stringify(o.slice(0, 30))}`);
      else if (/100\s*%.*0\s*%/.test(o)) issues.push(`Q${n}: option ${k} contains the confidence line`);
      else if (/[ऀ-ॿ]/.test(o)) issues.push(`Q${n}: option ${k} contains Devanagari`);
    }
    if (q.crops.length === 0) issues.push(`Q${n}: no question crop rectangle`);
    if (s) {
      if (!s.answer) issues.push(`Q${n}: no answer letter found`);
      else answers[s.answer as keyof typeof answers]++;
      if (!s.topic) issues.push(`Q${n}: no topic`);
      else topics.set(s.topic, (topics.get(s.topic) ?? 0) + 1);
      if (!s.subject) issues.push(`Q${n}: no subject`);
      if (s.crops.length === 0) issues.push(`Q${n}: no solution crop rectangle`);
    }
  }
  const dupes = qs.map((q) => q.number).filter((n, i, a) => a.indexOf(n) !== i);
  if (dupes.length) issues.push(`duplicate question numbers: ${dupes.join(",")}`);
  console.log(`  answers a=${answers.a} b=${answers.b} c=${answers.c} d=${answers.d}; topics ${topics.size}`);
  console.log(`  ISSUES (${issues.length})${issues.length ? ":" : ""}`);
  for (const i of issues) console.log("    " + i);
  if (issues.length) process.exitCode = 1;
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
