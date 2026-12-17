import React, { useMemo, useRef, useState } from "react";
import type { PlayerRef } from "@remotion/player";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Download,
  Pencil,
  RefreshCw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  ZoomIn,
} from "lucide-react";
import { api } from "../api";
import { formatTime } from "../time";
import { EditCaptionDialog } from "./EditCaptionDialog";
import { MyStyleDialog } from "./MyStyleDialog";
import { StudioPreview } from "./StudioPreview";
import { StyleControls } from "./StyleControls";
import type {
  EditPlan,
  ProjectDraft,
  SpeechSegment,
  StylePreset,
  WordTimestamp,
} from "../types";

interface StudioViewProps {
  plan: EditPlan;
  presets: StylePreset[];
  videoVersion: number;
  busyLabel: string | null;
  error: string | null;
  exportUrl: string | null;
  styleSuggestionCount: number;
  onBack: () => void;
  onRebuild: (draft: ProjectDraft) => void;
  onExport: (draft: ProjectDraft, cutsDirty: boolean) => void;
  onDraftChange: () => void;
  onSaveMyStyle: (style: StylePreset) => Promise<void>;
}

export const StudioView: React.FC<StudioViewProps> = ({
  plan,
  presets,
  videoVersion,
  busyLabel,
  error,
  exportUrl,
  styleSuggestionCount,
  onBack,
  onRebuild,
  onExport,
  onDraftChange,
  onSaveMyStyle,
}) => {
  const playerRef = useRef<PlayerRef>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [rawSegments, setRawSegments] = useState<SpeechSegment[]>(plan.raw_segments);
  const [style, setStyle] = useState<StylePreset>(plan.style);
  const [hookTitle, setHookTitle] = useState<string>(plan.hook_title);
  const [captions, setCaptions] = useState<WordTimestamp[]>(plan.captions);
  const [showSafeZones, setShowSafeZones] = useState<boolean>(plan.show_safe_zones);
  const [cutsDirty, setCutsDirty] = useState<boolean>(false);
  const [styleDraft, setStyleDraft] = useState<StylePreset | null>(null);
  const [styleSaved, setStyleSaved] = useState(false);
  const [captionToEdit, setCaptionToEdit] = useState<WordTimestamp | null>(null);
  const [editingWords, setEditingWords] = useState(false);
  const [activeSegmentId, setActiveSegmentId] = useState<string | null>(null);
  const [rememberedLines, setRememberedLines] = useState<Set<string>>(() => new Set());
  const [rememberingLine, setRememberingLine] = useState<string | null>(null);
  const [memoryError, setMemoryError] = useState<string | null>(null);
  const draft: ProjectDraft = {
    raw_segments: rawSegments,
    style,
    hook_title: hookTitle,
    captions,
    show_safe_zones: showSafeZones,
  };
  const editingPanel = { inert: busyLabel ? "" : undefined };

  React.useEffect(() => headingRef.current?.focus(), []);

  // Sync local state when a new plan arrives from rebuild
  React.useEffect(() => {
    setRawSegments(plan.raw_segments);
    setStyle(plan.style);
    setHookTitle(plan.hook_title);
    setCaptions(plan.captions);
    setShowSafeZones(plan.show_safe_zones);
    setCutsDirty(false);
  }, [plan]);

  const fps = 30;
  const durationInFrames = Math.max(15, Math.round(plan.output_duration * fps));
  const videoSrc = `/api/projects/${plan.project_id}/rough-cut.mp4?v=${videoVersion}`;
  const keptCount = rawSegments.filter((segment) => segment.keep).length;
  const captionById = useMemo(() => new Map(captions.map((word) => [word.id, word])), [captions]);
  const outputStartById = useMemo(() => {
    const starts = new Map<string, number>();
    for (const segment of plan.timeline_segments) {
      if (!starts.has(segment.id)) starts.set(segment.id, segment.output_start);
    }
    return starts;
  }, [plan.timeline_segments]);

  const toggleSegmentKeep = (segId: string) => {
    onDraftChange();
    setRawSegments((prev) =>
      prev.map((s) =>
        s.id === segId
          ? {
              ...s,
              keep: !s.keep,
              reason: !s.keep ? "Restored by creator" : "Cut by creator",
            }
          : s
      )
    );
    setCutsDirty(true);
  };

  const toggleSegmentZoom = (segId: string) => {
    onDraftChange();
    setRawSegments((prev) =>
      prev.map((s) =>
        s.id === segId
          ? { ...s, zoom: s.zoom > 1.01 ? 1.0 : style.zoom_scale }
          : s
      )
    );
    setCutsDirty(true);
  };

  const toggleWordEmphasis = (wordId: string) => {
    onDraftChange();
    setCaptions((prev) =>
      prev.map((w) => (w.id === wordId ? { ...w, emphasis: !w.emphasis } : w))
    );
    setRawSegments((prev) =>
      prev.map((s) => ({
        ...s,
        words: s.words.map((w) => (w.id === wordId ? { ...w, emphasis: !w.emphasis } : w)),
      }))
    );
  };

  const updateWordText = (wordId: string, nextText: string) => {
    onDraftChange();
    const update = (word: WordTimestamp) =>
      word.id === wordId
        ? { ...word, word: nextText, recognized_word: word.recognized_word || word.word }
        : word;
    setCaptions((prev) => prev.map(update));
    setRawSegments((prev) =>
      prev.map((s) => ({
        ...s,
        words: s.words.map(update),
      }))
    );
  };

  const rememberLine = async (segment: SpeechSegment) => {
    setMemoryError(null);
    setRememberingLine(segment.id);
    try {
      await api.changeEditingMemory({ action: "remember_line", source: segment.text });
      setRememberedLines((previous) => new Set(previous).add(segment.id));
    } catch (err) {
      setMemoryError(err instanceof Error ? err.message : "Could not remember this line.");
    } finally {
      setRememberingLine(null);
    }
  };

  const changeStyle = (next: StylePreset) => {
    onDraftChange();
    if (
      next.aspect_fit !== style.aspect_fit ||
      next.pause_threshold !== style.pause_threshold ||
      next.pad_before !== style.pad_before ||
      next.pad_after !== style.pad_after
    ) {
      setCutsDirty(true);
    }
    setStyle(next);
    setStyleSaved(false);
  };

  const playerProps = useMemo(
    () => ({
      videoSrc,
      durationInFrames,
      fps,
      width: 1080,
      height: 1920,
      style,
      hookTitle,
      timelineSegments: plan.timeline_segments,
      captions,
      showSafeZones,
    }),
    [videoSrc, durationInFrames, style, hookTitle, plan.timeline_segments, captions, showSafeZones]
  );

  return (
    <div className="studio-shell">
      <header className="studio-topbar">
        <div className="studio-project">
          <button type="button" className="secondary-btn projects-btn" disabled={Boolean(busyLabel)} onClick={onBack}>
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Projects</span>
          </button>
          <div className="project-heading">
            <h1 className="topbar-filename" ref={headingRef} tabIndex={-1} title={plan.source_filename}>{plan.source_filename}</h1>
            <div className="topbar-stats" aria-label={`${plan.source_duration.toFixed(1)} seconds raw, ${plan.output_duration.toFixed(1)} seconds edited`}>
              <span>{plan.source_duration.toFixed(1)}s raw</span>
              <ArrowRight size={12} aria-hidden="true" />
              <strong>{plan.output_duration.toFixed(1)}s edited</strong>
            </div>
          </div>
        </div>

        <div className="topbar-actions">
          {cutsDirty ? (
            <button
              type="button"
              className="secondary-btn"
              disabled={Boolean(busyLabel)}
              onClick={() => onRebuild(draft)}
            >
              <RefreshCw size={15} aria-hidden="true" />
              <span>Apply cut</span>
            </button>
          ) : null}

          {exportUrl && !cutsDirty ? (
            <a className="download-btn" href={exportUrl} download>
              <Download size={16} aria-hidden="true" />
              Download
            </a>
          ) : null}

          <button
            type="button"
            className="primary-btn compact-btn"
            disabled={Boolean(busyLabel)}
            onClick={() => onExport(draft, cutsDirty)}
          >
            {busyLabel ? (
              <>
                <span className="spinner" aria-hidden="true" />
                <span role="status">{busyLabel}</span>
              </>
            ) : (
              <>
                <Download size={16} aria-hidden="true" />
                <span>Export MP4</span>
              </>
            )}
          </button>
        </div>
      </header>

      {error ? <div className="error-box studio-error" role="alert">{error}</div> : null}

      <div className="studio-workspace">
        <StudioPreview
          key={videoVersion}
          input={playerProps}
          playerRef={playerRef}
          cutsDirty={cutsDirty}
          onToggleSafeZones={() => setShowSafeZones((value) => !value)}
          onActiveSegment={setActiveSegmentId}
        />

        <aside className="transcript-pane studio-col panel" aria-labelledby="transcript-heading" {...editingPanel}>
          <header className="pane-heading">
            <div>
              <h2 id="transcript-heading">Transcript</h2>
              <p>{keptCount} kept <span aria-hidden="true">/</span> {rawSegments.length - keptCount} cut</p>
            </div>
            <button
              type="button"
              className="icon-btn word-mode-btn"
              aria-pressed={editingWords}
              onClick={() => setEditingWords((previous) => !previous)}
              title="Edit caption text"
            >
              <Pencil size={15} aria-hidden="true" />
              Edit words
            </button>
          </header>

          {plan.ai_notes ? (
            <details className="director-notes">
              <summary><Sparkles size={14} aria-hidden="true" /> Director notes <ChevronDown size={14} className="settings-chevron" aria-hidden="true" /></summary>
              <p>{plan.ai_notes}</p>
            </details>
          ) : null}

          <p className="transcript-hint">
            {editingWords ? "Select a word to edit its caption." : "Click a word to highlight it. Double-click to edit it."}
          </p>

          <div className="segments-list">
            {!rawSegments.length ? <p className="style-help">No speech was detected in this clip.</p> : null}
            {rawSegments.map((seg) => {
              const outputStart = outputStartById.get(seg.id);
              const canSeek = seg.keep && outputStart !== undefined;
              const active = seg.keep && activeSegmentId === seg.id;
              const timestamp = canSeek ? outputStart : seg.start;
              const timeLabel = `${formatTime(timestamp)}.${Math.floor(timestamp * 10) % 10}`;
              return (
                <article key={seg.id} className={`segment-card${seg.keep ? "" : " segment-dropped"}${active ? " segment-current" : ""}`}>
                  <div className="segment-header">
                    {canSeek ? (
                      <button
                        type="button"
                        className="segment-time segment-seek"
                        aria-label={`Jump to ${outputStart.toFixed(1)} seconds`}
                        title={`Jump to ${timeLabel} in the edit`}
                        onClick={() => playerRef.current?.seekTo(Math.round(outputStart * fps))}
                      >
                        {timeLabel}
                      </button>
                    ) : <span className="segment-time" title="Time in source clip">{timeLabel}</span>}
                    <div className="segment-controls">
                      {seg.keep ? (
                        <button
                          type="button"
                          className={`mini-chip ${seg.zoom > 1.01 ? "chip-active" : ""}`}
                          aria-label="Punch in on this line"
                          aria-pressed={seg.zoom > 1.01}
                          onClick={() => toggleSegmentZoom(seg.id)}
                          title="Toggle punch-in"
                        >
                          <ZoomIn size={13} aria-hidden="true" />
                          <span>{seg.zoom > 1.01 ? `${seg.zoom.toFixed(2)}×` : "1×"}</span>
                        </button>
                      ) : null}
                      <button type="button" className="mini-chip" onClick={() => toggleSegmentKeep(seg.id)}>
                        {seg.keep ? <Scissors size={13} aria-hidden="true" /> : <RefreshCw size={13} aria-hidden="true" />}
                        <span>{seg.keep ? "Cut" : "Restore"}</span>
                      </button>
                    </div>
                  </div>
                  <div className="segment-words">
                    {seg.words.map((word) => {
                      const liveWord = captionById.get(word.id) ?? word;
                      return (
                        <button
                          key={word.id}
                          type="button"
                          className={`word-chip ${liveWord.emphasis ? "word-emph" : ""}`}
                          aria-pressed={editingWords ? undefined : liveWord.emphasis}
                          disabled={!seg.keep}
                          onClick={() => editingWords ? setCaptionToEdit(liveWord) : toggleWordEmphasis(word.id)}
                          onDoubleClick={() => setCaptionToEdit(liveWord)}
                          onKeyDown={(event) => {
                            if (event.key === "F2") {
                              event.preventDefault();
                              setCaptionToEdit(liveWord);
                            }
                          }}
                          title={editingWords ? "Edit caption" : "Double-click or press F2 to edit"}
                        >
                          {liveWord.word}
                        </button>
                      );
                    })}
                  </div>
                  {seg.reason ? <div className="segment-reason">{seg.reason}</div> : null}
                  {seg.keep && seg.reason === "Restored by creator" ? (
                    <button
                      type="button"
                      className="ghost-btn memory-action segment-memory-action"
                      onClick={() => void rememberLine(seg)}
                      disabled={rememberingLine !== null || rememberedLines.has(seg.id)}
                    >
                      {rememberedLines.has(seg.id) ? "Line remembered" :
                        rememberingLine === seg.id ? "Remembering…" : "Remember this line"}
                    </button>
                  ) : null}
                </article>
              );
            })}
            {memoryError ? <div className="error-box" role="alert">{memoryError}</div> : null}
          </div>
        </aside>

        <aside className="style-pane studio-col panel" aria-labelledby="style-heading" {...editingPanel}>
          <header className="pane-heading">
            <h2 id="style-heading">Style</h2>
            <SlidersHorizontal size={17} className="pane-heading-icon" aria-hidden="true" />
          </header>
          <div className="style-pane-fields">
            <label className="field-label" htmlFor="studio-style-preset">Preset</label>
            <select
              className="input"
              id="studio-style-preset"
              value={style.id}
              onChange={(event) => {
                const selected = presets.find((preset) => preset.id === event.target.value);
                if (selected) changeStyle(selected);
              }}
            >
              {!presets.some((preset) => preset.id === style.id) ? (
                <option value={style.id}>{style.name}</option>
              ) : null}
              {presets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
            </select>
            <StyleControls style={style} onChange={changeStyle} framingNeedsRebuild />
            <div className="hook-field">
              <label className="field-label" htmlFor="studio-hook">Opening hook</label>
              <input
                className="input"
                id="studio-hook"
                value={hookTitle}
                placeholder="Add a title"
                onChange={(event) => {
                  onDraftChange();
                  setHookTitle(event.target.value);
                }}
              />
            </div>
          </div>
          <footer className="style-pane-footer">
            <button type="button" className="secondary-btn studio-save-style" onClick={() => setStyleDraft(style)}>
              Save as My Style
            </button>
            {styleSaved ? <p className="style-help" role="status">My Style saved for new clips.</p> : null}
            {styleSuggestionCount > 0 ? (
              <button
                type="button"
                className="ghost-btn studio-save-style"
                onClick={() => setStyleDraft(
                  presets.find((preset) => preset.id === "my-style") ??
                  presets.find((preset) => preset.id === "punchy-creator") ??
                  style
                )}
              >
                Review {styleSuggestionCount} style {styleSuggestionCount === 1 ? "suggestion" : "suggestions"}
              </button>
            ) : null}
          </footer>
        </aside>
      </div>
      {styleDraft ? (
        <MyStyleDialog
          initialStyle={styleDraft}
          onSave={onSaveMyStyle}
          onSaved={() => setStyleSaved(true)}
          onClose={() => setStyleDraft(null)}
        />
      ) : null}
      {captionToEdit ? (
        <EditCaptionDialog
          word={captionToEdit}
          onSave={(text) => updateWordText(captionToEdit.id, text)}
          onClose={() => setCaptionToEdit(null)}
        />
      ) : null}
    </div>
  );
};
