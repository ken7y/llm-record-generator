import { describe, it, expect, beforeEach, mock, spyOn } from "bun:test";
import { createApp } from "../app.js";
import { createTestDb } from "./helpers.js";

const MOCK_RECORDS = [
  { title: "Strategy A", description: "Description A" },
  { title: "Strategy B", description: "Description B" },
];

// Helpers to replace supertest — app.fetch() works in-process with no server binding.
function get(app: ReturnType<typeof createApp>, path: string) {
  return app.fetch(new Request(`http://localhost${path}`));
}

function post(app: ReturnType<typeof createApp>, path: string, body: unknown) {
  return app.fetch(new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

function put(app: ReturnType<typeof createApp>, path: string, body: unknown) {
  return app.fetch(new Request(`http://localhost${path}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

function del(app: ReturnType<typeof createApp>, path: string) {
  return app.fetch(new Request(`http://localhost${path}`, { method: "DELETE" }));
}

describe("API routes", () => {
  let app: ReturnType<typeof createApp>;
  const mockLLM = mock();

  beforeEach(() => {
    mockLLM.mockReset();
    mockLLM.mockResolvedValue(MOCK_RECORDS);
    spyOn(console, "error").mockImplementation(() => {});
    app = createApp(createTestDb(), mockLLM);
  });

  describe("GET /api/prompts", () => {
    it("returns an empty array when no prompts exist", async () => {
      const res = await get(app, "/api/prompts");
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual([]);
    });

    it("returns prompts newest-first after creating some", async () => {
      await post(app, "/api/prompts", { text: "first" });
      await post(app, "/api/prompts", { text: "second" });

      const res = await get(app, "/api/prompts");
      const body = await res.json() as { text: string }[];
      expect(res.status).toBe(200);
      expect(body).toHaveLength(2);
      // createdAt is a string timestamp sorted descending, so the later insert comes first
      expect(body[0].text).toBe("second");
      expect(body[1].text).toBe("first");
    });
  });

  describe("POST /api/prompts", () => {
    it("creates a prompt and returns 201 with LLM-generated records", async () => {
      const res = await post(app, "/api/prompts", { text: "Give me tax strategies" });
      const body = await res.json() as { prompt: { text: string }; records: { title: string; description: string }[] };

      expect(res.status).toBe(201);
      expect(body.prompt.text).toBe("Give me tax strategies");
      expect(body.records).toEqual([
        expect.objectContaining({ title: "Strategy A", description: "Description A" }),
        expect.objectContaining({ title: "Strategy B", description: "Description B" }),
      ]);
    });

    it("returns 422 when text is missing", async () => {
      const res = await post(app, "/api/prompts", {});
      const body = await res.json() as { error: { code: string } };
      expect(res.status).toBe(422);
      expect(body.error.code).toBe("VALIDATION_ERROR");
    });

    it("returns 422 when text is empty", async () => {
      const res = await post(app, "/api/prompts", { text: "   " });
      const body = await res.json() as { error: { code: string } };
      expect(res.status).toBe(422);
      expect(body.error.code).toBe("VALIDATION_ERROR");
    });

    it("returns 422 when unknown fields are present", async () => {
      const res = await post(app, "/api/prompts", { text: "valid", extra: "should be rejected" });
      const body = await res.json() as { error: { code: string } };
      expect(res.status).toBe(422);
      expect(body.error.code).toBe("VALIDATION_ERROR");
    });

    it("returns 500 and leaves DB empty when the LLM throws", async () => {
      mockLLM.mockRejectedValueOnce(new Error("API timeout"));

      const res = await post(app, "/api/prompts", { text: "some prompt" });
      const body = await res.json() as { error: { code: string } };
      expect(res.status).toBe(500);
      expect(body.error.code).toBe("INTERNAL_ERROR");

      // No orphan prompt should exist after a failed LLM call — transaction must have rolled back
      const promptsRes = await get(app, "/api/prompts");
      expect(await promptsRes.json()).toEqual([]);
    });
  });

  describe("PUT /api/prompts/:id/rerun", () => {
    it("updates prompt text and replaces records", async () => {
      const created = await (await post(app, "/api/prompts", { text: "original" })).json() as { prompt: { id: number } };

      mockLLM.mockResolvedValueOnce([
        { title: "New A", description: "New desc A" },
      ]);

      const res = await put(app, `/api/prompts/${created.prompt.id}/rerun`, { text: "updated prompt" });
      const body = await res.json() as { prompt: { text: string }; records: { title: string; description: string }[] };

      expect(res.status).toBe(200);
      expect(body.prompt.text).toBe("updated prompt");
      expect(body.records).toEqual([
        expect.objectContaining({ title: "New A", description: "New desc A" }),
      ]);

      const recordsRes = await get(app, `/api/prompts/${created.prompt.id}/records`);
      expect(await recordsRes.json()).toEqual([
        expect.objectContaining({ title: "New A", description: "New desc A" }),
      ]);
    });

    it("leaves existing records untouched when the LLM throws", async () => {
      const created = await (await post(app, "/api/prompts", { text: "original" })).json() as { prompt: { id: number } };

      mockLLM.mockRejectedValueOnce(new Error("LLM down"));

      const rerunRes = await put(app, `/api/prompts/${created.prompt.id}/rerun`, { text: "new text" });
      const rerunBody = await rerunRes.json() as { error: { code: string } };
      expect(rerunRes.status).toBe(500);
      expect(rerunBody.error.code).toBe("INTERNAL_ERROR");

      // Transaction rolled back — original prompt text and records must be unchanged
      const recordsRes = await get(app, `/api/prompts/${created.prompt.id}/records`);
      expect(await recordsRes.json()).toEqual([
        expect.objectContaining({ title: "Strategy A", description: "Description A" }),
        expect.objectContaining({ title: "Strategy B", description: "Description B" }),
      ]);

      const promptsRes = await get(app, "/api/prompts");
      const promptsBody = await promptsRes.json() as { text: string }[];
      expect(promptsBody[0].text).toBe("original");
    });

    it("returns 422 when text is missing", async () => {
      const res = await put(app, "/api/prompts/9999/rerun", {});
      const body = await res.json() as { error: { code: string } };
      expect(res.status).toBe(422);
      expect(body.error.code).toBe("VALIDATION_ERROR");
    });

    it("returns 422 when text is empty", async () => {
      const res = await put(app, "/api/prompts/9999/rerun", { text: "   " });
      const body = await res.json() as { error: { code: string } };
      expect(res.status).toBe(422);
      expect(body.error.code).toBe("VALIDATION_ERROR");
    });

    it("returns 404 for a non-existent prompt", async () => {
      const res = await put(app, "/api/prompts/9999/rerun", { text: "anything" });
      const body = await res.json() as { error: { code: string } };
      expect(res.status).toBe(404);
      expect(body.error.code).toBe("NOT_FOUND");
    });

    it("returns 400 for an invalid id", async () => {
      const res = await put(app, "/api/prompts/abc/rerun", { text: "anything" });
      const body = await res.json() as { error: { code: string } };
      expect(res.status).toBe(400);
      expect(body.error.code).toBe("INVALID_ID");
    });
  });

  describe("GET /api/prompts/:id/records", () => {
    it("returns records in insertion order", async () => {
      const created = await (await post(app, "/api/prompts", { text: "prompt" })).json() as { prompt: { id: number } };

      const res = await get(app, `/api/prompts/${created.prompt.id}/records`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual([
        expect.objectContaining({ title: "Strategy A", description: "Description A" }),
        expect.objectContaining({ title: "Strategy B", description: "Description B" }),
      ]);
    });

    it("returns 404 for a non-existent prompt", async () => {
      const res = await get(app, "/api/prompts/9999/records");
      const body = await res.json() as { error: { code: string } };
      expect(res.status).toBe(404);
      expect(body.error.code).toBe("NOT_FOUND");
    });

    it("returns an empty array for a prompt that has no records", async () => {
      const created = await (await post(app, "/api/prompts", { text: "prompt" })).json() as { prompt: { id: number }; records: { id: number }[] };

      for (const record of created.records) {
        await del(app, `/api/records/${record.id}`);
      }

      const res = await get(app, `/api/prompts/${created.prompt.id}/records`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual([]);
    });
  });

  describe("DELETE /api/prompts/:id", () => {
    it("deletes the prompt and cascades to its records", async () => {
      const created = await (await post(app, "/api/prompts", { text: "to delete" })).json() as { prompt: { id: number } };

      const deleteRes = await del(app, `/api/prompts/${created.prompt.id}`);
      const deleteBody = await deleteRes.json() as { success: boolean };
      expect(deleteRes.status).toBe(200);
      expect(deleteBody.success).toBe(true);

      const promptsRes = await get(app, "/api/prompts");
      expect(await promptsRes.json()).toEqual([]);

      const recordsRes = await get(app, `/api/prompts/${created.prompt.id}/records`);
      const recordsBody = await recordsRes.json() as { error: { code: string } };
      expect(recordsRes.status).toBe(404);
      expect(recordsBody.error.code).toBe("NOT_FOUND");
    });

    it("returns 404 for a non-existent prompt", async () => {
      const res = await del(app, "/api/prompts/9999");
      const body = await res.json() as { error: { code: string } };
      expect(res.status).toBe(404);
      expect(body.error.code).toBe("NOT_FOUND");
    });
  });

  describe("PUT /api/records/:id", () => {
    it("updates a record's title and description without affecting other records", async () => {
      const created = await (await post(app, "/api/prompts", { text: "prompt" })).json() as { prompt: { id: number }; records: { id: number }[] };
      const [first, second] = created.records;

      const res = await put(app, `/api/records/${first.id}`, { title: "Updated Title", description: "Updated desc" });
      const body = await res.json() as { title: string; description: string };
      expect(res.status).toBe(200);
      expect(body.title).toBe("Updated Title");
      expect(body.description).toBe("Updated desc");

      const recordsRes = await get(app, `/api/prompts/${created.prompt.id}/records`);
      const recordsBody = await recordsRes.json() as { id: number; title: string; description: string }[];
      expect(recordsBody[1].id).toBe(second.id);
      expect(recordsBody[1].title).toBe("Strategy B");
      expect(recordsBody[1].description).toBe("Description B");
    });

    it("returns 422 when fields are missing", async () => {
      const created = await (await post(app, "/api/prompts", { text: "prompt" })).json() as { records: { id: number }[] };

      const res = await put(app, `/api/records/${created.records[0].id}`, { title: "Only title" });
      const body = await res.json() as { error: { code: string } };
      expect(res.status).toBe(422);
      expect(body.error.code).toBe("VALIDATION_ERROR");
    });

    it("returns 404 for a non-existent record", async () => {
      const res = await put(app, "/api/records/9999", { title: "x", description: "y" });
      const body = await res.json() as { error: { code: string } };
      expect(res.status).toBe(404);
      expect(body.error.code).toBe("NOT_FOUND");
    });

    it("returns 400 for non-numeric id", async () => {
      const res = await put(app, "/api/records/abc", { title: "x", description: "y" });
      const body = await res.json() as { error: { code: string } };
      expect(res.status).toBe(400);
      expect(body.error.code).toBe("INVALID_ID");
    });

    it("returns 400 for zero id", async () => {
      const res = await put(app, "/api/records/0", { title: "x", description: "y" });
      const body = await res.json() as { error: { code: string } };
      expect(res.status).toBe(400);
      expect(body.error.code).toBe("INVALID_ID");
    });

    it("returns 400 for negative id", async () => {
      const res = await put(app, "/api/records/-1", { title: "x", description: "y" });
      const body = await res.json() as { error: { code: string } };
      expect(res.status).toBe(400);
      expect(body.error.code).toBe("INVALID_ID");
    });
  });

  describe("DELETE /api/records/:id", () => {
    it("deletes a single record without affecting others", async () => {
      const created = await (await post(app, "/api/prompts", { text: "prompt" })).json() as { prompt: { id: number }; records: { id: number }[] };
      const [first, second] = created.records;

      const deleteRes = await del(app, `/api/records/${first.id}`);
      expect(deleteRes.status).toBe(200);

      const recordsRes = await get(app, `/api/prompts/${created.prompt.id}/records`);
      expect(await recordsRes.json()).toEqual([
        expect.objectContaining({ id: second.id, title: "Strategy B", description: "Description B" }),
      ]);
    });

    it("returns 404 for a non-existent record", async () => {
      const res = await del(app, "/api/records/9999");
      const body = await res.json() as { error: { code: string } };
      expect(res.status).toBe(404);
      expect(body.error.code).toBe("NOT_FOUND");
    });
  });
});
