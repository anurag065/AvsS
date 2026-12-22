import { z } from "zod";

// The only thing Claude may ever return about a paper: where things are. Never text.
const SpanSchema = z.object({
  page: z.number().int().min(1), // page number as labelled in the request
  y_top: z.number(), // PDF points from the top of the page
  y_bottom: z.number(),
  column: z.number().int().min(0).max(1).nullable(), // 0 = left, 1 = right, null = single column
});

export const LocatedQuestionSchema = z.object({
  number: z.number().int().min(1),
  spans: z.array(SpanSchema), // the block for this question in the attached document, in reading order
});

export const LocateResultSchema = z.object({
  questions: z.array(LocatedQuestionSchema),
});

export type LocatedSpan = z.infer<typeof SpanSchema>;
export type LocatedQuestion = z.infer<typeof LocatedQuestionSchema>;
export type LocateResult = z.infer<typeof LocateResultSchema>;
