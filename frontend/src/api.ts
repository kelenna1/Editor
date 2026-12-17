import type {
  AIConfig,
  AIStatus,
  CorrectionChange,
  EditPlan,
  EditingMemory,
  ProcessingStage,
  ProjectSummary,
  SpeechSegment,
  StylePreset,
  WordTimestamp,
} from "./types";

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body = await res.text();
    let message = body || `Request failed (${res.status})`;
    try {
      const parsed = JSON.parse(body);
      if (typeof parsed?.detail === "string") message = parsed.detail;
    } catch {
      // keep raw body
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getPresets: () => jsonFetch<StylePreset[]>("/api/presets"),
  getMyStyle: () => jsonFetch<StylePreset | null>("/api/my-style", { cache: "no-store" }),
  saveMyStyle: (style: StylePreset) =>
    jsonFetch<StylePreset>("/api/my-style", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(style),
    }),
  getEditingMemory: () => jsonFetch<EditingMemory>("/api/editing-memory", { cache: "no-store" }),
  changeEditingMemory: (change: CorrectionChange) =>
    jsonFetch<EditingMemory>("/api/editing-memory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(change),
    }),
  getAIStatus: () => jsonFetch<AIStatus>("/api/ai/status"),
  getProjects: () => jsonFetch<ProjectSummary[]>("/api/projects"),
  getProject: (projectId: string) => jsonFetch<EditPlan>(`/api/projects/${projectId}`),
  getProjectProgress: (projectId: string) =>
    jsonFetch<{ stage: ProcessingStage | null }>(`/api/projects/${projectId}/progress`, {
      cache: "no-store",
    }),

  uploadVideo: async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return jsonFetch<{
      project_id: string;
      source_filename: string;
      duration: number;
      width: number;
      height: number;
      fps: number;
      has_audio: boolean;
    }>("/api/projects/upload", {
      method: "POST",
      body: form,
    });
  },

  processProject: (
    projectId: string,
    payload: {
      preset_id?: string;
      whisper_model: "tiny" | "base" | "small";
      ai: AIConfig;
    }
  ) =>
    jsonFetch<EditPlan>(`/api/projects/${projectId}/process`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  rebuildProject: (
    projectId: string,
    payload: {
      raw_segments: SpeechSegment[];
      style: StylePreset;
      hook_title: string;
      ai_notes: string;
      captions_override?: WordTimestamp[];
      show_safe_zones: boolean;
    }
  ) =>
    jsonFetch<EditPlan>(`/api/projects/${projectId}/rebuild`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  exportProject: (
    projectId: string,
    payload: {
      style: StylePreset;
      hook_title: string;
      captions: WordTimestamp[];
    }
  ) =>
    jsonFetch<{
      ok: boolean;
      download_url: string;
      output_path: string;
      duration: number;
      style_suggestion_count: number;
    }>(`/api/projects/${projectId}/export`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
};
