// Dev tool: shows what the text layer and image objects of a PDF look like page by page.
// Usage: node scripts/pdf-probe.mjs <file.pdf> [firstPage] [lastPage]
import { readFile } from "node:fs/promises";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

const [file, first = "1", last = "3"] = process.argv.slice(2);
const data = new Uint8Array(await readFile(file));
const doc = await pdfjs.getDocument({ data, isEvalSupported: false, disableFontFace: true }).promise;
console.log(`pages: ${doc.numPages}`);

function mul(a, b) {
  // a * b for 2x3 affine matrices [a b c d e f]
  return [
    a[0] * b[0] + a[1] * b[2],
    a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4],
    a[4] * b[1] + a[5] * b[3] + b[5],
  ];
}

for (let p = Number(first); p <= Math.min(Number(last), doc.numPages); p++) {
  const page = await doc.getPage(p);
  const { width, height } = page.getViewport({ scale: 1 });
  const text = await page.getTextContent();
  const items = text.items.filter((it) => "str" in it);
  const joined = items.map((it) => it.str).join(" ").replace(/\s+/g, " ");
  const markers = [...joined.matchAll(/Q\.(\d+)\)/g)].map((m) => m[1]);
  const ans = [...joined.matchAll(/Ans\)\s*([a-d])/g)].map((m) => m[1]);
  console.log(`\n--- page ${p} (${width}x${height}) items=${items.length} Q=[${markers}] Ans=[${ans}]`);
  console.log("  text:", joined.slice(0, 160));
  // Where does each Q marker sit vertically (top-left origin)?
  for (const it of items) {
    const m = it.str.match(/Q\.(\d+)\)/);
    if (m) console.log(`  Q.${m[1]} at y=${(height - it.transform[5]).toFixed(0)} x=${it.transform[4].toFixed(0)}`);
  }

  const ops = await page.getOperatorList();
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i];
    if (fn === pdfjs.OPS.save) stack.push(ctm);
    else if (fn === pdfjs.OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === pdfjs.OPS.transform) ctm = mul(args, ctm);
    else if (fn === pdfjs.OPS.paintImageXObject || fn === pdfjs.OPS.paintJpegXObject) {
      const id = args[0];
      let img = null;
      try {
        img = page.objs.has(id) ? page.objs.get(id) : page.commonObjs.has(id) ? page.commonObjs.get(id) : null;
      } catch (e) {
        img = { error: String(e) };
      }
      // unit square -> page space
      const xs = [ctm[4], ctm[0] + ctm[4], ctm[2] + ctm[4], ctm[0] + ctm[2] + ctm[4]];
      const ys = [ctm[5], ctm[1] + ctm[5], ctm[3] + ctm[5], ctm[1] + ctm[3] + ctm[5]];
      const bbox = [Math.min(...xs), height - Math.max(...ys), Math.max(...xs), height - Math.min(...ys)].map((v) => Math.round(v));
      const desc = img
        ? img.error ?? `${img.width}x${img.height} kind=${img.kind} data=${img.data ? img.data.length : "none"} bitmap=${!!img.bitmap}`
        : "not loaded";
      console.log(`  image ${id}: bbox(top-left)=${bbox.join(",")} ${desc}`);
    }
  }
}
await doc.cleanup();
