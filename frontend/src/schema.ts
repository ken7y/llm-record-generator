import { z } from "zod";

export const RecordSchema = z.object({
  id: z.number(),
  promptId: z.number(),
  title: z.string(),
  description: z.string(),
  createdAt: z.string(),
  // updatedAt is returned by the backend but intentionally excluded — not needed on the frontend
});

export const PromptSchema = z.object({
  id: z.number(),
  text: z.string(),
  createdAt: z.string(),
  // updatedAt is returned by the backend but intentionally excluded — not needed on the frontend
});

export type RecordItem = z.infer<typeof RecordSchema>;
export type Prompt = z.infer<typeof PromptSchema>;
