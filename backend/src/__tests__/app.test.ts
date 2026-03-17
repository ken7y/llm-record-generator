import { describe, it, expect, beforeEach, vi } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { createTestDb } from "./helpers.js";

const MOCK_RECORDS = [
  { title: "Strategy A", description: "Description A" },
  { title: "Strategy B", description: "Description B" },
];

describe("API routes", () => {
  let app: ReturnType<typeof createApp>;
  const mockLLM = vi.fn();

  beforeEach(() => {
    mockLLM.mockReset();
    mockLLM.mockResolvedValue(MOCK_RECORDS);
    vi.spyOn(console, "error").mockImplementation(() => {});
    app = createApp(createTestDb(), mockLLM);
  });

  describe("GET /api/prompts", () => {
    it("returns an empty array when no prompts exist", async () => {
      const res = await request(app).get("/api/prompts");
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it("returns prompts newest-first after creating some", async () => {
      await request(app).post("/api/prompts").send({ text: "first" });
      await request(app).post("/api/prompts").send({ text: "second" });

      const res = await request(app).get("/api/prompts");
      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(2);
      // createdAt is a string timestamp sorted descending, so the later insert comes first
      expect(res.body[0].text).toBe("second");
      expect(res.body[1].text).toBe("first");
    });
  });

  describe("POST /api/prompts", () => {
    it("creates a prompt and returns 201 with LLM-generated records", async () => {
      const res = await request(app)
        .post("/api/prompts")
        .send({ text: "Give me tax strategies" });

      expect(res.status).toBe(201);
      expect(res.body.prompt.text).toBe("Give me tax strategies");
      expect(res.body.records).toEqual([
        expect.objectContaining({ title: "Strategy A", description: "Description A" }),
        expect.objectContaining({ title: "Strategy B", description: "Description B" }),
      ]);
    });

    it("returns 422 when text is missing", async () => {
      const res = await request(app).post("/api/prompts").send({});
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    });

    it("returns 422 when text is empty", async () => {
      const res = await request(app).post("/api/prompts").send({ text: "   " });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    });

    it("returns 422 when unknown fields are present", async () => {
      const res = await request(app)
        .post("/api/prompts")
        .send({ text: "valid", extra: "should be rejected" });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    });

    it("returns 500 and leaves DB empty when the LLM throws", async () => {
      mockLLM.mockRejectedValueOnce(new Error("API timeout"));

      const res = await request(app)
        .post("/api/prompts")
        .send({ text: "some prompt" });

      expect(res.status).toBe(500);
      expect(res.body.error.code).toBe("INTERNAL_ERROR");

      // No orphan prompt should exist after a failed LLM call — transaction must have rolled back
      const promptsRes = await request(app).get("/api/prompts");
      expect(promptsRes.body).toEqual([]);
    });
  });

  describe("PUT /api/prompts/:id/rerun", () => {
    it("updates prompt text and replaces records", async () => {
      const { body: created } = await request(app)
        .post("/api/prompts")
        .send({ text: "original" });

      mockLLM.mockResolvedValueOnce([
        { title: "New A", description: "New desc A" },
      ]);

      const res = await request(app)
        .put(`/api/prompts/${created.prompt.id}/rerun`)
        .send({ text: "updated prompt" });

      expect(res.status).toBe(200);
      expect(res.body.prompt.text).toBe("updated prompt");
      expect(res.body.records).toEqual([
        expect.objectContaining({ title: "New A", description: "New desc A" }),
      ]);

      const recordsRes = await request(app).get(`/api/prompts/${created.prompt.id}/records`);
      expect(recordsRes.body).toEqual([
        expect.objectContaining({ title: "New A", description: "New desc A" }),
      ]);
    });

    it("leaves existing records untouched when the LLM throws", async () => {
      const { body: created } = await request(app)
        .post("/api/prompts")
        .send({ text: "original" });

      mockLLM.mockRejectedValueOnce(new Error("LLM down"));

      const rerunRes = await request(app)
        .put(`/api/prompts/${created.prompt.id}/rerun`)
        .send({ text: "new text" });

      expect(rerunRes.status).toBe(500);
      expect(rerunRes.body.error.code).toBe("INTERNAL_ERROR");

      // Transaction rolled back — original prompt text and records must be unchanged
      const recordsRes = await request(app).get(
        `/api/prompts/${created.prompt.id}/records`
      );
      expect(recordsRes.body).toEqual([
        expect.objectContaining({ title: "Strategy A", description: "Description A" }),
        expect.objectContaining({ title: "Strategy B", description: "Description B" }),
      ]);

      const promptsRes = await request(app).get("/api/prompts");
      expect(promptsRes.body[0].text).toBe("original");
    });

    it("returns 422 when text is missing", async () => {
      const res = await request(app).put("/api/prompts/9999/rerun").send({});
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    });

    it("returns 422 when text is empty", async () => {
      const res = await request(app).put("/api/prompts/9999/rerun").send({ text: "   " });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    });

    it("returns 404 for a non-existent prompt", async () => {
      const res = await request(app)
        .put("/api/prompts/9999/rerun")
        .send({ text: "anything" });
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("NOT_FOUND");
    });

    it("returns 400 for an invalid id", async () => {
      const res = await request(app)
        .put("/api/prompts/abc/rerun")
        .send({ text: "anything" });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("INVALID_ID");
    });
  });

  describe("GET /api/prompts/:id/records", () => {
    it("returns records in insertion order", async () => {
      const { body: created } = await request(app)
        .post("/api/prompts")
        .send({ text: "prompt" });

      const res = await request(app).get(
        `/api/prompts/${created.prompt.id}/records`
      );

      expect(res.status).toBe(200);
      expect(res.body).toEqual([
        expect.objectContaining({ title: "Strategy A", description: "Description A" }),
        expect.objectContaining({ title: "Strategy B", description: "Description B" }),
      ]);
    });

    it("returns 404 for a non-existent prompt", async () => {
      const res = await request(app).get("/api/prompts/9999/records");
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("NOT_FOUND");
    });

    it("returns an empty array for a prompt that has no records", async () => {
      const { body: created } = await request(app)
        .post("/api/prompts")
        .send({ text: "prompt" });

      for (const record of created.records) {
        await request(app).delete(`/api/records/${record.id}`);
      }

      const res = await request(app).get(
        `/api/prompts/${created.prompt.id}/records`
      );
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });
  });

  describe("DELETE /api/prompts/:id", () => {
    it("deletes the prompt and cascades to its records", async () => {
      const { body: created } = await request(app)
        .post("/api/prompts")
        .send({ text: "to delete" });

      const deleteRes = await request(app).delete(
        `/api/prompts/${created.prompt.id}`
      );
      expect(deleteRes.status).toBe(200);
      expect(deleteRes.body.success).toBe(true);

      const promptsRes = await request(app).get("/api/prompts");
      expect(promptsRes.body).toEqual([]);

      const recordsRes = await request(app).get(
        `/api/prompts/${created.prompt.id}/records`
      );
      expect(recordsRes.status).toBe(404);
      expect(recordsRes.body.error.code).toBe("NOT_FOUND");
    });

    it("returns 404 for a non-existent prompt", async () => {
      const res = await request(app).delete("/api/prompts/9999");
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("NOT_FOUND");
    });
  });

  describe("PUT /api/records/:id", () => {
    it("updates a record's title and description without affecting other records", async () => {
      const { body: created } = await request(app)
        .post("/api/prompts")
        .send({ text: "prompt" });

      const [first, second] = created.records;

      const res = await request(app)
        .put(`/api/records/${first.id}`)
        .send({ title: "Updated Title", description: "Updated desc" });

      expect(res.status).toBe(200);
      expect(res.body.title).toBe("Updated Title");
      expect(res.body.description).toBe("Updated desc");

      const recordsRes = await request(app).get(`/api/prompts/${created.prompt.id}/records`);
      expect(recordsRes.body[1].id).toBe(second.id);
      expect(recordsRes.body[1].title).toBe("Strategy B");
      expect(recordsRes.body[1].description).toBe("Description B");
    });

    it("returns 422 when fields are missing", async () => {
      const { body: created } = await request(app)
        .post("/api/prompts")
        .send({ text: "prompt" });

      const res = await request(app)
        .put(`/api/records/${created.records[0].id}`)
        .send({ title: "Only title" });

      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    });

    it("returns 404 for a non-existent record", async () => {
      const res = await request(app)
        .put("/api/records/9999")
        .send({ title: "x", description: "y" });
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("NOT_FOUND");
    });

    it("returns 400 for non-numeric id", async () => {
      const res = await request(app)
        .put("/api/records/abc")
        .send({ title: "x", description: "y" });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("INVALID_ID");
    });

    it("returns 400 for zero id", async () => {
      const res = await request(app)
        .put("/api/records/0")
        .send({ title: "x", description: "y" });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("INVALID_ID");
    });

    it("returns 400 for negative id", async () => {
      const res = await request(app)
        .put("/api/records/-1")
        .send({ title: "x", description: "y" });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("INVALID_ID");
    });
  });

  describe("DELETE /api/records/:id", () => {
    it("deletes a single record without affecting others", async () => {
      const { body: created } = await request(app)
        .post("/api/prompts")
        .send({ text: "prompt" });

      const [first, second] = created.records;

      await request(app).delete(`/api/records/${first.id}`).expect(200);

      const recordsRes = await request(app).get(
        `/api/prompts/${created.prompt.id}/records`
      );
      expect(recordsRes.body).toEqual([
        expect.objectContaining({ id: second.id, title: "Strategy B", description: "Description B" }),
      ]);
    });

    it("returns 404 for a non-existent record", async () => {
      const res = await request(app).delete("/api/records/9999");
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("NOT_FOUND");
    });
  });
});
