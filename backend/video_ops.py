import re
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import List, Tuple
import imageio_ffmpeg
from config import TARGET_FPS, TARGET_HEIGHT, TARGET_WIDTH
from models import RemappedSegment, SpeechSegment, StylePreset, WordTimestamp


def get_ffmpeg_exe() -> str:
    system_ffmpeg = shutil.which("ffmpeg")
    if system_ffmpeg:
        return system_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


@dataclass
class VideoMetadata:
    duration: float
    width: int
    height: int
    fps: float
    has_audio: bool


def probe_video(video_path: Path) -> VideoMetadata:
    ffmpeg = get_ffmpeg_exe()
    proc = subprocess.run(
        [ffmpeg, "-i", str(video_path)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    info = proc.stderr or ""

    duration = 0.0
    dur_match = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", info)
    if dur_match:
        h, m, s = dur_match.groups()
        duration = int(h) * 3600 + int(m) * 60 + float(s)

    width, height = 1080, 1920
    res_match = re.search(r"Video:.*?,\s*(\d{2,5})x(\d{2,5})", info)
    if res_match:
        width = int(res_match.group(1))
        height = int(res_match.group(2))

    fps = 30.0
    fps_match = re.search(r"(\d+(?:\.\d+)?)\s*fps", info)
    if fps_match:
        fps = float(fps_match.group(1))

    has_audio = bool(re.search(r"Stream #\d+:\d+.*Audio:", info))

    return VideoMetadata(
        duration=round(duration, 3),
        width=width,
        height=height,
        fps=fps,
        has_audio=has_audio,
    )


def extract_audio_wav(video_path: Path, wav_path: Path) -> None:
    ffmpeg = get_ffmpeg_exe()
    cmd = [
        ffmpeg,
        "-y",
        "-i",
        str(video_path),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "pcm_s16le",
        str(wav_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if proc.returncode != 0:
        raise RuntimeError(f"FFmpeg audio extraction failed:\n{proc.stderr[-800:]}")


def _snap_to_frame(seconds: float, fps: int = TARGET_FPS) -> float:
    return round(round(seconds * fps) / fps, 6)


def _merge_kept_segments(
    raw_segments: List[SpeechSegment],
    style: StylePreset,
    source_duration: float,
) -> List[dict]:
    spans: List[dict] = []
    previous_kept_index = -2
    for index, seg in enumerate(raw_segments):
        if not seg.keep:
            continue

        s_start = max(0.0, seg.start - style.pad_before)
        s_end = seg.end + style.pad_after
        if source_duration > 0:
            s_end = min(source_duration, s_end)
        if index > 0 and not raw_segments[index - 1].keep:
            s_start = max(s_start, min(seg.start, raw_segments[index - 1].end))
        if index + 1 < len(raw_segments) and not raw_segments[index + 1].keep:
            s_end = min(s_end, max(seg.end, raw_segments[index + 1].start))

        s_start = _snap_to_frame(s_start)
        s_end = _snap_to_frame(s_end)
        if s_end <= s_start:
            continue

        if spans and index == previous_kept_index + 1:
            previous_span = spans[-1]
            pause = seg.start - previous_span["segments"][-1].end
            if pause < style.pause_threshold or s_start <= previous_span["end"]:
                previous_span["end"] = max(previous_span["end"], s_end)
                previous_span["segments"].append(seg)
                previous_kept_index = index
                continue

        spans.append({"id": seg.id, "start": s_start, "end": s_end, "segments": [seg]})
        previous_kept_index = index
    return spans


def build_rough_cut(
    source_path: Path,
    output_path: Path,
    raw_segments: List[SpeechSegment],
    style: StylePreset,
    meta: VideoMetadata,
) -> Tuple[List[RemappedSegment], List[WordTimestamp], float]:
    """
    Cuts & normalizes the raw video according to kept segments, outputting a constant-FPS
    1080x1920 MP4 with loudnorm audio and frame-exact remapped captions.
    """
    ffmpeg = get_ffmpeg_exe()
    spans = _merge_kept_segments(raw_segments, style, meta.duration)

    # Fallback: if nothing kept, keep the whole video as one span
    if not spans:
        end_t = _snap_to_frame(meta.duration if meta.duration > 0 else 5.0)
        spans = [{"id": "seg_all", "start": 0.0, "end": end_t, "segments": []}]

    # Base vertical scaling filter
    if style.aspect_fit == "fit":
        base_scale = (
            f"fps={TARGET_FPS},"
            f"scale={TARGET_WIDTH}:{TARGET_HEIGHT}:force_original_aspect_ratio=decrease,"
            f"pad={TARGET_WIDTH}:{TARGET_HEIGHT}:(ow-iw)/2:(oh-ih)/2:color=black,"
            f"setsar=1"
        )
    else:
        base_scale = (
            f"fps={TARGET_FPS},"
            f"scale={TARGET_WIDTH}:{TARGET_HEIGHT}:force_original_aspect_ratio=increase,"
            f"crop={TARGET_WIDTH}:{TARGET_HEIGHT},"
            f"setsar=1"
        )

    n = len(spans)
    filter_parts: List[str] = []

    if n == 1:
        filter_parts.append(f"[0:v]{base_scale},trim=start={spans[0]['start']}:end={spans[0]['end']},setpts=PTS-STARTPTS[vout]")
        if meta.has_audio:
            filter_parts.append(
                f"[0:a]atrim=start={spans[0]['start']}:end={spans[0]['end']},asetpts=PTS-STARTPTS,"
                f"loudnorm=I=-14:TP=-1.5:LRA=11[aout]"
            )
    else:
        v_labels = "".join(f"[vpre{i}]" for i in range(n))
        filter_parts.append(f"[0:v]{base_scale},split={n}{v_labels}")

        if meta.has_audio:
            a_labels = "".join(f"[apre{i}]" for i in range(n))
            filter_parts.append(f"[0:a]asplit={n}{a_labels}")

        concat_inputs = []
        for i, sp in enumerate(spans):
            filter_parts.append(
                f"[vpre{i}]trim=start={sp['start']}:end={sp['end']},setpts=PTS-STARTPTS[v{i}]"
            )
            if meta.has_audio:
                filter_parts.append(
                    f"[apre{i}]atrim=start={sp['start']}:end={sp['end']},asetpts=PTS-STARTPTS[a{i}]"
                )
                concat_inputs.append(f"[v{i}][a{i}]")
            else:
                concat_inputs.append(f"[v{i}]")

        if meta.has_audio:
            filter_parts.append(f"{''.join(concat_inputs)}concat=n={n}:v=1:a=1[vout][aconcat]")
            filter_parts.append("[aconcat]loudnorm=I=-14:TP=-1.5:LRA=11[aout]")
        else:
            filter_parts.append(f"{''.join(concat_inputs)}concat=n={n}:v=1:a=0[vout]")

    filter_complex = ";".join(filter_parts)

    cmd = [
        ffmpeg,
        "-y",
        "-i",
        str(source_path),
        "-filter_complex",
        filter_complex,
        "-map",
        "[vout]",
    ]
    if meta.has_audio:
        cmd.extend(["-map", "[aout]", "-c:a", "aac", "-b:a", "192k"])
    else:
        cmd.extend(["-an"])

    cmd.extend(
        [
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            str(output_path),
        ]
    )

    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if proc.returncode != 0:
        raise RuntimeError(f"FFmpeg rough-cut failed:\n{proc.stderr[-1200:]}")

    # Remap segments & word timestamps cleanly using frame-snapped cumulative offset
    timeline_segments: List[RemappedSegment] = []
    remapped_words: List[WordTimestamp] = []
    cursor = 0.0

    for sp in spans:
        span_dur = round(sp["end"] - sp["start"], 6)
        segments = sp["segments"]
        section_start = sp["start"]
        for index, seg in enumerate(segments or [None]):
            section_end = sp["end"]
            if index + 1 < len(segments):
                next_start = _snap_to_frame(segments[index + 1].start)
                section_end = min(section_end, max(section_start, next_start))
            if section_end > section_start:
                timeline_segments.append(
                    RemappedSegment(
                        id=seg.id if seg else sp["id"],
                        source_start=section_start,
                        source_end=section_end,
                        output_start=round(cursor + section_start - sp["start"], 3),
                        output_end=round(cursor + section_end - sp["start"], 3),
                        zoom=seg.zoom if seg else 1.0,
                        text=seg.text if seg else "",
                    )
                )
            section_start = section_end

        for seg in segments:
            for w in seg.words:
                start = round(max(cursor, cursor + w.start - sp["start"]), 3)
                end = round(min(cursor + span_dur, cursor + w.end - sp["start"]), 3)
                if end <= start:
                    continue
                remapped_words.append(
                    WordTimestamp(
                        id=w.id,
                        word=w.word,
                        start=start,
                        end=end,
                        probability=w.probability,
                        emphasis=w.emphasis,
                        recognized_word=w.recognized_word,
                    )
                )

        cursor += span_dur

    output_meta = probe_video(output_path)
    final_duration = output_meta.duration if output_meta.duration > 0 else round(cursor, 3)
    return timeline_segments, remapped_words, final_duration
