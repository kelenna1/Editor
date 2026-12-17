export type CaptionStyleType = "pill" | "pop" | "minimal" | "karaoke";
export type CaptionPositionType = "lower-middle" | "bottom" | "center-low";
export type AspectFitType = "crop" | "fit";
export type PunchInMode = "off" | "key_moments" | "regular";
export type AIProviderType = "heuristic" | "ollama" | "gemini" | "openai";

export interface WordTimestamp {
  id: string;
  word: string;
  start: number;
  end: number;
  probability: number;
  emphasis: boolean;
  recognized_word?: string | null;
}

export interface SpeechSegment {
  id: string;
  start: number;
  end: number;
  text: string;
  words: WordTimestamp[];
  keep: boolean;
  zoom: number;
  reason: string;
}

export interface StylePreset {
  id: string;
  name: string;
  description: string;
  pause_threshold: number;
  pad_before: number;
  pad_after: number;
  caption_style: CaptionStyleType;
  font_family: string;
  primary_color: string;
  accent_color: string;
  background_color: string;
  caption_position: CaptionPositionType;
  words_per_chunk: number;
  zoom_scale: number;
  punch_in_mode: PunchInMode;
  director_notes: string;
  show_hook_banner: boolean;
  hook_bg_color: string;
  hook_text_color: string;
  aspect_fit: AspectFitType;
}

type LearnedStyleField =
  | "caption_style"
  | "caption_position"
  | "words_per_chunk"
  | "accent_color"
  | "primary_color"
  | "show_hook_banner"
  | "pause_threshold"
  | "zoom_scale"
  | "punch_in_mode";

export type StyleSuggestion = {
  [Field in LearnedStyleField]: { field: Field; value: StylePreset[Field]; count: number };
}[LearnedStyleField];

export interface EditingMemory {
  captions: { source: string; replacement: string }[];
  kept_lines: string[];
  suggestions: StyleSuggestion[];
}

export type CorrectionChange =
  | { action: "remember_caption"; source: string; replacement: string }
  | { action: "forget_caption" | "remember_line" | "forget_line"; source: string };

export interface AIConfig {
  provider: AIProviderType;
  model?: string;
  api_key?: string;
  base_url?: string;
  custom_instructions: string;
}

export interface RemappedSegment {
  id: string;
  source_start: number;
  source_end: number;
  output_start: number;
  output_end: number;
  zoom: number;
  text: string;
}

export interface EditPlan {
  project_id: string;
  source_filename: string;
  source_duration: number;
  output_duration: number;
  preset_id: string;
  style: StylePreset;
  ai_provider_used: string;
  ai_notes: string;
  hook_title: string;
  raw_segments: SpeechSegment[];
  timeline_segments: RemappedSegment[];
  captions: WordTimestamp[];
  show_safe_zones: boolean;
}

export type ProjectDraft = Pick<
  EditPlan,
  "raw_segments" | "style" | "hook_title" | "captions" | "show_safe_zones"
>;

export type ProcessingStage = "preparing" | "transcribing" | "directing" | "building_preview";

export interface AIStatus {
  ollama_running: boolean;
  ollama_models: string[];
  has_gemini_env: boolean;
  has_openai_env: boolean;
}

export interface ProjectSummary {
  project_id: string;
  source_filename: string;
  output_duration: number;
  preset_id: string;
  hook_title: string;
  has_export: boolean;
}

export type ShortFormVideoProps = {
  videoSrc: string;
  durationInFrames: number;
  fps: number;
  width: number;
  height: number;
  style: StylePreset;
  hookTitle: string;
  timelineSegments: RemappedSegment[];
  captions: WordTimestamp[];
  showSafeZones: boolean;
};
