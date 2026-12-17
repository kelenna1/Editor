import json
import os
import re
from typing import Any, Dict, List, Optional, Tuple
import httpx
from models import AIConfig, SpeechSegment, StylePreset

FILLER_TOKENS = {"um", "uh", "erm", "ah", "uhh", "umm", "hmm", "like"}
STOP_WORDS = {
    "the", "a", "an", "and", "or", "but", "in", "on", "at", "to", "for",
    "of", "with", "is", "are", "was", "were", "be", "it", "this", "that",
    "i", "you", "we", "they", "so", "just", "very", "really",
}
_KEY_STATEMENT_CUES = re.compile(r"\d|\b(?:here['’]s why|the point|what matters)\b", re.IGNORECASE)
_PUNCH_IN_RULES = {
    "off": "Return an empty zoom_ids list.",
    "key_moments": "Use zoom_ids only for important statements, with at least two kept segments between punch-ins.",
    "regular": "Use zoom_ids for regular punch-ins, with at least one kept segment between them.",
}


def _normalize_tokens(text: str) -> List[str]:
    return [tok for tok in re.findall(r"[a-z0-9']+", text.lower()) if tok not in FILLER_TOKENS]


def _looks_like_retake(prev_seg: SpeechSegment, next_seg: SpeechSegment) -> bool:
    prev_toks = _normalize_tokens(prev_seg.text)
    next_toks = _normalize_tokens(next_seg.text)
    if not prev_toks or len(prev_toks) >= len(next_toks):
        return False
    if prev_toks != next_toks[:len(prev_toks)] or next_seg.start - prev_seg.end > 1.5:
        return False

    previous_line = prev_seg.text.rstrip()
    if previous_line.endswith(("...", "…", "—", "-")):
        return True
    return len(prev_toks) <= 2 and not previous_line.endswith((".", "!", "?"))


def _generate_hook_title(segments: List[SpeechSegment]) -> str:
    kept = [s for s in segments if s.keep]
    if not kept:
        return ""
    words = kept[0].text.split()
    cleaned = [re.sub(r"[,.;:!?]+$", "", w) for w in words[:6]]
    title = " ".join(cleaned).strip()
    return title.upper() if title else ""


def _apply_punch_ins(
    segments: List[SpeechSegment],
    style: StylePreset,
    suggested_ids: set[str] | None = None,
) -> None:
    mode = style.punch_in_mode
    minimum_spacing = 3 if mode == "key_moments" else 2
    kept_index = 0
    last_zoom = -minimum_spacing
    for seg in segments:
        seg.zoom = 1.0
        if not seg.keep or mode == "off":
            continue
        if suggested_ids is not None:
            chosen = seg.id in suggested_ids
        elif mode == "key_moments":
            chosen = bool(_KEY_STATEMENT_CUES.search(seg.text))
        else:
            chosen = kept_index % 2 == 1

        if chosen and kept_index - last_zoom >= minimum_spacing:
            seg.zoom = style.zoom_scale
            last_zoom = kept_index
        kept_index += 1


def apply_heuristic_director(
    segments: List[SpeechSegment],
    style: StylePreset,
) -> Tuple[List[SpeechSegment], str, str]:
    updated = [seg.model_copy(deep=True) for seg in segments]
    retake_count = 0

    for i in range(len(updated) - 1):
        curr = updated[i]
        nxt = updated[i + 1]
        if not curr.keep or not nxt.keep:
            continue
        if _looks_like_retake(curr, nxt):
            curr.keep = False
            curr.reason = "Retake / false start removed"
            retake_count += 1

    _apply_punch_ins(updated, style)
    for seg in updated:
        if not seg.keep:
            continue

        # Pick 1-2 meaningful emphasis words per segment
        emphasized = 0
        for w in seg.words:
            clean = re.sub(r"[^\w']", "", w.word.lower())
            is_number = any(ch.isdigit() for ch in clean)
            if (is_number or (len(clean) >= 6 and clean not in STOP_WORDS)) and emphasized < 2:
                w.emphasis = True
                emphasized += 1
            else:
                w.emphasis = False

    kept_count = sum(1 for s in updated if s.keep)
    dropped_count = len(updated) - kept_count
    notes = (
        f"Heuristic Director kept {kept_count}/{len(updated)} segments "
        f"(trimmed {dropped_count} filler/retake segments, {retake_count} detected retakes)."
    )
    hook_title = _generate_hook_title(updated) if style.show_hook_banner else ""
    return updated, hook_title, notes


def _build_director_prompt(
    segments: List[SpeechSegment],
    style: StylePreset,
    custom_instructions: str,
) -> str:
    compact_segments = [
        {
            "id": seg.id,
            "start": seg.start,
            "end": seg.end,
            "text": seg.text,
            "words": [{"id": w.id, "word": w.word} for w in seg.words],
        }
        for seg in segments
    ]

    return (
        "You are an expert short-form video editor (TikTok / Reels / YouTube Shorts).\n"
        "Analyze the transcribed speech segments from a raw talking-head recording and produce a tight, engaging edit.\n\n"
        f"Style Preset: {style.name} — {style.description}\n"
        f"Pauses below {style.pause_threshold:.2f} seconds are preserved between kept lines.\n"
        f"Saved Director Notes: {style.director_notes or 'None'}\n"
        f"Notes for this clip (take precedence over saved notes): {custom_instructions or 'None'}\n\n"
        "Rules:\n"
        "1. Remove filler-only segments, incomplete false starts, and obvious retakes of the same statement.\n"
        "2. Keep intentional repetition and every distinct point, including differences in names, numbers, or meaning. When unsure whether to cut a line, keep it.\n"
        f"3. {_PUNCH_IN_RULES[style.punch_in_mode]}\n"
        "4. Pick impactful key words (`emphasis_word_ids`) — 1-2 per segment — to highlight in the accent color.\n"
        "5. Write a short, punchy 3-6 word `hook_title` in ALL CAPS summarizing the video hook.\n"
        "6. Return STRICT JSON ONLY matching this exact schema:\n"
        "{\n"
        '  "keep_ids": ["seg_0", ...],\n'
        '  "drop_reasons": {"seg_1": "Retake of opening line"},\n'
        '  "zoom_ids": [],\n'
        '  "emphasis_word_ids": ["w_3", ...],\n'
        '  "hook_title": "SHORT PUNCHY HOOK",\n'
        '  "notes": "Brief 1-2 sentence summary of editing choices."\n'
        "}\n\n"
        f"Transcript Segments:\n{json.dumps(compact_segments, ensure_ascii=False)}"
    )


def _extract_json_object(raw_text: str) -> Dict[str, Any]:
    text = raw_text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        match = re.search(r"\{[\s\S]*\}", text)
        if not match:
            raise ValueError("No JSON object found in AI response")
        return json.loads(match.group(0))


def _apply_ai_decision(
    segments: List[SpeechSegment],
    style: StylePreset,
    decision: Dict[str, Any],
    provider_label: str,
) -> Tuple[List[SpeechSegment], str, str]:
    updated = [seg.model_copy(deep=True) for seg in segments]
    valid_seg_ids = {s.id for s in updated}

    keep_raw = decision.get("keep_ids")
    if isinstance(keep_raw, list) and any(sid in valid_seg_ids for sid in keep_raw):
        keep_set = {sid for sid in keep_raw if sid in valid_seg_ids}
    else:
        keep_set = {s.id for s in updated if s.keep}

    # Never drop every single segment accidentally
    if not keep_set and updated:
        keep_set = {s.id for s in updated}

    zoom_set = set(decision.get("zoom_ids") or [])
    emphasis_set = set(decision.get("emphasis_word_ids") or [])
    drop_reasons = decision.get("drop_reasons") or {}

    for seg in updated:
        seg.keep = seg.id in keep_set
        if seg.keep:
            seg.reason = "Kept by AI Director"
            for w in seg.words:
                w.emphasis = w.id in emphasis_set
        else:
            seg.reason = str(drop_reasons.get(seg.id) or "Cut by AI Director")
            for w in seg.words:
                w.emphasis = False

    _apply_punch_ins(updated, style, zoom_set)
    hook_title = str(decision.get("hook_title") or "").strip()
    if not hook_title and style.show_hook_banner:
        hook_title = _generate_hook_title(updated)

    notes = str(decision.get("notes") or f"{provider_label} edited {len(keep_set)}/{len(updated)} segments.").strip()
    return updated, hook_title, notes


async def _call_ollama(prompt: str, model: str, base_url: Optional[str]) -> Dict[str, Any]:
    url = (base_url or "http://localhost:11434").rstrip("/") + "/api/chat"
    payload = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "format": "json",
        "think": False,
        "stream": False,
        "options": {"temperature": 0.2},
    }
    async with httpx.AsyncClient(timeout=90.0) as client:
        resp = await client.post(url, json=payload)
        resp.raise_for_status()
        data = resp.json()
        content = data.get("message", {}).get("content", "")
        return _extract_json_object(content)


async def _call_gemini(prompt: str, model: str, api_key: str) -> Dict[str, Any]:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.2,
            "responseMimeType": "application/json",
        },
    }
    async with httpx.AsyncClient(timeout=60.0) as client:
        resp = await client.post(url, params={"key": api_key}, json=payload)
        resp.raise_for_status()
        data = resp.json()
        text = data["candidates"][0]["content"]["parts"][0]["text"]
        return _extract_json_object(text)


async def _call_openai(
    prompt: str,
    model: str,
    api_key: str,
    base_url: Optional[str],
) -> Dict[str, Any]:
    url = (base_url or "https://api.openai.com/v1").rstrip("/") + "/chat/completions"
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    payload = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0.2,
        "response_format": {"type": "json_object"},
    }
    async with httpx.AsyncClient(timeout=60.0) as client:
        resp = await client.post(url, headers=headers, json=payload)
        resp.raise_for_status()
        data = resp.json()
        text = data["choices"][0]["message"]["content"]
        return _extract_json_object(text)


async def run_ai_director(
    segments: List[SpeechSegment],
    style: StylePreset,
    ai_config: AIConfig,
) -> Tuple[List[SpeechSegment], str, str, str]:
    """Returns (updated_segments, hook_title, ai_notes, provider_used)."""
    if not segments:
        return [], "", "No speech detected in clip.", "heuristic"

    provider = ai_config.provider
    if provider == "heuristic":
        segs, hook, notes = apply_heuristic_director(segments, style)
        return segs, hook, notes, "heuristic"

    prompt = _build_director_prompt(segments, style, ai_config.custom_instructions)

    try:
        if provider == "ollama":
            model = ai_config.model or "qwen2.5:7b"
            decision = await _call_ollama(prompt, model=model, base_url=ai_config.base_url)
            segs, hook, notes = _apply_ai_decision(segments, style, decision, f"Ollama ({model})")
            return segs, hook, notes, f"ollama:{model}"

        if provider == "gemini":
            api_key = ai_config.api_key or os.getenv("GEMINI_API_KEY", "")
            if not api_key:
                raise ValueError("Missing Gemini API key")
            model = ai_config.model or "gemini-2.5-flash"
            decision = await _call_gemini(prompt, model=model, api_key=api_key)
            segs, hook, notes = _apply_ai_decision(segments, style, decision, f"Gemini ({model})")
            return segs, hook, notes, f"gemini:{model}"

        if provider == "openai":
            api_key = ai_config.api_key or os.getenv("OPENAI_API_KEY", "")
            if not api_key:
                raise ValueError("Missing OpenAI API key")
            model = ai_config.model or "gpt-4o-mini"
            decision = await _call_openai(
                prompt,
                model=model,
                api_key=api_key,
                base_url=ai_config.base_url,
            )
            segs, hook, notes = _apply_ai_decision(segments, style, decision, f"OpenAI ({model})")
            return segs, hook, notes, f"openai:{model}"

    except Exception as exc:
        segs, hook, notes = apply_heuristic_director(segments, style)
        fallback_note = f"{provider} failed ({exc}); fell back to Heuristic Director. {notes}"
        return segs, hook, fallback_note, f"heuristic (fallback from {provider})"

    segs, hook, notes = apply_heuristic_director(segments, style)
    return segs, hook, notes, "heuristic"
