import React, { useEffect, useId, useRef, useState } from "react";
import type { PunchInMode, StylePreset, StyleSuggestion } from "../types";
import { EditingMemoryPanel } from "./EditingMemoryPanel";
import { StyleControls } from "./StyleControls";

interface MyStyleDialogProps {
  initialStyle: StylePreset;
  onSave: (style: StylePreset) => Promise<void>;
  onSaved?: () => void;
  onClose: () => void;
}

export function MyStyleDialog({ initialStyle, onSave, onSaved, onClose }: MyStyleDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [draft, setDraft] = useState(initialStyle);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setError(null);
    setSaving(true);
    try {
      await onSave(draft);
      onSaved?.();
      ref.current?.close();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save My Style.");
    } finally {
      setSaving(false);
    }
  };

  const applySuggestion = (suggestion: StyleSuggestion) => {
    setDraft((previous) => ({
      ...previous,
      [suggestion.field]: suggestion.value,
      ...(suggestion.field === "accent_color" ? { hook_bg_color: suggestion.value } : {}),
    }));
  };

  return (
    <dialog
      className="my-style-dialog panel"
      ref={ref}
      aria-labelledby={`${id}-heading`}
      aria-describedby={`${id}-description`}
      onClose={onClose}
      onCancel={(event) => {
        if (saving) event.preventDefault();
      }}
    >
      <form onSubmit={save}>
        <header className="my-style-dialog-header">
          <h2 id={`${id}-heading`}>My Style</h2>
          <p id={`${id}-description`}>Your default for new clips.</p>
        </header>

        <fieldset className="my-style-fields" disabled={saving}>
          <div className="my-style-section">
            <h3>Caption Look</h3>
            <StyleControls style={draft} onChange={setDraft} />
          </div>
          <div className="my-style-section">
            <h3>Pacing and Punch-ins</h3>
            <div className="style-controls">
              <div>
                <label className="field-label" htmlFor={`${id}-pacing`}>
                  Trim pauses from <output id={`${id}-pacing-value`}>{draft.pause_threshold.toFixed(2)}s</output>
                </label>
                <input
                  className="style-range"
                  id={`${id}-pacing`}
                  type="range"
                  min={0.2}
                  max={2}
                  step={0.01}
                  value={draft.pause_threshold}
                  aria-valuetext={`${draft.pause_threshold.toFixed(2)} seconds`}
                  onChange={(e) => setDraft({ ...draft, pause_threshold: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="field-label" htmlFor={`${id}-punches`}>Automatic Punch-ins</label>
                <select
                  className="input"
                  id={`${id}-punches`}
                  value={draft.punch_in_mode}
                  onChange={(e) => setDraft({ ...draft, punch_in_mode: e.target.value as PunchInMode })}
                >
                  <option value="off">Off</option>
                  <option value="key_moments">Key statements</option>
                  <option value="regular">Regular</option>
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor={`${id}-strength`}>
                  Punch-in strength <output>{draft.zoom_scale.toFixed(2)}×</output>
                </label>
                <input
                  className="style-range"
                  id={`${id}-strength`}
                  type="range"
                  min={1}
                  max={1.3}
                  step={0.01}
                  value={draft.zoom_scale}
                  disabled={draft.punch_in_mode === "off"}
                  aria-valuetext={`${draft.zoom_scale.toFixed(2)} times`}
                  onChange={(e) => setDraft({ ...draft, zoom_scale: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="field-label" htmlFor={`${id}-notes`}>Default Director Notes</label>
                <textarea
                  className="input style-notes"
                  id={`${id}-notes`}
                  rows={3}
                  value={draft.director_notes}
                  placeholder="e.g. Open with the main idea"
                  aria-describedby={`${id}-notes-help`}
                  onChange={(e) => setDraft({ ...draft, director_notes: e.target.value })}
                />
                <p className="style-help" id={`${id}-notes-help`}>Used by Ollama, Gemini, and OpenAI.</p>
              </div>
            </div>
          </div>
        </fieldset>
        <EditingMemoryPanel style={draft} disabled={saving} onApply={applySuggestion} />

        {error ? <div className="error-box" role="alert">{error}</div> : null}
        <footer className="my-style-dialog-actions">
          <button type="button" className="ghost-btn" disabled={saving} onClick={() => ref.current?.close()}>
            Cancel
          </button>
          <button type="submit" className="primary-btn compact-btn" disabled={saving}>
            {saving ? "Saving…" : "Save My Style"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
