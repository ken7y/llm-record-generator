// app.ts is separate from index.ts so tests can call createApp(testDb, mockLLM)
// without starting a real server or touching sqlite.db. Supertest works in-process.
import express, { type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import type { ZodError } from "zod";
import { eq, asc, desc, sql } from "drizzle-orm";
import { prompts, records } from "./schema.js";
import {
  PromptFieldsSchema,
  RecordFieldsSchema,
  IdParamSchema,
  type RecordFields,
} from "./validators.js";
import type { AppDb } from "./db.js";

type LLMFn = (prompt: string) => Promise<RecordFields[]>;

function parseId(res: Response, param: string): number | null {
  const result = IdParamSchema.safeParse(param);
  if (!result.success) {
    res.status(400).json({ error: { code: "INVALID_ID", message: "Invalid id" } });
    return null;
  }
  return result.data;
}

function invalidBody(res: Response, error: ZodError) {
  res.status(422).json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Invalid request body",
      details: error.issues.map((i) => ({ path: i.path, message: i.message })),
    },
  });
}

export function createApp(db: AppDb, llm: LLMFn) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "32kb" }));

  // GET /api/prompts - List all prompts (newest first)
  app.get("/api/prompts", async (_req, res) => {
    // Secondary sort by id DESC ensures deterministic ordering when two prompts share the same createdAt timestamp.
    const allPrompts = await db.select().from(prompts).orderBy(desc(prompts.createdAt), desc(prompts.id));
    res.json(allPrompts);
  });

  // POST /api/prompts - Create new prompt, query LLM, save records
  app.post("/api/prompts", async (req, res) => {
    const result = PromptFieldsSchema.safeParse(req.body);
    if (!result.success) { invalidBody(res, result.error); return; }

    const { text } = result.data;

    // Call LLM first — if it fails, nothing is written to DB
    const llmRecords = await llm(text);

    // Insert prompt + records atomically so a partial failure leaves no orphans.
    // Inside db.transaction() drizzle uses better-sqlite3's synchronous API,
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

    res.status(201).json({ prompt, records: inserted });
  });

  // PUT /api/prompts/:id/rerun - Edit prompt text, delete old records, regenerate
  app.put("/api/prompts/:id/rerun", async (req, res) => {
    const id = parseId(res, req.params.id);
    if (id === null) return;

    const result = PromptFieldsSchema.safeParse(req.body);
    if (!result.success) { invalidBody(res, result.error); return; }

    const { text } = result.data;

    // Check prompt exists before calling LLM — avoids mutating DB then failing.
    // .get() is the sync drizzle API for fetching a single row; returns undefined if not found.
    const existing = db.select({ id: prompts.id }).from(prompts).where(eq(prompts.id, id)).get();
    if (!existing) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Prompt not found" } }); return; }

    // Call LLM first — if it fails, existing records are untouched
    const llmRecords = await llm(text);

    // Atomically: update prompt text, delete old records, insert new records.
    // Same sync API note as above — .get()/.all()/.run() required inside transactions.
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

    res.json({ prompt: updated, records: inserted });
  });

  // GET /api/prompts/:id/records - Get records for a prompt in insertion order
  app.get("/api/prompts/:id/records", async (req, res) => {
    const promptId = parseId(res, req.params.id);
    if (promptId === null) return;

    const existing = db.select({ id: prompts.id }).from(prompts).where(eq(prompts.id, promptId)).get();
    if (!existing) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Prompt not found" } }); return; }

    const promptRecords = await db
      .select()
      .from(records)
      .where(eq(records.promptId, promptId))
      .orderBy(asc(records.id));

    res.json(promptRecords);
  });

  // DELETE /api/prompts/:id - Delete a prompt and its records
  app.delete("/api/prompts/:id", async (req, res) => {
    const id = parseId(res, req.params.id);
    if (id === null) return;

    // Records are cascade-deleted automatically (requires foreign_keys ON — see db.ts)
    const [deleted] = await db.delete(prompts).where(eq(prompts.id, id)).returning();
    if (!deleted) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Prompt not found" } }); return; }

    res.json({ success: true });
  });

  // PUT /api/records/:id - Update a record
  app.put("/api/records/:id", async (req, res) => {
    const id = parseId(res, req.params.id);
    if (id === null) return;

    const result = RecordFieldsSchema.safeParse(req.body);
    if (!result.success) { invalidBody(res, result.error); return; }

    const { title, description } = result.data;

    const [updated] = await db
      .update(records)
      .set({ title, description, updatedAt: sql`CURRENT_TIMESTAMP` })
      .where(eq(records.id, id))
      .returning();

    if (!updated) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Record not found" } }); return; }

    res.json(updated);
  });

  // DELETE /api/records/:id - Delete a record
  app.delete("/api/records/:id", async (req, res) => {
    const id = parseId(res, req.params.id);
    if (id === null) return;

    const [deleted] = await db.delete(records).where(eq(records.id, id)).returning();
    if (!deleted) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Record not found" } }); return; }

    res.json({ success: true });
  });

  // Global error handler — catches anything thrown by async route handlers.
  // Express identifies error handlers by the 4-parameter signature, so all
  // four params are required even if _req and _next go unused.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return _next(err);

    // Malformed JSON bodies from express.json() throw a SyntaxError with a `body` property
    if (err instanceof SyntaxError && "body" in err) {
      res.status(400).json({ error: { code: "MALFORMED_JSON", message: "Malformed JSON request body" } });
      return;
    }

    console.error(err);
    res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Internal server error" } });
  });

  return app;
}
