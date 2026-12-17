import re
import uuid
from collections import Counter
from threading import Lock
from typing import Literal

from pydantic import BaseModel, Field

from config import DATA_DIR
from models import EditBaseline, EditPlan, SpeechSegment, StylePreset

MEMORY_PATH = DATA_DIR / "editing_memory.json"
_memory_lock = Lock()
_WORD = re.compile(r"[^\W_]+(?:['’-][^\W_]+)*")

StyleField = Literal[
    "caption_style", "caption_position", "words_per_chunk", "accent_color",
    "primary_color", "show_hook_banner", "pause_threshold", "zoom_scale", "punch_in_mode",
]
StyleValue = str | int | float | bool
_STYLE_FIELDS: tuple[StyleField, ...] = (
    "caption_style", "caption_position", "words_per_chunk", "accent_color",
    "primary_color", "show_hook_banner", "pause_threshold", "zoom_scale", "punch_in_mode",
)


class CaptionCorrection(BaseModel):
    source: str
    replacement: str


class EditingMemory(BaseModel):
    captions: dict[str, CaptionCorrection] = Field(default_factory=dict)
    kept_lines: dict[str, str] = Field(default_factory=dict)
    export_feedback: dict[str, dict[StyleField, StyleValue]] = Field(default_factory=dict)


class CorrectionChange(BaseModel):
    action: Literal["remember_caption", "forget_caption", "remember_line", "forget_line"]
    source: str = Field(min_length=1, max_length=1500)
    replacement: str = Field(default="", max_length=150)


class StyleSuggestion(BaseModel):
    field: StyleField
    value: StyleValue
    count: int


class EditingMemoryView(BaseModel):
    captions: list[CaptionCorrection]
    kept_lines: list[str]
    suggestions: list[StyleSuggestion]


def _load_memory() -> EditingMemory:
    try:
        return EditingMemory.model_validate_json(MEMORY_PATH.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return EditingMemory()


def load_memory() -> EditingMemory:
    with _memory_lock:
        return _load_memory()


def _save_memory(memory: EditingMemory) -> None:
    temp = MEMORY_PATH.with_name(f".editing-memory-{uuid.uuid4().hex}.tmp")
    try:
        temp.write_text(memory.model_dump_json(indent=2), encoding="utf-8")
        temp.replace(MEMORY_PATH)
    finally:
        temp.unlink(missing_ok=True)


def _normalize(text: str) -> str:
    return " ".join(_WORD.findall(text.casefold().replace("’", "'")))


def update_memory(change: CorrectionChange) -> EditingMemory:
    key = _normalize(change.source)
    if not key:
        raise ValueError("Enter a word or line to remember.")
    with _memory_lock:
        memory = _load_memory()
        if change.action == "remember_caption":
            if " " in key:
                raise ValueError("Remember one originally transcribed word at a time.")
            replacement_words = list(_WORD.finditer(change.replacement))
            if not replacement_words:
                raise ValueError("Enter the spelling to remember.")
            replacement = change.replacement[replacement_words[0].start():replacement_words[-1].end()]
            memory.captions[key] = CaptionCorrection(source=key, replacement=replacement)
        elif change.action == "forget_caption":
            memory.captions.pop(key, None)
        elif change.action == "remember_line":
            memory.kept_lines[key] = change.source.strip()
        else:
            memory.kept_lines.pop(key, None)
        _save_memory(memory)
        return memory


def apply_caption_corrections(segments: list[SpeechSegment], memory: EditingMemory) -> int:
    count = 0
    if not memory.captions:
        return count
    for segment in segments:
        changed = False
        for word in segment.words:
            original = word.word
            correction = memory.captions.get(_normalize(original))
            if correction is None:
                continue
            matches = list(_WORD.finditer(original))
            if len(matches) != 1:
                continue
            match = matches[0]
            corrected = original[:match.start()] + correction.replacement + original[match.end():]
            if corrected != original:
                word.recognized_word = word.recognized_word or original
                word.word = corrected
                changed = True
                count += 1
        if changed:
            segment.text = " ".join(word.word for word in segment.words)
    return count


def restore_remembered_lines(segments: list[SpeechSegment], memory: EditingMemory) -> int:
    if not memory.kept_lines:
        return 0

    def transcript_keys(segment: SpeechSegment) -> set[str]:
        original = " ".join(word.recognized_word or word.word for word in segment.words)
        return {key for key in (_normalize(segment.text), _normalize(original)) if key}

    kept = {key for segment in segments if segment.keep for key in transcript_keys(segment)}
    restored = 0
    for segment in reversed(segments):
        if segment.keep:
            continue
        keys = transcript_keys(segment)
        if keys.isdisjoint(kept) and not keys.isdisjoint(memory.kept_lines):
            segment.keep = True
            segment.reason = "Kept from a remembered correction"
            kept.update(keys)
            restored += 1
    return restored


def capture_initial_edit(style: StylePreset, segments: list[SpeechSegment]) -> EditBaseline:
    return EditBaseline(
        style=style.model_copy(deep=True),
        zoomed_segment_ids=[segment.id for segment in segments if segment.keep and segment.zoom > 1.01],
    )


def _style_value(style: StylePreset, field: StyleField) -> StyleValue:
    value = getattr(style, field)
    if field in ("accent_color", "primary_color"):
        return value.upper()
    if isinstance(value, float):
        return round(value, 2)
    return value


def record_export_feedback(plan: EditPlan) -> None:
    baseline = plan.initial_edit
    if baseline is None:
        return

    changes: dict[StyleField, StyleValue] = {}
    for field in _STYLE_FIELDS:
        value = _style_value(plan.style, field)
        if value != _style_value(baseline.style, field):
            changes[field] = value

    kept = {segment.id for segment in plan.raw_segments if segment.keep}
    original_zoom = kept.intersection(baseline.zoomed_segment_ids)
    current_zoom = {segment.id for segment in plan.raw_segments if segment.keep and segment.zoom > 1.01}
    removed_zoom = original_zoom - current_zoom
    added_zoom = current_zoom - original_zoom
    if "punch_in_mode" not in changes and removed_zoom and not added_zoom:
        if baseline.style.punch_in_mode == "regular":
            changes["punch_in_mode"] = "key_moments"
        elif baseline.style.punch_in_mode == "key_moments" and not current_zoom:
            changes["punch_in_mode"] = "off"

    with _memory_lock:
        memory = _load_memory()
        if memory.export_feedback.get(plan.project_id, {}) == changes:
            return
        if changes:
            memory.export_feedback[plan.project_id] = changes
        else:
            memory.export_feedback.pop(plan.project_id, None)
        _save_memory(memory)


def memory_view(memory: EditingMemory, style: StylePreset) -> EditingMemoryView:
    counts: dict[StyleField, Counter] = {field: Counter() for field in _STYLE_FIELDS}
    for feedback in memory.export_feedback.values():
        for field, value in feedback.items():
            counts[field][value] += 1

    suggestions = []
    for field, values in counts.items():
        ranked = values.most_common(2)
        if not ranked:
            continue
        value, count = ranked[0]
        if count < 2 or value == _style_value(style, field):
            continue
        if len(ranked) == 2 and ranked[1][1] == count:
            continue
        suggestions.append(StyleSuggestion(field=field, value=value, count=count))
    return EditingMemoryView(
        captions=list(memory.captions.values()),
        kept_lines=list(memory.kept_lines.values()),
        suggestions=suggestions,
    )
