import { z } from "zod";

export const OptionsSchema = z.object({
  a: z.string().nullable(),
  b: z.string().nullable(),
  c: z.string().nullable(),
  d: z.string().nullable(),
});

export const ParsedQuestionSchema = z.object({
  number: z.number().int(),
  body: z.string(),
  options: OptionsSchema,
  correct_option: z.enum(["a", "b", "c", "d"]).nullable(),
  explanation: z.string().nullable(),
  subject: z.string().nullable(),
  topic: z.string().nullable(),
  source: z.string().nullable(),
  sources: z.string().nullable(),
  sol_page: z.number().int().nullable(),
});

export const ParsedBatchSchema = z.object({
  questions: z.array(ParsedQuestionSchema),
});

export type ParsedQuestion = z.infer<typeof ParsedQuestionSchema>;
export type ParsedBatch = z.infer<typeof ParsedBatchSchema>;
