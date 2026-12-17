import React, { lazy, Suspense, useEffect, useState } from "react";
import { api } from "./api";
import { UploadStage } from "./components/UploadStage";
import type {
  AIConfig,
  AIStatus,
  EditPlan,
  ProcessingStage,
  ProjectDraft,
  ProjectSummary,
  StylePreset,
} from "./types";

const StudioView = lazy(() => import("./components/StudioView").then((module) => ({ default: module.StudioView })));

const PROCESSING_LABELS: Record<ProcessingStage, string> = {
  preparing: "Preparing the clip...",
  transcribing: "Transcribing with Whisper...",
  directing: "Choosing cuts and a hook...",
  building_preview: "Building the preview...",
};

export const App: React.FC = () => {
  const [presets, setPresets] = useState<StylePreset[]>([]);
  const [myStyle, setMyStyle] = useState<StylePreset | null>(null);
  const [aiStatus, setAiStatus] = useState<AIStatus | null>(null);
  const [recentProjects, setRecentProjects] = useState<ProjectSummary[]>([]);
  const [plan, setPlan] = useState<EditPlan | null>(null);
  const [videoVersion, setVideoVersion] = useState<number>(1);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exportUrl, setExportUrl] = useState<string | null>(null);
  const [styleSuggestionCount, setStyleSuggestionCount] = useState(0);
  const [pendingUpload, setPendingUpload] = useState<{ file: File; projectId: string } | null>(null);

  const loadBootstrap = async () => {
    try {
      const [presetList, savedStyle, projects] = await Promise.all([
        api.getPresets(),
        api.getMyStyle(),
        api.getProjects(),
      ]);
      setPresets(presetList);
      setMyStyle(savedStyle);
      setRecentProjects(projects);
    } catch (err) {
      setError(
        err instanceof Error
          ? `Cannot reach Editor backend: ${err.message}`
          : "Cannot reach Editor backend"
      );
    }
  };

  useEffect(() => {
    void loadBootstrap();
    api.getAIStatus().then(setAiStatus).catch(() => {});
  }, []);

  const handleSaveMyStyle = async (style: StylePreset) => {
    const saved = await api.saveMyStyle(style);
    setMyStyle(saved);
    if (styleSuggestionCount) {
      api.getEditingMemory()
        .then((memory) => setStyleSuggestionCount(memory.suggestions.length))
        .catch(() => {});
    }
  };

  const handleStartProcess = async (
    file: File,
    presetId: string | undefined,
    whisperModel: "tiny" | "base" | "small",
    aiConfig: AIConfig
  ) => {
    setError(null);
    setExportUrl(null);
    let watchingProgress = true;
    let progressTimer: number | undefined;

    try {
      let projectId = pendingUpload?.file === file ? pendingUpload.projectId : undefined;
      if (!projectId) {
        setPendingUpload(null);
        setBusyLabel("Uploading raw clip...");
        const uploaded = await api.uploadVideo(file);
        projectId = uploaded.project_id;
        setPendingUpload({ file, projectId });
      }

      const watchProgress = async (id: string) => {
        const progress = await api.getProjectProgress(id).catch(() => null);
        if (!watchingProgress) return;
        if (progress?.stage) setBusyLabel(PROCESSING_LABELS[progress.stage]);
        progressTimer = window.setTimeout(() => void watchProgress(id), 600);
      };

      setBusyLabel(PROCESSING_LABELS.preparing);
      const processing = api.processProject(projectId, {
        preset_id: presetId,
        whisper_model: whisperModel,
        ai: aiConfig,
      });
      void watchProgress(projectId);
      const result = await processing;

      setPendingUpload(null);
      setPlan(result);
      setVideoVersion((v) => v + 1);
      api.getProjects().then(setRecentProjects).catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Processing failed");
    } finally {
      watchingProgress = false;
      window.clearTimeout(progressTimer);
      setBusyLabel(null);
    }
  };

  const handleOpenProject = async (projectId: string) => {
    setError(null);
    setExportUrl(null);
    setStyleSuggestionCount(0);
    try {
      setBusyLabel("Loading project...");
      const loaded = await api.getProject(projectId);
      setPlan(loaded);
      setVideoVersion((v) => v + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to open project");
    } finally {
      setBusyLabel(null);
    }
  };

  const rebuildRoughCut = async (project: EditPlan, draft: ProjectDraft) => {
    const { captions, ...cut } = draft;
    const updated = await api.rebuildProject(project.project_id, {
      ...cut,
      ai_notes: project.ai_notes,
      captions_override: captions,
    });
    setPlan(updated);
    setVideoVersion((v) => v + 1);
    return updated;
  };

  const handleRebuild = async (draft: ProjectDraft) => {
    if (!plan) return;
    setError(null);
    setExportUrl(null);
    try {
      setBusyLabel("Rebuilding rough cut...");
      await rebuildRoughCut(plan, draft);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rebuild failed");
    } finally {
      setBusyLabel(null);
    }
  };

  const handleExport = async (draft: ProjectDraft, cutsDirty: boolean) => {
    if (!plan) return;
    setError(null);
    setExportUrl(null);
    try {
      let currentDraft = draft;
      if (cutsDirty) {
        setBusyLabel("Applying changes to the cut...");
        currentDraft = await rebuildRoughCut(plan, draft);
      }
      setBusyLabel("Rendering final MP4...");
      const res = await api.exportProject(plan.project_id, {
        style: currentDraft.style,
        hook_title: currentDraft.hook_title,
        captions: currentDraft.captions,
      });
      setExportUrl(res.download_url);
      setStyleSuggestionCount(res.style_suggestion_count ?? 0);
      api.getProjects().then(setRecentProjects).catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed");
    } finally {
      setBusyLabel(null);
    }
  };

  const availablePresets = myStyle ? [myStyle, ...presets] : presets;

  if (plan) {
    return (
      <Suspense fallback={<main className="studio-loading" role="status">Opening the studio…</main>}>
        <StudioView
          key={plan.project_id}
          plan={plan}
          presets={availablePresets}
          videoVersion={videoVersion}
          busyLabel={busyLabel}
          error={error}
          exportUrl={exportUrl}
          styleSuggestionCount={styleSuggestionCount}
          onBack={() => {
            setPlan(null);
            setExportUrl(null);
            setStyleSuggestionCount(0);
            setError(null);
          }}
          onRebuild={handleRebuild}
          onExport={handleExport}
          onDraftChange={() => setExportUrl(null)}
          onSaveMyStyle={handleSaveMyStyle}
        />
      </Suspense>
    );
  }

  return (
    <UploadStage
      presets={availablePresets}
      myStyle={myStyle}
      aiStatus={aiStatus}
      recentProjects={recentProjects}
      busyLabel={busyLabel}
      error={error}
      retryFile={pendingUpload?.file}
      onStartProcess={handleStartProcess}
      onOpenProject={handleOpenProject}
      onSaveMyStyle={handleSaveMyStyle}
    />
  );
};
