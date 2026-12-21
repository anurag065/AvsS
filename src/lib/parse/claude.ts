// The only place the app talks to Claude. Called once per batch of a NEW paper, never during a test.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { ParsedBatchSchema, type ParsedQuestion } from "./schema";

export const CLAUDE_MODEL = "claude-sonnet-5-6";

// Stable across batches so the system prompt can be cached.
const SYSTEM_PROMPT = `You are a transcription engine for UPSC prelims practice-test PDFs (coaching institutes such as Forum IAS, Vision IAS, Vajiram & Ravi). Your only job is to copy printed text into JSON fields exactly as it appears.

Rules
- Copy exactly as printed. Never paraphrase, summarise, shorten, correct, complete, translate or add anything. Keep the printed spelling, punctuation, capitalisation and numbering.
- If something is not printed for a question, that field is null. Never invent a value.
- Ignore page headers, page footers, page numbers, the institute's address and contact footer, watermarks, and the confidence line "100% 75% 50% 0%" printed under each question.
- English only. If a page is bilingual, copy only the English text and skip the Hindi entirely.
- Keep paragraph breaks as newlines. Keep statement numbering as printed ("1.", "2.", "Statement 1:", "Assertion (A):").
- Match-the-list and other typeset tables become GitHub-flavoured Markdown tables with the printed column headers; cell text is copied as printed.
- Transcribe typeset text only. Text that sits inside a picture, scanned page, photo, screenshot, map, diagram or flowchart is never transcribed; those images are cut out of the page by other code and shown separately. Where such an image appears, simply continue with the next typeset text (a heading like "Knowledge Base:" printed above an image is still typeset text and is kept).

Fields
- number: the printed question number.
- body: the question stem, including its statements, lists or tables and the closing instruction line (e.g. "Select the correct answer using the code given below:"). Do not include the options.
- options: the text of a), b), c), d) without the letters. A missing option is null.
- correct_option: the letter on the "Ans)" (or "Answer") line, lower-case. Null if there is no answer line.
- explanation: the whole "Exp)" block word for word, from the first word after "Exp)" to the end of the explanation, including any "Knowledge Base" section and any statement-by-statement analysis. Stop before the Source / Subject / Topic lines. Null if there is no explanation.
- source: the exam-origin line when the paper prints one, e.g. "UPSC CSE Pre 2018" from "Source: UPSC CSE Pre 2018". Null otherwise.
- sources: the reference lines printed after the explanation ("Source:)" lines, URLs, book chapters, page numbers), copied as printed and joined with newlines. Null if none.
- subject: the value printed after "Subject:)" (or "Subject:"). Null if absent.
- topic: the value printed after "Topic:)" (or "Topic:"). Null if absent.
- sol_page: the page number of the solutions PDF on which this question's "Ans)" line is printed, using the page numbering given in the request.`;

export type TranscribeInput = {
  numbers: number[]; // question numbers expected in this batch, in order
  solutionsPdf: Uint8Array; // the pages of the solutions PDF covering these questions
  solutionsFirstPage: number; // original page number of the first page in solutionsPdf
  questionPdf?: Uint8Array; // the pages of the question paper, only when the solutions PDF lacks question text
};

export type TranscribeResult = {
  questions: ParsedQuestion[];
  usage: { input: number; output: number; cacheRead: number };
  attempts: number;
};

let callCount = 0;
export function claudeCallCount() {
  return callCount;
}

function userText(input: TranscribeInput): string {
  const list = input.numbers.join(", ");
  const first = input.numbers[0];
  const last = input.numbers[input.numbers.length - 1];
  const docs = input.questionPdf
    ? `Two documents are attached: first the solutions pages, then the question-paper pages. Take the question text and options from the question paper and the answer, explanation and tags from the solutions.`
    : `One document is attached: the solutions pages. They print each question in full, then the answer, explanation and tags.`;
  return `${docs}
The first page of the attached solutions document is page ${input.solutionsFirstPage} of the solutions PDF; number sol_page accordingly.

Transcribe questions ${first} to ${last} (numbers: ${list}). Return every listed number exactly once, in ascending order, and nothing else. If a listed question is not present in the attached pages, return it with body "" and every other field null.`;
}

export async function transcribeBatch(input: TranscribeInput): Promise<TranscribeResult> {
  const client = new Anthropic();
  const usage = { input: 0, output: 0, cacheRead: 0 };
  let lastError = "";

  for (let attempt = 1; attempt <= 2; attempt++) {
    callCount += 1;
    const content: Anthropic.ContentBlockParam[] = [
      {
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: Buffer.from(input.solutionsPdf).toString("base64") },
        title: "Solutions pages",
      },
    ];
    if (input.questionPdf) {
      content.push({
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: Buffer.from(input.questionPdf).toString("base64") },
        title: "Question paper pages",
      });
    }
    content.push({ type: "text", text: userText(input) });

    const stream = client.messages.stream({
      model: CLAUDE_MODEL,
      max_tokens: 32000,
      system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content }],
      output_config: { format: zodOutputFormat(ParsedBatchSchema), effort: "high" },
    });
    const message = await stream.finalMessage();
    usage.input += message.usage.input_tokens;
    usage.output += message.usage.output_tokens;
    usage.cacheRead += message.usage.cache_read_input_tokens ?? 0;

    if (message.stop_reason === "refusal") {
      lastError = "Claude declined the request";
      continue;
    }
    if (message.stop_reason === "max_tokens") {
      lastError = "The batch was too long for one response";
      continue;
    }
    let parsed = message.parsed_output;
    if (!parsed) {
      // Fall back to parsing the text ourselves; the schema is still enforced by Zod.
      const text = message.content.find((b) => b.type === "text")?.text ?? "";
      const result = ParsedBatchSchema.safeParse(JSON.parse(text));
      if (result.success) parsed = result.data;
      else lastError = `Output did not match the schema: ${result.error.issues[0]?.message ?? "unknown"}`;
    }
    if (parsed) return { questions: parsed.questions, usage, attempts: attempt };
  }
  throw new Error(lastError || "Transcription failed");
}
