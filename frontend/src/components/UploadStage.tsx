import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  Clapperboard,
  Film,
  ScanLine,
  SlidersHorizontal,
  Upload,
  WandSparkles,
} from "lucide-react";
import type { AIConfig, AIProviderType, AIStatus, ProjectSummary, StylePreset } from "../types";
import { MyStyleDialog } from "./MyStyleDialog";

interface UploadStageProps {
  presets: StylePreset[];
  myStyle: StylePreset | null;
  aiStatus: AIStatus | null;
  recentProjects: ProjectSummary[];
  busyLabel: string | null;
  error: string | null;
  retryFile?: File;
  onStartProcess: (
    file: File,
    presetId: string | undefined,
    whisperModel: "tiny" | "base" | "small",
    aiConfig: AIConfig
  ) => void;
  onOpenProject: (projectId: string) => void;
  onSaveMyStyle: (style: StylePreset) => Promise<void>;
}

export function UploadStage({
  presets,
  myStyle,
  aiStatus,
  recentProjects,
  busyLabel,
  error,
  retryFile,
  onStartProcess,
  onOpenProject,
  onSaveMyStyle,
}: UploadStageProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(retryFile ?? null);
  const [previewUrl, setPreviewUrl] = useState<string>();
  const [previewReady, setPreviewReady] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [presetId, setPresetId] = useState<string>();
  const [styleDraft, setStyleDraft] = useState<StylePreset | null>(null);
  const [whisperModel, setWhisperModel] = useState<"tiny" | "base" | "small">("base");
  const [provider, setProvider] = useState<AIProviderType>("heuristic");
  const [modelName, setModelName] = useState("");
  const [ollamaModelName, setOllamaModelName] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [customInstructions, setCustomInstructions] = useState("");
  const selectedOllamaModel = ollamaModelName || aiStatus?.ollama_models[0] || "";
  const effectivePreset = presetId ?? myStyle?.id ?? "punchy-creator";
  const activeStyle = presets.find((preset) => preset.id === effectivePreset);
  const styleStartingPoint = myStyle ?? activeStyle ?? presets[0];
  const cloudProvider = provider === "gemini" || provider === "openai";
  const engineDescription = cloudProvider
    ? "Sends the transcript to the selected provider."
    : provider === "ollama"
      ? selectedOllamaModel || "Uses Smart Auto when Ollama is unavailable."
      : "Cuts pauses and retakes on this device.";

  useEffect(() => {
    setPreviewReady(false);
    if (!selectedFile) return;
    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);

  const handleFiles = (files: FileList | null) => {
    if (!busyLabel && files?.length) setSelectedFile(files[0]);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedFile || !presets.length || busyLabel) return;
    const selectedModel = provider === "ollama" ? selectedOllamaModel : modelName;
    onStartProcess(selectedFile, presetId, whisperModel, {
      provider,
      model: selectedModel.trim() || undefined,
      api_key: cloudProvider ? apiKey.trim() || undefined : undefined,
      custom_instructions: customInstructions.trim(),
    });
  };

  return (
    <div className="home-shell">
      <header className="home-header">
        <div className="home-header-inner">
          <div className="brand">
            <span className="brand-mark"><Clapperboard size={19} aria-hidden="true" /></span>
            <span>Editor<span className="brand-subtitle"> Studio</span></span>
          </div>
          <button
            type="button"
            className="secondary-btn"
            disabled={!styleStartingPoint || Boolean(busyLabel)}
            onClick={() => setStyleDraft(styleStartingPoint ?? null)}
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            My Style
          </button>
        </div>
      </header>

      <main className="home-main">
        <div className="home-heading">
          <h1>New edit</h1>
          <p>Bring the footage. Editor builds the first cut in your style.</p>
        </div>

        <form className="import-workspace" onSubmit={handleSubmit}>
          <section
            className={`import-stage${dragOver ? " drag-active" : ""}${selectedFile ? " import-selected" : ""}`}
            aria-labelledby="import-heading"
            onDragOver={(event) => {
              event.preventDefault();
              if (!busyLabel) setDragOver(true);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOver(false);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setDragOver(false);
              handleFiles(event.dataTransfer.files);
            }}
          >
            <div className="import-art" aria-hidden="true">
              {previewUrl ? (
                <video
                  key={previewUrl}
                  className={previewReady ? "import-media-ready" : undefined}
                  src={previewUrl}
                  preload="auto"
                  muted
                  playsInline
                  tabIndex={-1}
                  onLoadedData={() => setPreviewReady(true)}
                />
              ) : null}
            </div>
            <div className="import-frame" aria-hidden="true" />
            <div className="import-content">
              <span className="import-icon">
                {selectedFile ? <Film size={23} aria-hidden="true" /> : <Upload size={23} aria-hidden="true" />}
              </span>
              <h2 id="import-heading" title={selectedFile?.name}>
                {selectedFile?.name ?? "Drop your footage"}
              </h2>
              <p>{selectedFile ? `${(selectedFile.size / (1024 * 1024)).toFixed(1)} MB` : "MP4, MOV, MKV, or WebM"}</p>
              <button
                type="button"
                className="import-btn"
                disabled={Boolean(busyLabel)}
                onClick={() => inputRef.current?.click()}
              >
                {selectedFile ? "Change video" : "Choose video"}
                <ArrowRight size={16} aria-hidden="true" />
              </button>
              <input
                ref={inputRef}
                type="file"
                accept="video/*,.mp4,.mov,.mkv,.webm"
                hidden
                disabled={Boolean(busyLabel)}
                onChange={(event) => {
                  handleFiles(event.currentTarget.files);
                  event.currentTarget.value = "";
                }}
              />
            </div>
          </section>

          <section className="setup-panel panel" aria-labelledby="setup-heading">
            <div className="setup-heading">
              <h2 id="setup-heading">Edit setup</h2>
              <span className="format-mark" title="Vertical output"><ScanLine size={15} aria-hidden="true" /> 9:16</span>
            </div>
            <fieldset className="setup-fields" disabled={Boolean(busyLabel)}>
              <div>
                <label className="field-label" htmlFor="import-style">Style</label>
                <div className="preset-select" style={{ "--preset-color": activeStyle?.accent_color } as React.CSSProperties}>
                  <span aria-hidden="true" />
                  <select className="input" id="import-style" value={effectivePreset} onChange={(event) => setPresetId(event.target.value)}>
                    {!presets.length ? <option value="punchy-creator">Loading styles…</option> : null}
                    {presets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="field-label" htmlFor="import-director">Director</label>
                <select className="input" id="import-director" value={provider} onChange={(event) => setProvider(event.target.value as AIProviderType)}>
                  <option value="heuristic">Smart Auto</option>
                  <option value="ollama">Ollama (local)</option>
                  <option value="gemini">Gemini</option>
                  <option value="openai">OpenAI / compatible</option>
                </select>
                <p className="style-help">{engineDescription}</p>
              </div>

              <details className="import-settings">
                <summary><SlidersHorizontal size={15} aria-hidden="true" /> More settings <ChevronDown size={15} className="settings-chevron" aria-hidden="true" /></summary>
                <div className="advanced-fields">
                  {provider === "ollama" ? (
                    <div>
                      <label className="field-label" htmlFor="import-model">Ollama model</label>
                      {aiStatus?.ollama_models.length ? (
                        <select className="input" id="import-model" value={selectedOllamaModel} onChange={(event) => setOllamaModelName(event.target.value)}>
                          {aiStatus.ollama_models.map((model) => <option key={model} value={model}>{model}</option>)}
                        </select>
                      ) : (
                        <input className="input" id="import-model" placeholder="gemma4:e2b" value={selectedOllamaModel} onChange={(event) => setOllamaModelName(event.target.value)} />
                      )}
                    </div>
                  ) : null}
                  {cloudProvider ? (
                    <>
                      <div>
                        <label className="field-label" htmlFor="import-model">Model <span>(optional)</span></label>
                        <input className="input" id="import-model" value={modelName} onChange={(event) => setModelName(event.target.value)} />
                      </div>
                      <div>
                        <label className="field-label" htmlFor="import-api-key">API key</label>
                        <input
                          className="input"
                          id="import-api-key"
                          type="password"
                          autoComplete="off"
                          placeholder={(provider === "gemini" ? aiStatus?.has_gemini_env : aiStatus?.has_openai_env) ? "Using saved key" : "Enter API key"}
                          value={apiKey}
                          onChange={(event) => setApiKey(event.target.value)}
                        />
                      </div>
                    </>
                  ) : null}
                  <div>
                    <label className="field-label" htmlFor="import-whisper">Whisper model</label>
                    <select className="input" id="import-whisper" value={whisperModel} onChange={(event) => setWhisperModel(event.target.value as typeof whisperModel)}>
                      <option value="tiny">Tiny (fastest)</option>
                      <option value="base">Base (balanced)</option>
                      <option value="small">Small (more accurate)</option>
                    </select>
                  </div>
                  <div>
                    <label className="field-label" htmlFor="import-notes">Director notes <span>(optional)</span></label>
                    <textarea className="input style-notes" id="import-notes" rows={2} value={customInstructions} onChange={(event) => setCustomInstructions(event.target.value)} />
                  </div>
                </div>
              </details>
            </fieldset>
            {error ? <div className="error-box" role="alert">{error}</div> : null}
            <button className="primary-btn setup-submit" type="submit" disabled={!selectedFile || !presets.length || Boolean(busyLabel)}>
              {busyLabel ? <span className="spinner" aria-hidden="true" /> : <WandSparkles size={18} aria-hidden="true" />}
              {busyLabel ? <span role="status">{busyLabel}</span> : retryFile && retryFile === selectedFile ? "Retry edit" : "Create first cut"}
            </button>
          </section>
        </form>

        {recentProjects.length ? (
          <section className="recent-section" aria-labelledby="recent-heading">
            <h2 id="recent-heading">Recent edits</h2>
            <div className="recent-list">
              {recentProjects.map((project, index) => (
                <button
                  key={project.project_id}
                  type="button"
                  className="recent-item"
                  onClick={() => onOpenProject(project.project_id)}
                  disabled={Boolean(busyLabel)}
                >
                  <span className="recent-thumb" aria-hidden="true">
                    <Film size={18} />
                    {index < 4 ? (
                      <video muted playsInline tabIndex={-1} preload="metadata" src={`/api/projects/${project.project_id}/rough-cut.mp4#t=0.1`} />
                    ) : null}
                  </span>
                  <span className="recent-info">
                    <strong>{project.hook_title || project.source_filename}</strong>
                    {project.hook_title ? <span className="recent-filename">{project.source_filename}</span> : null}
                    <span className="recent-meta">{project.output_duration.toFixed(1)}s{project.has_export ? " · Exported" : " · Draft"}</span>
                  </span>
                  <ArrowRight className="recent-arrow" size={17} aria-hidden="true" />
                </button>
              ))}
            </div>
          </section>
        ) : null}
      </main>

      {styleDraft ? (
        <MyStyleDialog
          initialStyle={styleDraft}
          onSave={onSaveMyStyle}
          onSaved={() => setPresetId(undefined)}
          onClose={() => setStyleDraft(null)}
        />
      ) : null}
    </div>
  );
}
