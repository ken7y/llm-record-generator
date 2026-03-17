import {
  PromptSchema,
  RecordSchema,
  type RecordItem,
  type Prompt,
} from "./schema";
import { z } from "zod";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3001/api";

const CreatePromptResponseSchema = z.object({
  prompt: PromptSchema,
  records: z.array(RecordSchema),
});

async function request<T = void>(
  path: string,
  options?: {
    method?: string;
    body?: unknown;
    schema?: z.ZodType<T>;
  },
): Promise<T> {
  const { method, body, schema } = options ?? {};
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    ...(body !== undefined && {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  if (!res.ok) throw new Error(`Request failed: ${path}`);
  if (schema) return schema.parse(await res.json());
  return undefined as T;
}

export const fetchPrompts = (): Promise<Prompt[]> =>
  request("/prompts", { schema: z.array(PromptSchema) });

export const fetchRecords = (promptId: number): Promise<RecordItem[]> =>
  request(`/prompts/${promptId}/records`, { schema: z.array(RecordSchema) });

export const createPrompt = (text: string) =>
  request("/prompts", { method: "POST", body: { text }, schema: CreatePromptResponseSchema });

export const rerunPrompt = (id: number, text: string) =>
  request(`/prompts/${id}/rerun`, { method: "PUT", body: { text }, schema: CreatePromptResponseSchema });

export const deletePrompt = (id: number): Promise<void> =>
  request(`/prompts/${id}`, { method: "DELETE" });

export const updateRecord = (id: number, updates: { title: string; description: string }): Promise<RecordItem> =>
  request(`/records/${id}`, { method: "PUT", body: updates, schema: RecordSchema });

export const deleteRecord = (id: number): Promise<void> =>
  request(`/records/${id}`, { method: "DELETE" });
