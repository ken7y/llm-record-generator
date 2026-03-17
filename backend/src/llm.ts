import OpenAI from "openai";
import { z } from "zod";
import { jsonrepair } from "jsonrepair";
import { RecordFieldsSchema, type RecordFields } from "./validators.js";
import { env } from "./env.js";

const LLMResponseSchema = z.array(RecordFieldsSchema).min(1).max(50);

const SYSTEM_PROMPT =
  'You are a helpful assistant. Respond ONLY with a JSON array of objects, each with a "title" (string) ' +
  'and "description" (string) field. No markdown, no extra text, just the raw JSON array.';

const client = new OpenAI({
  baseURL: env.OPENAI_BASE_URL,
  apiKey: env.OPENAI_API_KEY,
  timeout: 180_000,
  maxRetries: 1,
});

export async function queryLLM(prompt: string): Promise<RecordFields[]> {
  const completion = await client.chat.completions.create({
    model: env.OPENAI_MODEL,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: prompt },
    ],
    // https://api-docs.deepseek.com/quick_start/parameter_settings
    temperature: 1.0,
  });

  const usage = completion.usage;
  if (usage) {
    console.log(
      `Token usage — input: ${usage.prompt_tokens}, output: ${usage.completion_tokens}, total: ${usage.total_tokens}`,
    );
  }

  const content = completion.choices[0]?.message?.content;
  if (!content) throw new Error("Empty response from LLM");

  try {
    return LLMResponseSchema.parse(JSON.parse(jsonrepair(content)));
  } catch (e) {
    console.error("LLM parse failed", {
      error: e instanceof Error ? e.message : String(e),
      preview: content.slice(0, 200),
    });
    throw new Error("Failed to parse LLM response into valid records");
  }
}
