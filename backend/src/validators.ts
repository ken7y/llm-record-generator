import { z } from "zod";

const trimmedString = (max: number) => z.string().trim().min(1).max(max);

export const RecordFieldsSchema = z.object({
  title: trimmedString(200),
  description: trimmedString(5000),
}).strict();

export const PromptFieldsSchema = z.object({
  text: trimmedString(4000),
}).strict();

export const IdParamSchema = z
  .string()
  .regex(/^[1-9]\d*$/, "Invalid id")
  .transform(Number);

// Convenience type inferred from the schema — used for function signatures
// (e.g. queryLLM return type, LLMFn) while the schema itself handles runtime validation.
export type RecordFields = z.infer<typeof RecordFieldsSchema>;
