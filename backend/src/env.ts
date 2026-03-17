import { z } from "zod";
import "dotenv/config";

const DbEnvSchema = z.object({
  DATABASE_URL: z.string().default("data/sqlite.db"),
});

const AppEnvSchema = DbEnvSchema.extend({
  PORT: z.coerce.number().int().positive().default(3001),
  OPENAI_API_KEY: z.string().min(1, "OPENAI_API_KEY is required"),
  OPENAI_BASE_URL: z.string().default("https://api.deepseek.com"),
  OPENAI_MODEL: z.string().default("deepseek-chat"),
});

export const dbEnv = DbEnvSchema.parse(process.env);
export const env = AppEnvSchema.parse(process.env);
