import logging
import re
import wave
from bisect import bisect_right
from pathlib import Path
from typing import Dict, List

import numpy as np
from faster_whisper import WhisperModel
from faster_whisper.vad import VadOptions, get_speech_timestamps

from models import SpeechSegment, WordTimestamp

_MODEL_CACHE: Dict[str, WhisperModel] = {}
_SAMPLE_RATE = 16000
_LONG_WORD_SECONDS = 0.8
logger = logging.getLogger(__name__)

FILLER_WORDS = {"um", "uh", "erm", "ah", "uhh", "umm", "hmm"}


def _get_device_and_compute() -> tuple[str, str]:
    try:
        import ctranslate2

        if ctranslate2.get_cuda_device_count() > 0:
            return "cuda", "float16"
    except Exception:
        pass
    return "cpu", "int8"


def get_whisper_model(model_size: str = "base") -> WhisperModel:
    if model_size not in _MODEL_CACHE:
        device, compute_type = _get_device_and_compute()
        _MODEL_CACHE[model_size] = WhisperModel(
            model_size,
            device=device,
            compute_type=compute_type,
        )
    return _MODEL_CACHE[model_size]


def transcribe_audio(
    wav_path: Path,
    model_size: str = "base",
    pause_threshold: float = 0.35,
) -> List[SpeechSegment]:
    # FFmpeg already supplies the PCM format Whisper needs. Pass samples directly.
    with wave.open(str(wav_path), "rb") as wav_file:
        if (wav_file.getnchannels(), wav_file.getsampwidth(), wav_file.getframerate()) != (1, 2, _SAMPLE_RATE):
            raise ValueError("Expected 16 kHz mono PCM audio from FFmpeg.")
        pcm = wav_file.readframes(wav_file.getnframes())
    audio = np.frombuffer(pcm, dtype="<i2").astype(np.float32)
    audio /= 32768.0

    model = get_whisper_model(model_size)

    try:
        segments_iter, _info = model.transcribe(
            audio,
            word_timestamps=True,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 250},
        )
        raw_segments = list(segments_iter)
    except Exception:
        segments_iter, _info = model.transcribe(
            audio,
            word_timestamps=True,
            vad_filter=False,
        )
        raw_segments = list(segments_iter)

    words: List[WordTimestamp] = []
    word_idx = 0
    for seg in raw_segments:
        if not seg.words:
            continue
        for w in seg.words:
            cleaned = w.word.strip()
            if not cleaned:
                continue
            start = max(0.0, float(w.start))
            end = max(start + 0.04, float(w.end))
            words.append(
                WordTimestamp(
                    id=f"w_{word_idx}",
                    word=cleaned,
                    start=round(start, 3),
                    end=round(end, 3),
                    probability=round(float(getattr(w, "probability", 1.0)), 3),
                    emphasis=False,
                )
            )
            word_idx += 1

    segments = group_words_into_segments(words, pause_threshold=pause_threshold)
    _align_long_captions(segments, audio)
    return segments


def _align_long_captions(segments: List[SpeechSegment], audio: np.ndarray) -> None:
    long_words = [
        word
        for segment in segments
        for word in segment.words
        if word.end - word.start >= _LONG_WORD_SECONDS
    ]
    if not long_words:
        return

    try:
        speech = get_speech_timestamps(
            audio,
            VadOptions(min_silence_duration_ms=250, speech_pad_ms=75),
            sampling_rate=_SAMPLE_RATE,
        )
    except Exception:
        logger.warning("Could not align captions to speech in the clip.", exc_info=True)
        return

    starts = [chunk["start"] / _SAMPLE_RATE for chunk in speech]
    ends = [chunk["end"] / _SAMPLE_RATE for chunk in speech]
    for word in long_words:
        index = bisect_right(ends, word.start)
        if index == len(speech):
            continue
        if index + 1 < len(speech) and starts[index + 1] < word.end:
            continue

        start = max(word.start, starts[index])
        end = min(word.end, ends[index])
        if end - start < 0.08:
            continue

        # Keep the original speech segment bounds for editing the footage.
        word.start = round(start, 3)
        word.end = round(end, 3)


def group_words_into_segments(
    words: List[WordTimestamp],
    pause_threshold: float = 0.35,
) -> List[SpeechSegment]:
    if not words:
        return []

    grouped: List[List[WordTimestamp]] = []
    current: List[WordTimestamp] = [words[0]]

    for w in words[1:]:
        prev = current[-1]
        gap = w.start - prev.end
        prev_ends_sentence = bool(re.search(r"[.!?]$", prev.word))
        chunk_duration = prev.end - current[0].start

        should_split = (
            gap >= pause_threshold
            or (prev_ends_sentence and len(current) >= 4)
            or (chunk_duration >= 4.2 and len(current) >= 6)
        )
        if should_split:
            grouped.append(current)
            current = [w]
        else:
            current.append(w)

    if current:
        grouped.append(current)

    speech_segments: List[SpeechSegment] = []
    for idx, chunk in enumerate(grouped):
        text = " ".join(w.word for w in chunk).strip()
        lower_tokens = [re.sub(r"[^\w']", "", w.word.lower()) for w in chunk]
        is_filler_only = bool(lower_tokens) and all(tok in FILLER_WORDS for tok in lower_tokens)

        speech_segments.append(
            SpeechSegment(
                id=f"seg_{idx}",
                start=chunk[0].start,
                end=chunk[-1].end,
                text=text,
                words=chunk,
                keep=not is_filler_only,
                zoom=1.0,
                reason="Filler word removed" if is_filler_only else "Clean speech",
            )
        )

    return speech_segments
