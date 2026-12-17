import React, { useEffect, useId, useRef, useState } from "react";
import { api } from "../api";
import type { WordTimestamp } from "../types";

interface EditCaptionDialogProps {
  word: WordTimestamp;
  onSave: (text: string) => void;
  onClose: () => void;
}

export function EditCaptionDialog({ word, onSave, onClose }: EditCaptionDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [text, setText] = useState(word.word);
  const [remember, setRemember] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const corrected = text.trim();
    if (!corrected || saving) return;
    setError(null);
    setSaving(true);
    try {
      if (remember) {
        await api.changeEditingMemory({
          action: "remember_caption",
          source: word.recognized_word || word.word,
          replacement: corrected,
        });
      }
      onSave(corrected);
      ref.current?.close();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the spelling.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={ref}
      className="my-style-dialog caption-edit-dialog panel"
      aria-labelledby={`${id}-heading`}
      onClose={onClose}
      onCancel={(event) => {
        if (saving) event.preventDefault();
      }}
    >
      <form onSubmit={save}>
        <header className="my-style-dialog-header">
          <h2 id={`${id}-heading`}>Edit Caption</h2>
        </header>
        <label className="field-label" htmlFor={`${id}-word`}>Caption text</label>
        <input
          id={`${id}-word`}
          className="input"
          value={text}
          onChange={(event) => setText(event.target.value)}
          disabled={saving}
          autoFocus
        />
        <label className="toggle-row caption-remember-option">
          <input
            type="checkbox"
            checked={remember}
            disabled={saving}
            onChange={(event) => setRemember(event.target.checked)}
          />
          <span>Remember this spelling for future clips</span>
        </label>
        {remember ? (
          <p className="style-help">Use this correction whenever Whisper transcribes “{word.recognized_word || word.word}”.</p>
        ) : null}
        {error ? <div className="error-box" role="alert">{error}</div> : null}
        <footer className="my-style-dialog-actions">
          <button type="button" className="ghost-btn" disabled={saving} onClick={() => ref.current?.close()}>
            Cancel
          </button>
          <button type="submit" className="primary-btn compact-btn" disabled={saving || !text.trim()}>
            {saving ? "Saving…" : "Save Caption"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
