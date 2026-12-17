import React, { useEffect, useId, useState } from "react";
import { api } from "../api";
import type { CorrectionChange, EditingMemory, StylePreset, StyleSuggestion } from "../types";

interface EditingMemoryPanelProps {
  style: StylePreset;
  disabled: boolean;
  onApply: (suggestion: StyleSuggestion) => void;
}

function describeSuggestion(suggestion: StyleSuggestion): string {
  switch (suggestion.field) {
    case "caption_style":
      return `Use ${suggestion.value} captions`;
    case "caption_position":
      return `Move captions to ${suggestion.value.replaceAll("-", " ")}`;
    case "words_per_chunk":
      return `Show ${suggestion.value} words per caption`;
    case "accent_color":
      return `Use ${suggestion.value} as the accent color`;
    case "primary_color":
      return `Use ${suggestion.value} as the caption text color`;
    case "show_hook_banner":
      return suggestion.value ? "Show the opening banner" : "Hide the opening banner";
    case "pause_threshold":
      return `Trim pauses from ${suggestion.value.toFixed(2)}s`;
    case "zoom_scale":
      return `Set punch-in strength to ${suggestion.value.toFixed(2)}×`;
    case "punch_in_mode":
      if (suggestion.value === "off") return "Turn off automatic punch-ins";
      return suggestion.value === "key_moments" ? "Punch in on key statements" : "Use regular punch-ins";
  }
}

function matchesDraft(style: StylePreset, suggestion: StyleSuggestion): boolean {
  if (suggestion.field === "accent_color" || suggestion.field === "primary_color") {
    return style[suggestion.field].toUpperCase() === suggestion.value.toUpperCase();
  }
  return style[suggestion.field] === suggestion.value;
}

export function EditingMemoryPanel({ style, disabled, onApply }: EditingMemoryPanelProps) {
  const heading = useId();
  const [memory, setMemory] = useState<EditingMemory | null>(null);
  const [loading, setLoading] = useState(true);
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setMemory(await api.getEditingMemory());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load remembered corrections.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const forget = async (change: CorrectionChange) => {
    setError(null);
    setChanging(true);
    try {
      setMemory(await api.changeEditingMemory(change));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove the correction.");
    } finally {
      setChanging(false);
    }
  };

  const rememberedCount = memory ? memory.captions.length + memory.kept_lines.length : 0;
  return (
    <section className="my-style-section editing-memory-panel" aria-labelledby={heading}>
      <h3 id={heading}>Learned Corrections</h3>
      {loading ? <p className="style-help" role="status">Loading corrections…</p> : null}
      {error ? <div className="error-box" role="alert">{error}</div> : null}
      {!memory && !loading && error ? (
        <button type="button" className="ghost-btn memory-action" onClick={() => void load()}>Retry</button>
      ) : null}

      {memory ? (
        <>
          {memory.suggestions.length > 0 ? (
            <>
              <p className="style-help">These changes showed up in multiple exports. Add the ones you want to keep, then save My Style.</p>
              <ul className="memory-list">
                {memory.suggestions.map((suggestion) => {
                  const inDraft = matchesDraft(style, suggestion);
                  const label = describeSuggestion(suggestion);
                  return (
                    <li className="memory-row" key={suggestion.field}>
                      <div>
                        <strong>{label}</strong>
                        <span className="style-help">{suggestion.count} exports</span>
                      </div>
                      <button
                        type="button"
                        className="ghost-btn memory-action"
                        aria-label={`Use suggestion · ${label}`}
                        disabled={disabled || inDraft}
                        onClick={() => onApply(suggestion)}
                      >
                        {inDraft ? "In draft" : "Use suggestion"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <p className="style-help">Style suggestions appear when you make the same change in two exported clips.</p>
          )}

          {rememberedCount ? (
            <details className="memory-details">
              <summary>Remembered spellings and lines ({rememberedCount})</summary>
              <ul className="memory-list">
                {memory.captions.map(({ source, replacement }) => (
                  <li className="memory-row" key={`caption-${source}`}>
                    <span>{source} → <strong>{replacement}</strong></span>
                    <button
                      type="button"
                      className="ghost-btn memory-action"
                      aria-label={`Forget spelling for ${source}`}
                      disabled={disabled || changing}
                      onClick={() => void forget({ action: "forget_caption", source })}
                    >
                      Forget
                    </button>
                  </li>
                ))}
                {memory.kept_lines.map((line) => (
                  <li className="memory-row" key={`line-${line}`}>
                    <span>Keep “{line}”</span>
                    <button
                      type="button"
                      className="ghost-btn memory-action"
                      aria-label={`Forget “${line}”`}
                      disabled={disabled || changing}
                      onClick={() => void forget({ action: "forget_line", source: line })}
                    >
                      Forget
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          ) : (
            <p className="style-help">Mark a spelling or restored line to remember it for future clips.</p>
          )}
        </>
      ) : null}
    </section>
  );
}
