import { useState, useEffect, useRef } from "react";

interface PromptFormProps {
  initialText: string;
  onSubmit: (text: string) => void;
  isLoading: boolean;
  isRerun: boolean;
}

export function PromptForm({ initialText, onSubmit, isLoading, isRerun }: PromptFormProps) {
  const [text, setText] = useState(initialText);
  const [elapsed, setElapsed] = useState(0);
  const startRef = useRef(0);

  useEffect(() => {
    if (!isLoading) return;
    startRef.current = Date.now();
    const id = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startRef.current) / 1000));
    }, 1000);
    return () => {
      clearInterval(id);
      setElapsed(0);
    };
  }, [isLoading]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (text.trim()) {
      onSubmit(text.trim());
    }
  };

  return (
    <form onSubmit={handleSubmit} className="prompt-form">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Enter your prompt here..."
        rows={4}
        className="prompt-textarea"
        aria-label="Prompt"
        disabled={isLoading}
      />
      <div className="prompt-form-footer">
        <button
          type="submit"
          disabled={isLoading || !text.trim()}
          className="prompt-submit"
        >
          {isLoading
            ? `Generating...${elapsed > 1 ? ` (${elapsed}s)` : ""}`
            : isRerun
            ? "Re-run Prompt"
            : "Generate Records"}
        </button>
        {isLoading && elapsed >= 8 && (
          <p className="generating-hint">
            LLM responses can take up to a minute — still working!
          </p>
        )}
      </div>
    </form>
  );
}
