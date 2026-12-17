from typing import List, Literal, Optional
from pydantic import BaseModel, Field


class WordTimestamp(BaseModel):
    id: str
    word: str
    start: float
    end: float
    probability: float = 1.0
    emphasis: bool = False
    recognized_word: Optional[str] = None


class SpeechSegment(BaseModel):
    id: str
    start: float
    end: float
    text: str
    words: List[WordTimestamp]
    keep: bool = True
    zoom: float = 1.0
    reason: str = "Clean speech"


class StylePreset(BaseModel):
    id: str
    name: str
    description: str
    pause_threshold: float = 0.35
    pad_before: float = 0.05
    pad_after: float = 0.07
    caption_style: Literal["pill", "pop", "minimal", "karaoke"] = "pill"
    font_family: str = "Montserrat"
    primary_color: str = "#FFFFFF"
    accent_color: str = "#FACC15"
    background_color: str = "rgba(15, 23, 42, 0.82)"
    caption_position: Literal["lower-middle", "bottom", "center-low"] = "lower-middle"
    words_per_chunk: int = 3
    zoom_scale: float = 1.12
    punch_in_mode: Literal["off", "key_moments", "regular"] = "regular"
    director_notes: str = ""
    show_hook_banner: bool = True
    hook_bg_color: str = "#FACC15"
    hook_text_color: str = "#09090B"
    aspect_fit: Literal["crop", "fit"] = "crop"


class AIConfig(BaseModel):
    provider: Literal["heuristic", "ollama", "gemini", "openai"] = "heuristic"
    model: Optional[str] = None
    api_key: Optional[str] = None
    base_url: Optional[str] = None
    custom_instructions: str = ""


class RemappedSegment(BaseModel):
    id: str
    source_start: float
    source_end: float
    output_start: float
    output_end: float
    zoom: float = 1.0
    text: str


class EditBaseline(BaseModel):
    style: StylePreset
    zoomed_segment_ids: List[str] = Field(default_factory=list)


class EditPlan(BaseModel):
    project_id: str
    source_filename: str
    source_duration: float
    output_duration: float
    preset_id: str
    style: StylePreset
    ai_provider_used: str
    ai_notes: str = ""
    hook_title: str = ""
    raw_segments: List[SpeechSegment] = Field(default_factory=list)
    timeline_segments: List[RemappedSegment] = Field(default_factory=list)
    captions: List[WordTimestamp] = Field(default_factory=list)
    show_safe_zones: bool = True
    initial_edit: Optional[EditBaseline] = None


class ProcessRequest(BaseModel):
    preset_id: Optional[str] = None
    whisper_model: Literal["tiny", "base", "small"] = "base"
    ai: AIConfig = Field(default_factory=AIConfig)


class RebuildCutRequest(BaseModel):
    raw_segments: List[SpeechSegment]
    style: StylePreset
    hook_title: str = ""
    ai_notes: str = ""
    captions_override: Optional[List[WordTimestamp]] = None
    show_safe_zones: bool = True


class ExportRequest(BaseModel):
    style: Optional[StylePreset] = None
    hook_title: Optional[str] = None
    captions: Optional[List[WordTimestamp]] = None
