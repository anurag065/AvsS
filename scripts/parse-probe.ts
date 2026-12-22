// No-database check of the code parser on the sample paper: reads both text layers, prints what
// the layout found for a few questions, and writes their crops to a folder for eyeballing.
// Usage: pnpm parse-probe [outDir] [numbers e.g. 1,10,13,30]
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildDoc, declaredTotal, hasTextLayer, questionLayout, solutionLayout } from "../src/lib/pdf/layout";
import { PageRenderer } from "../src/lib/pdf/render";
import { extractText } from "../src/lib/pdf/text";

async function first(dir: string, re: RegExp) {
  const f = (await readdir(dir)).find((name) => re.test(name));
  if (!f) throw new Error(`No file in ${dir} matches ${re}`);
  return path.join(dir, f);
}

async function main() {
  const outDir = process.argv[2] ?? "scratch-crops";
  const wanted = (process.argv[3] ?? "1,10,13,18,30").split(",").map(Number);
  const [qpBytes, solBytes] = await Promise.all([
    readFile(await first("samples", /QP_Eng_.*\.pdf$/)),
    readFile(await first("samples", /Sol_Eng.*\.pdf$/)),
  ]);
  const t0 = Date.now();
  const [qp, sol] = await Promise.all([extractText(new Uint8Array(qpBytes)), extractText(new Uint8Array(solBytes))]);
  const qpDoc = buildDoc(qp);
  const solDoc = buildDoc(sol);
  const qs = questionLayout(qpDoc);
  const ss = solutionLayout(solDoc);
  console.log(`text layers: qp=${hasTextLayer(qp)} sol=${hasTextLayer(sol)} | declared total: ${declaredTotal(qp.fullText)}`);
  console.log(`qp: ${qpDoc.columns} column(s), bounds ${JSON.stringify(qpDoc.colBounds.map((b) => [Math.round(b.x0), Math.round(b.x1)]))}, ${qs.length} questions`);
  console.log(`sol: ${solDoc.columns} column(s), ${ss.length} questions, answers ${ss.filter((s) => s.answer).length}, topics ${ss.filter((s) => s.topic).length}`);
  console.log(`layout in ${Date.now() - t0}ms`);
  const key = ss.map((s) => `${s.number}${s.answer ?? "?"}`).join(" ");
  console.log("answer key:", key);
  const topics = new Map<string, number>();
  for (const s of ss) topics.set(s.topic ?? "null", (topics.get(s.topic ?? "null") ?? 0) + 1);
  console.log("topics:", [...topics.entries()].map(([t, n]) => `${t}=${n}`).join(", "));
  const multiQ = qs.filter((q) => q.crops.length > 1).map((q) => q.number);
  const multiS = ss.filter((s) => s.crops.length > 1).map((s) => s.number);
  console.log("question crops in 2+ pieces:", multiQ.join(",") || "none", "| solution crops in 2+ pieces:", multiS.join(",") || "none");
  const bad = qs.filter((q) => !q.body || Object.values(q.options).some((o) => !o)).map((q) => q.number);
  console.log("questions with empty body/option:", bad.join(",") || "none");

  await mkdir(outDir, { recursive: true });
  const qr = new PageRenderer(new Uint8Array(qpBytes));
  const sr = new PageRenderer(new Uint8Array(solBytes));
  for (const n of wanted) {
    const q = qs.find((x) => x.number === n);
    const s = ss.find((x) => x.number === n);
    console.log(`\n=== Q${n}`);
    if (q) {
      console.log("body:", JSON.stringify(q.body));
      console.log("options:", JSON.stringify(q.options));
      console.log("qp crops:", JSON.stringify(q.crops.map((c) => ({ p: c.page, x: [Math.round(c.x0), Math.round(c.x1)], y: [Math.round(c.y0), Math.round(c.y1)] }))));
      for (let i = 0; i < q.crops.length; i++) {
        const img = await qr.crop(q.crops[i]);
        await writeFile(path.join(outDir, `q${n}-question-${i + 1}.webp`), img.bytes);
      }
    } else console.log("no question entry");
    if (s) {
      console.log(`answer: ${s.answer} | subject: ${s.subject} | topic: ${s.topic} | source: ${s.source} | sol page: ${s.ansPage}`);
      console.log("sol crops:", JSON.stringify(s.crops.map((c) => ({ p: c.page, x: [Math.round(c.x0), Math.round(c.x1)], y: [Math.round(c.y0), Math.round(c.y1)] }))));
      for (let i = 0; i < s.crops.length; i++) {
        const img = await sr.crop(s.crops[i]);
        await writeFile(path.join(outDir, `q${n}-solution-${i + 1}.webp`), img.bytes);
        console.log(`  solution crop ${i + 1}: ${img.width}x${img.height} ${(img.bytes.length / 1024).toFixed(0)}KB`);
      }
    } else console.log("no solution entry");
  }
  await qr.close();
  await sr.close();
  console.log(`\ndone in ${Date.now() - t0}ms -> ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
