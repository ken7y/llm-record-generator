import { useCallback } from "react";
import { usePromptManager } from "./hooks/usePromptManager";
import { PromptHistory } from "./components/PromptHistory";
import { PromptForm } from "./components/PromptForm";
import { RecordList } from "./components/RecordList";

function App() {
  const {
    prompts,
    records,
    activePrompt,
    activePromptId,
    isLoadingRecords,
    isSubmitting,
    errorMessage,
    promptsError,
    selectPrompt,
    dismissError,
    onDelete,
    onSubmit,
  } = usePromptManager();

  const handleNew = useCallback(() => selectPrompt(null), [selectPrompt]);

  const handleDeletePrompt = useCallback((id: number) => {
    if (window.confirm("Delete this prompt and all its records?")) {
      onDelete(id);
    }
  }, [onDelete]);

  return (
    <div className="app-layout">
      <aside className="app-sidebar">
        <PromptHistory
          prompts={prompts}
          activeId={activePromptId}
          onSelect={selectPrompt}
          onNew={handleNew}
          onDelete={handleDeletePrompt}
          error={!!promptsError}
        />
      </aside>

      <main className="app-main">
        <header className="app-header">
          <h1 className="app-title">LLM Record Generator</h1>
          <p className="app-subtitle">
            {activePrompt ? "Edit the prompt and re-run to regenerate records" : "Generate structured records from any prompt"}
          </p>
        </header>

        <PromptForm
          key={activePromptId ?? "new"}
          initialText={activePrompt?.text ?? ""}
          onSubmit={onSubmit}
          isLoading={isSubmitting}
          isRerun={activePromptId !== null}
        />

        {errorMessage && (
          <div className="error-banner">
            <span>{errorMessage}</span>
            <button onClick={dismissError} className="error-dismiss" aria-label="Dismiss">×</button>
          </div>
        )}

        <RecordList
          records={records}
          isLoading={isSubmitting || isLoadingRecords}
        />
      </main>
    </div>
  );
}

export default App;
