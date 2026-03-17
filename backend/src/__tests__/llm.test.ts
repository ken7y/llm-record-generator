import { describe, it, expect, vi, beforeEach } from "vitest";

// vi.hoisted guarantees mockCreate is available inside the vi.mock factory below,
// since vi.mock is hoisted before imports but needs to reference this value.
const { mockCreate } = vi.hoisted(() => ({
  mockCreate: vi.fn(),
}));

// The mock must be a class, not a plain object — Vitest 4 requires the mock of a
// class constructor to be a valid `new` target, otherwise it warns and may misbehave.
vi.mock("openai", () => ({
  default: class MockOpenAI {
    chat = {
      completions: {
        create: mockCreate,
      },
    };
  },
}));

// Import after vi.mock — Vitest hoists vi.mock above all imports, so by the time
// llm.ts is evaluated the OpenAI constructor is already the mock above.
import { queryLLM } from "../llm.js";

function makeCompletion(content: string | null) {
  return {
    choices: [{ message: { content } }],
    usage: null,
  };
}

describe("queryLLM parser", () => {
  beforeEach(() => {
    mockCreate.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("parses a valid JSON array into records", async () => {
    mockCreate.mockResolvedValue(
      makeCompletion(
        '[{"title":"Salary Sacrifice","description":"Contribute pre-tax to super"},' +
          '{"title":"Negative Gearing","description":"Deduct investment property losses"}]'
      )
    );

    const records = await queryLLM("give me tax strategies");

    expect(records).toEqual([
      { title: "Salary Sacrifice", description: "Contribute pre-tax to super" },
      { title: "Negative Gearing", description: "Deduct investment property losses" },
    ]);
  });

  it("handles markdown-fenced JSON responses", async () => {
    mockCreate.mockResolvedValue(
      makeCompletion(
        '```json\n[{"title":"A","description":"B"}]\n```'
      )
    );

    const records = await queryLLM("prompt");
    expect(records).toEqual([{ title: "A", description: "B" }]);
  });

  it("throws a readable error when content is null (empty API response)", async () => {
    mockCreate.mockResolvedValue(makeCompletion(null));
    await expect(queryLLM("prompt")).rejects.toThrow("Empty response from LLM");
  });

  it("throws a readable error when the response is not valid JSON", async () => {
    mockCreate.mockResolvedValue(makeCompletion("not json at all"));
    await expect(queryLLM("prompt")).rejects.toThrow("Failed to parse LLM response");
  });

  it("throws a readable error when objects are missing required fields", async () => {
    mockCreate.mockResolvedValue(makeCompletion('[{"foo":"bar"}]'));
    await expect(queryLLM("prompt")).rejects.toThrow("Failed to parse LLM response");
  });

  it("throws when the array is empty", async () => {
    mockCreate.mockResolvedValue(makeCompletion("[]"));
    await expect(queryLLM("prompt")).rejects.toThrow("Failed to parse LLM response");
  });

  it("throws when the array exceeds the 50-item maximum", async () => {
    const items = Array.from({ length: 51 }, (_, i) => ({
      title: `Title ${i}`,
      description: `Description ${i}`,
    }));
    mockCreate.mockResolvedValue(makeCompletion(JSON.stringify(items)));
    await expect(queryLLM("prompt")).rejects.toThrow("Failed to parse LLM response");
  });
});
