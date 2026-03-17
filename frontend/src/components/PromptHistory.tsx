import type { Prompt } from "../schema";

interface PromptHistoryProps {
  prompts: Prompt[];
  activeId: number | null;
  onSelect: (id: number) => void;
  onNew: () => void;
  onDelete: (id: number) => void;
  error?: boolean;
}

export function PromptHistory({ prompts, activeId, onSelect, onNew, onDelete, error }: PromptHistoryProps) {
  return (
    <div className="prompt-history">
      <div className="prompt-history-header">
        <span className="prompt-history-label">History</span>
        <button onClick={onNew} className="btn btn-primary btn-sm">
          + New
        </button>
      </div>
      <div className="prompt-history-list">
        {error ? (
          <p className="prompt-history-empty">Failed to load history</p>
        ) : prompts.length === 0 ? (
          <p className="prompt-history-empty">No prompts yet</p>
        ) : (
          prompts.map((prompt) => (
            <div
              key={prompt.id}
              role="button"
              tabIndex={0}
              title={prompt.text}
              className={`prompt-history-item ${activeId === prompt.id ? "active" : ""}`}
              onClick={() => onSelect(prompt.id)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(prompt.id); } }}
            >
              <span className="prompt-history-text">{prompt.text}</span>
              <button
                className="prompt-history-delete"
                aria-label="Delete prompt"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(prompt.id);
                }}
              >
                ×
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
