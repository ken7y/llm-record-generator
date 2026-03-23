import { mock } from "bun:test";

// This file is loaded via bunfig.toml [test] preload before any test modules
// are evaluated. Registering mock.module here guarantees that when llm.ts is
// first imported, it gets MockOpenAI instead of the real class — so the
// module-level `const client = new OpenAI(...)` in llm.ts captures the mock.
//
// Without preload, mock.module runs after static imports are resolved, which
// means llm.ts has already created a real OpenAI client before the mock is set.

export const mockCreate = mock();

mock.module("openai", () => ({
  default: class MockOpenAI {
    chat = {
      completions: {
        create: mockCreate,
      },
    };
  },
}));
