import { useState, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  fetchPrompts,
  fetchRecords,
  deletePrompt,
  createPrompt,
  rerunPrompt,
} from "../api";
import type { Prompt } from "../schema";

function resolveErrorMessage(
  actionError: string | null,
  submitError: Error | null,
  recordsError: Error | null,
): string | null {
  if (actionError) return actionError;
  if (submitError) return submitError.message ?? "Something went wrong";
  if (recordsError) return "Failed to load records.";
  return null;
}

export function usePromptManager() {
  const queryClient = useQueryClient();
  const [activePromptId, setActivePromptId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data: prompts = [], error: promptsError } = useQuery({
    queryKey: ["prompts"],
    queryFn: fetchPrompts,
  });

  const activePrompt = prompts.find((p) => p.id === activePromptId) ?? null;

  const { data: records = [], isLoading: isLoadingRecords, error: recordsError } = useQuery({
    queryKey: ["records", activePromptId],
    queryFn: () => fetchRecords(activePromptId as number),
    enabled: activePromptId !== null,
  });

  const deletePromptMutation = useMutation({
    mutationFn: (id: number) => deletePrompt(id),
    onSuccess: (_, deletedId) => {
      queryClient.invalidateQueries({ queryKey: ["prompts"] });
      if (activePromptId === deletedId) setActivePromptId(null);
    },
    onError: () => setActionError("Failed to delete prompt."),
  });

  const submitMutation = useMutation({
    mutationFn: ({ text, promptId }: { text: string; promptId: number | null }) =>
      promptId !== null ? rerunPrompt(promptId, text) : createPrompt(text),
    onSuccess: (data) => {
      queryClient.setQueryData(["records", data.prompt.id], data.records);
      queryClient.setQueryData<Prompt[]>(["prompts"], (old = []) => {
        const exists = old.some((p) => p.id === data.prompt.id);
        if (exists) return old.map((p) => p.id === data.prompt.id ? data.prompt : p);
        return [data.prompt, ...old];
      });
      setActivePromptId(data.prompt.id);
    },
  });

  const selectPrompt = useCallback((id: number | null) => {
    submitMutation.reset();
    setActionError(null);
    setActivePromptId(id);
  }, [submitMutation]);

  const dismissError = useCallback(() => {
    setActionError(null);
    submitMutation.reset();
    queryClient.resetQueries({ queryKey: ["records", activePromptId] });
  }, [submitMutation, queryClient, activePromptId]);

  const onDelete = useCallback((id: number) => {
    deletePromptMutation.mutate(id);
  }, [deletePromptMutation]);

  const onSubmit = useCallback((text: string) => {
    submitMutation.mutate({ text, promptId: activePromptId });
  }, [submitMutation, activePromptId]);

  const errorMessage = resolveErrorMessage(
    actionError,
    submitMutation.isError ? submitMutation.error : null,
    recordsError,
  );

  return {
    // Data
    prompts,
    records,
    activePrompt,
    activePromptId,
    // Loading / error states
    isLoadingRecords,
    isSubmitting: submitMutation.isPending,
    errorMessage,
    promptsError,
    // Actions
    selectPrompt,
    dismissError,
    onDelete,
    onSubmit,
  };
}
