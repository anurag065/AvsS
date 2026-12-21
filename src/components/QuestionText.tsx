import type { ReactNode } from "react";

// Renders transcribed question text. The transcription keeps paragraph breaks as newlines and
// typeset tables as GitHub-flavoured Markdown tables; nothing else is interpreted, so the text
// stays exactly as printed in the PDF.

type Block = { kind: "table"; rows: string[][] } | { kind: "text"; lines: string[] };

function splitBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let table: string[][] | null = null;
  let para: string[] | null = null;
  const flushPara = () => {
    if (para?.length) blocks.push({ kind: "text", lines: para });
    para = null;
  };
  const flushTable = () => {
    if (table?.length) blocks.push({ kind: "table", rows: table });
    table = null;
  };
  for (const raw of text.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    const isRow = line.startsWith("|") && line.endsWith("|") && line.length > 1;
    if (isRow) {
      flushPara();
      const cells = line.slice(1, -1).split("|").map((c) => c.trim());
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue; // the header separator row
      (table ??= []).push(cells);
      continue;
    }
    flushTable();
    if (!line) {
      flushPara();
      continue;
    }
    (para ??= []).push(raw.trimEnd());
  }
  flushPara();
  flushTable();
  return blocks;
}

// **bold** is the only inline mark the transcription may carry.
function inline(s: string): ReactNode[] {
  const parts = s.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) =>
    p.startsWith("**") && p.endsWith("**") && p.length > 4 ? <strong key={i}>{p.slice(2, -2)}</strong> : p,
  );
}

export function QuestionText({ text, className = "" }: { text: string; className?: string }) {
  const blocks = splitBlocks(text);
  return (
    <div className={`flex flex-col gap-3 ${className}`}>
      {blocks.map((b, i) =>
        b.kind === "table" ? (
          <div key={i} className="overflow-x-auto">
            <table className="min-w-[320px] border-separate border-spacing-0 text-[15px]">
              <thead>
                <tr>
                  {b.rows[0].map((c, j) => (
                    <th key={j} scope="col" className="border-b-2 border-line bg-ground px-3 py-2 text-left font-semibold">
                      {inline(c)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.rows.slice(1).map((r, k) => (
                  <tr key={k}>
                    {r.map((c, j) => (
                      <td key={j} className="border-b border-line-soft px-3 py-2 align-top">
                        {inline(c)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p key={i} className="whitespace-pre-line leading-relaxed">
            {b.lines.map((l, j) => (
              <span key={j}>
                {j > 0 ? "\n" : null}
                {inline(l)}
              </span>
            ))}
          </p>
        ),
      )}
    </div>
  );
}
