import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { usePromptManager } from "../hooks/usePromptManager";
import { createWrapper } from "./helpers";

// Mock the entire api module — usePromptManager calls these directly
vi.mock("../api", () => ({
  fetchPrompts: vi.fn(),
  fetchRecords: vi.fn(),
  createPrompt: vi.fn(),
  rerunPrompt: vi.fn(),
  deletePrompt: vi.fn(),
}));

import {
  fetchPrompts,
  fetchRecords,
  createPrompt,
  rerunPrompt,
  deletePrompt,
} from "../api";

const mockFetchPrompts = vi.mocked(fetchPrompts);
const mockFetchRecords = vi.mocked(fetchRecords);
const mockCreatePrompt = vi.mocked(createPrompt);
const mockRerunPrompt = vi.mocked(rerunPrompt);
const mockDeletePrompt = vi.mocked(deletePrompt);

const PROMPT = { id: 1, text: "tax strategies", createdAt: "2025-01-01" };
const RECORDS = [
  { id: 10, promptId: 1, title: "Strategy A", description: "Desc A", createdAt: "2025-01-01" },
  { id: 11, promptId: 1, title: "Strategy B", description: "Desc B", createdAt: "2025-01-01" },
];

describe("usePromptManager", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockFetchPrompts.mockResolvedValue([]);
    mockFetchRecords.mockResolvedValue([]);
  });

  it("starts with no prompts, no active prompt, and no records", async () => {
    const { result } = renderHook(() => usePromptManager(), { wrapper: createWrapper() });

    await waitFor(() => {
      expect(result.current.prompts).toEqual([]);
    });

    expect(result.current.activePrompt).toBeNull();
    expect(result.current.activePromptId).toBeNull();
    expect(result.current.records).toEqual([]);
    expect(result.current.errorMessage).toBeNull();
  });

  it("fetches and exposes prompts", async () => {
    mockFetchPrompts.mockResolvedValue([PROMPT]);

    const { result } = renderHook(() => usePromptManager(), { wrapper: createWrapper() });

    await waitFor(() => {
      expect(result.current.prompts).toEqual([PROMPT]);
    });
  });

  it("creates a prompt and sets it active", async () => {
    const createResponse = { prompt: PROMPT, records: RECORDS };
    mockCreatePrompt.mockResolvedValue(createResponse);

    const { result } = renderHook(() => usePromptManager(), { wrapper: createWrapper() });

    await waitFor(() => expect(mockFetchPrompts).toHaveBeenCalled());

    act(() => result.current.onSubmit("tax strategies"));

    await waitFor(() => {
      expect(result.current.activePromptId).toBe(1);
      expect(result.current.records).toEqual(RECORDS);
      expect(result.current.prompts).toEqual([PROMPT]);
    });

    expect(mockCreatePrompt).toHaveBeenCalledWith("tax strategies");
  });

  it("reruns when a prompt is active", async () => {
    const createResponse = { prompt: PROMPT, records: RECORDS };
    mockCreatePrompt.mockResolvedValue(createResponse);

    const newRecords = [
      { id: 20, promptId: 1, title: "New A", description: "New Desc", createdAt: "2025-01-02" },
    ];
    const updatedPrompt = { ...PROMPT, text: "updated prompt" };
    mockRerunPrompt.mockResolvedValue({ prompt: updatedPrompt, records: newRecords });

    const { result } = renderHook(() => usePromptManager(), { wrapper: createWrapper() });

    await waitFor(() => expect(mockFetchPrompts).toHaveBeenCalled());

    // Create first
    act(() => result.current.onSubmit("tax strategies"));
    await waitFor(() => expect(result.current.activePromptId).toBe(1));

    // Rerun
    act(() => result.current.onSubmit("updated prompt"));
    await waitFor(() => {
      expect(result.current.records).toEqual(newRecords);
      expect(result.current.prompts[0].text).toBe("updated prompt");
    });

    expect(mockRerunPrompt).toHaveBeenCalledWith(1, "updated prompt");
  });

  it("selecting a prompt fetches its records", async () => {
    mockFetchPrompts.mockResolvedValue([PROMPT]);
    mockFetchRecords.mockResolvedValue(RECORDS);

    const { result } = renderHook(() => usePromptManager(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.prompts).toHaveLength(1));

    act(() => result.current.selectPrompt(1));

    await waitFor(() => {
      expect(result.current.activePromptId).toBe(1);
      expect(result.current.activePrompt).toEqual(PROMPT);
      expect(result.current.records).toEqual(RECORDS);
    });

    expect(mockFetchRecords).toHaveBeenCalledWith(1);
  });

  it("deleting the active prompt clears activePromptId", async () => {
    mockFetchPrompts.mockResolvedValue([PROMPT]);
    mockFetchRecords.mockResolvedValue(RECORDS);
    mockDeletePrompt.mockResolvedValue(undefined);

    const { result } = renderHook(() => usePromptManager(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.prompts).toHaveLength(1));

    act(() => result.current.selectPrompt(1));
    await waitFor(() => expect(result.current.activePromptId).toBe(1));

    // After delete resolves, fetchPrompts will be re-called (invalidation)
    mockFetchPrompts.mockResolvedValue([]);

    act(() => result.current.onDelete(1));

    await waitFor(() => {
      expect(result.current.activePromptId).toBeNull();
    });

    expect(mockDeletePrompt).toHaveBeenCalledWith(1);
  });

  it("surfaces error message when submit fails", async () => {
    mockCreatePrompt.mockRejectedValue(new Error("LLM timeout"));

    const { result } = renderHook(() => usePromptManager(), { wrapper: createWrapper() });

    await waitFor(() => expect(mockFetchPrompts).toHaveBeenCalled());

    act(() => result.current.onSubmit("some prompt"));

    await waitFor(() => {
      expect(result.current.errorMessage).toBe("LLM timeout");
    });
  });

  it("dismissError clears the error message", async () => {
    mockCreatePrompt.mockRejectedValue(new Error("LLM timeout"));

    const { result } = renderHook(() => usePromptManager(), { wrapper: createWrapper() });

    await waitFor(() => expect(mockFetchPrompts).toHaveBeenCalled());

    act(() => result.current.onSubmit("some prompt"));
    await waitFor(() => expect(result.current.errorMessage).toBe("LLM timeout"));

    act(() => result.current.dismissError());

    expect(result.current.errorMessage).toBeNull();
  });

  it("dismissError clears records query error", async () => {
    mockFetchPrompts.mockResolvedValue([PROMPT]);
    mockFetchRecords.mockRejectedValue(new Error("Network error"));

    const { result } = renderHook(() => usePromptManager(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.prompts).toHaveLength(1));

    act(() => result.current.selectPrompt(1));

    await waitFor(() => {
      expect(result.current.errorMessage).toBe("Failed to load records.");
    });

    act(() => result.current.dismissError());

    await waitFor(() => {
      expect(result.current.errorMessage).toBeNull();
    });
  });

  it("selectPrompt(null) deselects the active prompt", async () => {
    mockFetchPrompts.mockResolvedValue([PROMPT]);
    mockFetchRecords.mockResolvedValue(RECORDS);

    const { result } = renderHook(() => usePromptManager(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.prompts).toHaveLength(1));

    act(() => result.current.selectPrompt(1));
    await waitFor(() => expect(result.current.activePromptId).toBe(1));

    act(() => result.current.selectPrompt(null));

    expect(result.current.activePromptId).toBeNull();
    expect(result.current.activePrompt).toBeNull();
  });
});
