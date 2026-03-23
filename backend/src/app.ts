// app.ts is separate from index.ts so tests can call createApp(testDb, mockLLM)
// without starting a real server or touching sqlite.db. app.fetch() works in-process.
import { Hono } from "hono";
import type { Context } from "hono";
import { cors } from "hono/cors";
import { eq, asc, desc, sql } from "drizzle-orm";
import { prompts, records } from "./schema.js";
import type { ZodError } from "zod";
import {
  PromptFieldsSchema,
  RecordFieldsSchema,
  IdParamSchema,
  type RecordFields,
} from "./validators.js";
import type { AppDb } from "./db.js";

type LLMFn = (prompt: string) => Promise<RecordFields[]>;

function validationError(c: Context, error: ZodError) {
  return c.json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Invalid request body",
      details: error.issues.map((i) => ({ path: i.path, message: i.message })),
    },
  }, 422);
}

function parseId(param: string): number | null {
  const result = IdParamSchema.safeParse(param);
  if (!result.success) return null;
  return result.data;
}

export function createApp(db: AppDb, llm: LLMFn) {
  const app = new Hono();

  app.use(cors());

  // GET /api/prompts - List all prompts (newest first)
  app.get("/api/prompts", async (c) => {
    // Secondary sort by id DESC ensures deterministic ordering when two prompts share the same createdAt timestamp.
    const allPrompts = await db.select().from(prompts).orderBy(desc(prompts.createdAt), desc(prompts.id));
    return c.json(allPrompts);
  });

  // POST /api/prompts - Create new prompt, query LLM, save records
  app.post("/api/prompts", async (c) => {
    const body = await c.req.json();
    const result = PromptFieldsSchema.safeParse(body);
    if (!result.success) {
      return validationError(c, result.error);
    }

    const { text } = result.data;

    // Call LLM first — if it fails, nothing is written to DB
    const llmRecords = await llm(text);

    // Insert prompt + records atomically so a partial failure leaves no orphans.
    // Inside db.transaction() drizzle uses bun:sqlite's synchronous API,
    // so .returning() returns a query builder — not the results. You must call
    // .get() (first row) or .all() (all rows) to actually execute the query.
    const { prompt, inserted } = db.transaction((tx) => {
      const prompt = tx.insert(prompts).values({ text }).returning().get();
      const inserted = tx
        .insert(records)
        .values(llmRecords.map((r) => ({ ...r, promptId: prompt.id })))
        .returning()
        .all();
      return { prompt, inserted };
    });

    return c.json({ prompt, records: inserted }, 201);
  });

  // PUT /api/prompts/:id/rerun - Edit prompt text, delete old records, regenerate
  app.put("/api/prompts/:id/rerun", async (c) => {
    const id = parseId(c.req.param("id"));
    if (id === null) {
      return c.json({ error: { code: "INVALID_ID", message: "Invalid id" } }, 400);
    }

    const body = await c.req.json();
    const result = PromptFieldsSchema.safeParse(body);
    if (!result.success) {
      return validationError(c, result.error);
    }

    const { text } = result.data;

    // Check prompt exists before calling LLM — avoids mutating DB then failing.
    // .get() is the sync drizzle API for fetching a single row; returns undefined if not found.
    const existing = db.select({ id: prompts.id }).from(prompts).where(eq(prompts.id, id)).get();
    if (!existing) {
      return c.json({ error: { code: "NOT_FOUND", message: "Prompt not found" } }, 404);
    }

    // Call LLM first — if it fails, existing records are untouched
    const llmRecords = await llm(text);

    // Atomically: update prompt text, delete old records, insert new records.
    const { updated, inserted } = db.transaction((tx) => {
      const updated = tx
        .update(prompts)
        .set({ text, updatedAt: sql`CURRENT_TIMESTAMP` })
        .where(eq(prompts.id, id))
        .returning()
        .get();
      tx.delete(records).where(eq(records.promptId, id)).run();
      const inserted = tx
        .insert(records)
        .values(llmRecords.map((r) => ({ ...r, promptId: id })))
        .returning()
        .all();
      return { updated, inserted };
    });

    return c.json({ prompt: updated, records: inserted });
  });

  // GET /api/prompts/:id/records - Get records for a prompt in insertion order
  app.get("/api/prompts/:id/records", async (c) => {
    const promptId = parseId(c.req.param("id"));
    if (promptId === null) {
      return c.json({ error: { code: "INVALID_ID", message: "Invalid id" } }, 400);
    }

    const existing = db.select({ id: prompts.id }).from(prompts).where(eq(prompts.id, promptId)).get();
    if (!existing) {
      return c.json({ error: { code: "NOT_FOUND", message: "Prompt not found" } }, 404);
    }

    const promptRecords = await db
      .select()
      .from(records)
      .where(eq(records.promptId, promptId))
      .orderBy(asc(records.id));

    return c.json(promptRecords);
  });

  // DELETE /api/prompts/:id - Delete a prompt and its records
  app.delete("/api/prompts/:id", async (c) => {
    const id = parseId(c.req.param("id"));
    if (id === null) {
      return c.json({ error: { code: "INVALID_ID", message: "Invalid id" } }, 400);
    }

    // Records are cascade-deleted automatically (requires foreign_keys ON — see db.ts)
    const [deleted] = await db.delete(prompts).where(eq(prompts.id, id)).returning();
    if (!deleted) {
      return c.json({ error: { code: "NOT_FOUND", message: "Prompt not found" } }, 404);
    }

    return c.json({ success: true });
  });

  // PUT /api/records/:id - Update a record
  app.put("/api/records/:id", async (c) => {
    const id = parseId(c.req.param("id"));
    if (id === null) {
      return c.json({ error: { code: "INVALID_ID", message: "Invalid id" } }, 400);
    }

    const body = await c.req.json();
    const result = RecordFieldsSchema.safeParse(body);
    if (!result.success) {
      return validationError(c, result.error);
    }

    const { title, description } = result.data;

    const [updated] = await db
      .update(records)
      .set({ title, description, updatedAt: sql`CURRENT_TIMESTAMP` })
      .where(eq(records.id, id))
      .returning();

    if (!updated) {
      return c.json({ error: { code: "NOT_FOUND", message: "Record not found" } }, 404);
    }

    return c.json(updated);
  });

  // DELETE /api/records/:id - Delete a record
  app.delete("/api/records/:id", async (c) => {
    const id = parseId(c.req.param("id"));
    if (id === null) {
      return c.json({ error: { code: "INVALID_ID", message: "Invalid id" } }, 400);
    }

    const [deleted] = await db.delete(records).where(eq(records.id, id)).returning();
    if (!deleted) {
      return c.json({ error: { code: "NOT_FOUND", message: "Record not found" } }, 404);
    }

    return c.json({ success: true });
  });

  // Global error handler — catches anything thrown by async route handlers.
  app.onError((err, c) => {
    if (err instanceof SyntaxError) {
      return c.json({ error: { code: "MALFORMED_JSON", message: "Malformed JSON request body" } }, 400);
    }

    console.error(err);
    return c.json({ error: { code: "INTERNAL_ERROR", message: "Internal server error" } }, 500);
  });

  return app;
}
