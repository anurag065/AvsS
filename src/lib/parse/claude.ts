// The only place the app talks to Claude: a positions-only fallback, off unless PARSER_FALLBACK=claude.
// It is used when a PDF has no text layer or the code finds fewer questions than the paper declares.
// Claude sees page images and returns question numbers with page and y positions. Never text.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { LocateResultSchema, type LocatedQuestion } from "./schema";

export const CLAUDE_MODEL = "claude-sonnet-5-6";

// USD per million tokens. Override with PARSER_FALLBACK_PRICE_IN / _OUT when the rate card changes.
const PRICE_IN = Number(process.env.PARSER_FALLBACK_PRICE_IN ?? 2);
const PRICE_OUT = Number(process.env.PARSER_FALLBACK_PRICE_OUT ?? 10);

export function fallbackEnabled(): boolean {
  return process.env.PARSER_FALLBACK === "claude";
}

let callCount = 0;
export function claudeCallCount() {
  return callCount;
}

export type FallbackLog = {
  at: string;
  reason: string;
  document: "question-paper" | "solutions";
  pages: string; // e.g. "1-11"
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  questions: number; // how many positions came back
};

export type PageImage = { page: number; jpeg: Buffer; width: number; height: number; pointsWidth: number; pointsHeight: number };

const SYSTEM_PROMPT = `You locate blocks on pages of UPSC prelims practice-test PDFs. You never transcribe or write any text.

You receive page images, each labelled with its page number and its size in PDF points. Report, for every question number you can see, the vertical extent of its block as y_top and y_bottom in PDF points measured from the top of the page (0 = top edge; the page height is given), with the page number and, when the page has two text columns, the column index (0 = left, 1 = right; null for a single column). A block that continues on another column or page is reported as several spans in reading order.

- In a question paper, a question's block runs from its "Q.n)" marker to just above the "100% 75% 50% 0%" confidence line (or to just above the next marker).
- In a solutions document, a question's block runs from its "Ans)" line to just above the next "Q.n)" marker, excluding the page header and footer.

Return only numbers and coordinates. Do not return any words from the pages.`;

export async function locateQuestions(input: {
  document: "question-paper" | "solutions";
  pages: PageImage[];
  reason: string;
  expectedTotal: number | null;
}): Promise<{ questions: LocatedQuestion[]; log: FallbackLog }> {
  const client = new Anthropic();
  const content: Anthropic.ContentBlockParam[] = [];
  for (const p of input.pages) {
    content.push({ type: "text", text: `Page ${p.page} (${Math.round(p.pointsWidth)} x ${Math.round(p.pointsHeight)} points):` });
    content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: p.jpeg.toString("base64") } });
  }
  const first = input.pages[0]?.page ?? 1;
  const last = input.pages[input.pages.length - 1]?.page ?? first;
  content.push({
    type: "text",
    text: `Document: ${input.document}. Pages ${first} to ${last} are attached.${
      input.expectedTotal ? ` The paper declares ${input.expectedTotal} questions in total.` : ""
    } Report the position of every question block visible on these pages.`,
  });

  callCount += 1;
  const stream = client.messages.stream({
    model: CLAUDE_MODEL,
    max_tokens: 16000,
    system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content }],
    output_config: { format: zodOutputFormat(LocateResultSchema) },
  });
  const message = await stream.finalMessage();
  const inputTokens = message.usage.input_tokens + (message.usage.cache_read_input_tokens ?? 0) + (message.usage.cache_creation_input_tokens ?? 0);
  const outputTokens = message.usage.output_tokens;
  const costUsd = Math.round(((inputTokens * PRICE_IN + outputTokens * PRICE_OUT) / 1_000_000) * 10000) / 10000;

  let questions: LocatedQuestion[] = [];
  if (message.stop_reason !== "refusal") {
    const parsed = message.parsed_output ?? LocateResultSchema.safeParse(JSON.parse(message.content.find((b) => b.type === "text")?.text ?? "{}")).data;
    questions = parsed?.questions ?? [];
  }
  const log: FallbackLog = {
    at: new Date().toISOString(),
    reason: input.reason,
    document: input.document,
    pages: `${first}-${last}`,
    model: CLAUDE_MODEL,
    inputTokens,
    outputTokens,
    costUsd,
    questions: questions.length,
  };
  console.info("parser-fallback", JSON.stringify(log));
  return { questions, log };
}
