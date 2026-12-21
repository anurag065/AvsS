// No-database check of the parsing pipeline on the sample paper: reads the text layer, plans the
// batches, transcribes ONE batch with Claude, verifies it in code, and reports.
// Usage: pnpm parse-probe [batchIndex]
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  answerKeyFromText,
  containsQuestionBodies,
  detectMinutes,
  detectTestCode,
  detectTitle,
  planBatches,
  questionMarkers,
  subjectFromText,
  totalFromMarkers,
} from "../src/lib/pdf/analyze";
import { extractImages } from "../src/lib/pdf/images";
import { slicePdf } from "../src/lib/pdf/slice";
import { extractText } from "../src/lib/pdf/text";
import { transcribeBatch } from "../src/lib/parse/claude";
import { normalizeForMatch, verifyQuestion } from "../src/lib/parse/verify";

process.loadEnvFile(".env");

async function first(dir: string, re: RegExp) {
  const f = (await readdir(dir)).find((name) => re.test(name));
  if (!f) throw new Error(`No file in ${dir} matches ${re}`);
  return path.join(dir, f);
}

async function main() {
const qpFile = await first("samples", /QP_Eng_.*\.pdf$/);
const solFile = await first("samples", /Sol_Eng.*\.pdf$/);
const [qpBytes, solBytes] = await Promise.all([readFile(qpFile), readFile(solFile)]);
const [qp, sol] = await Promise.all([extractText(new Uint8Array(qpBytes)), extractText(new Uint8Array(solBytes))]);

const code = detectTestCode(sol.fullText) ?? detectTestCode(qp.fullText);
console.log("code:", code, "| qp code:", detectTestCode(qp.fullText));
console.log("title:", detectTitle(qp.fullText, code!));
console.log("minutes:", detectMinutes(qp.fullText));
console.log("subject:", subjectFromText(sol.fullText));
const solMarkers = questionMarkers(sol);
const total = totalFromMarkers(solMarkers);
console.log("total:", total, "| sol has question bodies:", containsQuestionBodies(sol.fullText, total ?? 0));
const key = answerKeyFromText(sol.fullText);
console.log("answer key:", [...key.entries()].map(([n, l]) => `${n}${l}`).join(" "));
const batches = planBatches(solMarkers, total!, sol.numPages);
console.log("batches:", batches.map((b) => `#${b.index} Q${b.from}-${b.to} p${b.pageFrom}-${b.pageTo}`).join(" | "));

const images = await extractImages(new Uint8Array(solBytes));
console.log("figures:", images.map((i) => `p${i.page} ${i.width}x${i.height} bbox=${i.bbox.join(",")} png=${(i.png.length / 1024).toFixed(0)}kB`).join(" | "));

const which = Number(process.argv[2] ?? "0");
const batch = batches[which];
const slice = await slicePdf(new Uint8Array(solBytes), batch.pageFrom, batch.pageTo);
console.log(`\nTranscribing batch #${which} (Q${batch.from}-${batch.to}, pages ${batch.pageFrom}-${batch.pageTo}, slice ${(slice.length / 1024).toFixed(0)} kB)...`);
const numbers = Array.from({ length: batch.to - batch.from + 1 }, (_, i) => batch.from + i);
const t0 = Date.now();
const result = await transcribeBatch({ numbers, solutionsPdf: slice, solutionsFirstPage: batch.pageFrom });
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(0)}s, attempts=${result.attempts}, usage=${JSON.stringify(result.usage)}`);

const ctx = {
  solNorm: normalizeForMatch(sol.fullText),
  qpNorm: normalizeForMatch(qp.fullText),
  answerKey: key,
  hasExplanations: true,
};
let ok = 0;
for (const q of result.questions) {
  const v = verifyQuestion(q, ctx);
  if (v.verified) ok++;
  console.log(`Q${q.number} ans=${q.correct_option} topic="${q.topic}" verified=${v.verified} ${v.errors.join("; ")}`);
}
console.log(`verified ${ok}/${result.questions.length}`);
const out = path.resolve("scripts/.parse-probe-output.json");
await writeFile(out, JSON.stringify(result.questions, null, 2));
console.log("full output written to", out);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
