import json
import logging
import os
import shutil
import subprocess
import uuid
from pathlib import Path
from typing import List, Literal
from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError
from starlette.concurrency import run_in_threadpool
import httpx

from config import PROJECT_ROOT, PROJECTS_DIR, STYLE_PRESETS, TARGET_FPS, TARGET_HEIGHT, TARGET_WIDTH
from director import run_ai_director
from editing_memory import (
    CorrectionChange,
    EditingMemory,
    EditingMemoryView,
    apply_caption_corrections,
    capture_initial_edit,
    load_memory,
    memory_view,
    record_export_feedback,
    restore_remembered_lines,
    update_memory,
)
from models import EditPlan, ExportRequest, ProcessRequest, RebuildCutRequest, StylePreset
from style_profile import MY_STYLE_ID, load_my_style, save_my_style
from transcriber import transcribe_audio
from video_ops import build_rough_cut, extract_audio_wav, probe_video

load_dotenv(PROJECT_ROOT / ".env")

app = FastAPI(title="Editor Studio API", version="0.1.0")
logger = logging.getLogger(__name__)
frontend_dist = PROJECT_ROOT / "frontend" / "dist"
has_studio_ui = (frontend_dist / "index.html").is_file()

ProcessingStage = Literal["preparing", "transcribing", "directing", "building_preview"]
_processing_stages: dict[Path, ProcessingStage] = {}
_processing_errors = {
    "preparing": "Could not prepare the clip. Check that the video plays and try again.",
    "transcribing": "Whisper could not transcribe the clip. Retry the edit or try a different Whisper size.",
    "directing": "The director could not generate an edit. Retry the edit or try Smart Auto.",
    "building_preview": "Could not build the video preview. You can retry using this upload.",
}

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _project_dir(project_id: str) -> Path:
    safe_id = "".join(c for c in project_id if c.isalnum() or c in ("-", "_"))
    pdir = PROJECTS_DIR / safe_id
    if not safe_id or not pdir.exists():
        raise HTTPException(status_code=404, detail="Project not found")
    return pdir


def _find_source_video(pdir: Path) -> Path:
    for candidate in pdir.glob("source.*"):
        return candidate
    raise HTTPException(status_code=404, detail="Source video missing")


def _load_plan(pdir: Path) -> EditPlan:
    plan_path = pdir / "edit_plan.json"
    if not plan_path.exists():
        raise HTTPException(status_code=404, detail="Edit plan not generated yet")
    return EditPlan.model_validate_json(plan_path.read_text(encoding="utf-8"))


def _save_plan(pdir: Path, plan: EditPlan) -> None:
    (pdir / "edit_plan.json").write_text(plan.model_dump_json(indent=2), encoding="utf-8")


def _stream_video_range(video_path: Path, request: Request):
    if not video_path.exists():
        raise HTTPException(status_code=404, detail="Video file not found")

    file_size = video_path.stat().st_size
    range_header = request.headers.get("range")
    if not range_header:
        return FileResponse(path=video_path, media_type="video/mp4")

    bytes_unit, _, range_spec = range_header.partition("=")
    if bytes_unit.strip().lower() != "bytes" or "-" not in range_spec:
        return FileResponse(path=video_path, media_type="video/mp4")

    start_str, _, end_str = range_spec.partition("-")
    start = int(start_str) if start_str.strip() else 0
    end = int(end_str) if end_str.strip() else file_size - 1
    end = min(end, file_size - 1)
    if start > end or start >= file_size:
        raise HTTPException(status_code=416, detail="Requested range not satisfiable")

    chunk_len = end - start + 1

    def iter_file():
        with video_path.open("rb") as f:
            f.seek(start)
            remaining = chunk_len
            while remaining > 0:
                buf = f.read(min(65536, remaining))
                if not buf:
                    break
                remaining -= len(buf)
                yield buf

    headers = {
        "Content-Range": f"bytes {start}-{end}/{file_size}",
        "Accept-Ranges": "bytes",
        "Content-Length": str(chunk_len),
    }
    return StreamingResponse(iter_file(), status_code=206, media_type="video/mp4", headers=headers)


@app.get("/api/health")
def health():
    return {"ok": True, "app": "editor-studio", "studio_ui": has_studio_ui}


@app.get("/api/presets", response_model=List[StylePreset])
def list_presets():
    return list(STYLE_PRESETS.values())


@app.get("/api/my-style", response_model=StylePreset | None)
def get_my_style():
    return load_my_style()


@app.put("/api/my-style", response_model=StylePreset)
def put_my_style(style: StylePreset):
    if not 0.2 <= style.pause_threshold <= 2.0:
        raise HTTPException(status_code=422, detail="Choose a pause length between 0.20 and 2.00 seconds.")
    if not 1.0 <= style.zoom_scale <= 1.3:
        raise HTTPException(status_code=422, detail="Choose a punch-in strength between 1.00× and 1.30×.")
    try:
        return save_my_style(style)
    except OSError as exc:
        logger.exception("Failed to save My Style.")
        raise HTTPException(status_code=500, detail="Could not save My Style. Try saving again.") from exc


@app.get("/api/editing-memory", response_model=EditingMemoryView)
def get_editing_memory():
    try:
        return memory_view(load_memory(), load_my_style() or STYLE_PRESETS["punchy-creator"])
    except (OSError, ValidationError, UnicodeError) as exc:
        logger.exception("Could not read editing memory.")
        raise HTTPException(status_code=500, detail="Could not load remembered corrections. Try again.") from exc


@app.post("/api/editing-memory", response_model=EditingMemoryView)
def change_editing_memory(change: CorrectionChange):
    try:
        return memory_view(update_memory(change), load_my_style() or STYLE_PRESETS["punchy-creator"])
    except (OSError, ValidationError, UnicodeError) as exc:
        logger.exception("Could not update editing memory.")
        raise HTTPException(status_code=500, detail="Could not save the correction. Try again.") from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.get("/api/ai/status")
async def ai_status():
    ollama_running = False
    ollama_models: List[str] = []
    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            resp = await client.get("http://localhost:11434/api/tags")
            if resp.status_code == 200:
                ollama_running = True
                data = resp.json()
                ollama_models = [m.get("name", "") for m in data.get("models", []) if m.get("name")]
    except Exception:
        pass

    return {
        "ollama_running": ollama_running,
        "ollama_models": ollama_models,
        "has_gemini_env": bool(os.getenv("GEMINI_API_KEY")),
        "has_openai_env": bool(os.getenv("OPENAI_API_KEY")),
    }


@app.get("/api/projects")
def list_projects():
    items = []
    for pdir in sorted(PROJECTS_DIR.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
        if not pdir.is_dir():
            continue
        plan_file = pdir / "edit_plan.json"
        if plan_file.exists():
            try:
                plan = EditPlan.model_validate_json(plan_file.read_text(encoding="utf-8"))
                items.append(
                    {
                        "project_id": plan.project_id,
                        "source_filename": plan.source_filename,
                        "output_duration": plan.output_duration,
                        "preset_id": plan.preset_id,
                        "hook_title": plan.hook_title,
                        "has_export": (pdir / "final_export.mp4").exists(),
                    }
                )
            except Exception:
                continue
    return items[:20]


@app.post("/api/projects/upload")
def upload_video(file: UploadFile = File(...)):
    project_id = uuid.uuid4().hex[:10]
    pdir = PROJECTS_DIR / project_id
    pdir.mkdir(parents=True, exist_ok=True)

    ext = Path(file.filename or "clip.mp4").suffix.lower() or ".mp4"
    source_path = pdir / f"source{ext}"
    with source_path.open("wb") as out:
        shutil.copyfileobj(file.file, out)

    meta = probe_video(source_path)
    metadata_payload = {
        "project_id": project_id,
        "source_filename": file.filename or f"source{ext}",
        "duration": meta.duration,
        "width": meta.width,
        "height": meta.height,
        "fps": meta.fps,
        "has_audio": meta.has_audio,
    }
    (pdir / "source_meta.json").write_text(json.dumps(metadata_payload, indent=2), encoding="utf-8")
    return metadata_payload


@app.post("/api/projects/{project_id}/process", response_model=EditPlan)
async def process_project(project_id: str, req: ProcessRequest):
    pdir = _project_dir(project_id)
    if pdir in _processing_stages:
        raise HTTPException(status_code=409, detail="An edit is already running for this clip.")

    _processing_stages[pdir] = "preparing"
    try:
        return await _process_clip(pdir, project_id, req)
    except HTTPException:
        raise
    except Exception as exc:
        stage = _processing_stages[pdir]
        logger.exception("Project %s failed during %s", project_id, stage)
        raise HTTPException(status_code=500, detail=_processing_errors[stage]) from exc
    finally:
        _processing_stages.pop(pdir, None)


@app.get("/api/projects/{project_id}/progress")
async def get_project_progress(project_id: str) -> dict[str, ProcessingStage | None]:
    return {"stage": _processing_stages.get(_project_dir(project_id))}


async def _process_clip(pdir: Path, project_id: str, req: ProcessRequest) -> EditPlan:
    source_path = _find_source_video(pdir)
    style = load_my_style() if req.preset_id in (None, MY_STYLE_ID) else None
    if style is None:
        if req.preset_id == MY_STYLE_ID:
            raise HTTPException(status_code=404, detail="Save a My Style profile or choose a built-in preset.")
        style = STYLE_PRESETS.get(req.preset_id, STYLE_PRESETS["punchy-creator"]).model_copy(deep=True)

    meta_file = pdir / "source_meta.json"
    source_filename = source_path.name
    if meta_file.exists():
        source_filename = json.loads(meta_file.read_text(encoding="utf-8")).get("source_filename", source_filename)

    meta = await run_in_threadpool(probe_video, source_path)
    wav_path = pdir / "audio_16k.wav"
    if meta.has_audio:
        await run_in_threadpool(extract_audio_wav, source_path, wav_path)
        _processing_stages[pdir] = "transcribing"
        raw_segments = await run_in_threadpool(
            transcribe_audio,
            wav_path,
            model_size=req.whisper_model,
            pause_threshold=style.pause_threshold,
        )
    else:
        raw_segments = []

    _processing_stages[pdir] = "directing"
    try:
        memory = await run_in_threadpool(load_memory)
    except (OSError, ValidationError, UnicodeError):
        logger.exception("Could not load remembered corrections for project %s.", project_id)
        memory = EditingMemory()

    corrected_words = apply_caption_corrections(raw_segments, memory)
    directed_segments, hook_title, ai_notes, provider_used = await run_ai_director(
        raw_segments,
        style,
        req.ai,
    )
    restored_lines = restore_remembered_lines(directed_segments, memory)
    if corrected_words:
        ai_notes = f"{ai_notes} Used saved caption spellings."
    if restored_lines:
        ai_notes = f"{ai_notes} Restored speech from your saved corrections."

    _processing_stages[pdir] = "building_preview"
    rough_cut_path = pdir / "rough_cut.mp4"
    timeline_segments, remapped_captions, out_duration = await run_in_threadpool(
        build_rough_cut,
        source_path=source_path,
        output_path=rough_cut_path,
        raw_segments=directed_segments,
        style=style,
        meta=meta,
    )

    plan = EditPlan(
        project_id=project_id,
        source_filename=source_filename,
        source_duration=meta.duration,
        output_duration=out_duration,
        preset_id=style.id,
        style=style,
        ai_provider_used=provider_used,
        ai_notes=ai_notes,
        hook_title=hook_title,
        raw_segments=directed_segments,
        timeline_segments=timeline_segments,
        captions=remapped_captions,
        show_safe_zones=True,
        initial_edit=capture_initial_edit(style, directed_segments),
    )
    _save_plan(pdir, plan)
    return plan


@app.get("/api/projects/{project_id}", response_model=EditPlan)
def get_project(project_id: str):
    return _load_plan(_project_dir(project_id))


@app.post("/api/projects/{project_id}/rebuild", response_model=EditPlan)
def rebuild_project(project_id: str, req: RebuildCutRequest):
    pdir = _project_dir(project_id)
    source_path = _find_source_video(pdir)
    existing = _load_plan(pdir)
    meta = probe_video(source_path)

    rough_cut_path = pdir / "rough_cut.mp4"
    timeline_segments, remapped_captions, out_duration = build_rough_cut(
        source_path=source_path,
        output_path=rough_cut_path,
        raw_segments=req.raw_segments,
        style=req.style,
        meta=meta,
    )

    # Preserve manual word text/emphasis edits if captions_override matches IDs
    if req.captions_override:
        override_map = {w.id: w for w in req.captions_override}
        for w in remapped_captions:
            if w.id in override_map:
                w.word = override_map[w.id].word
                w.emphasis = override_map[w.id].emphasis
                w.recognized_word = override_map[w.id].recognized_word or w.recognized_word

    updated = EditPlan(
        project_id=project_id,
        source_filename=existing.source_filename,
        source_duration=meta.duration,
        output_duration=out_duration,
        preset_id=req.style.id,
        style=req.style,
        ai_provider_used=existing.ai_provider_used,
        ai_notes=req.ai_notes or existing.ai_notes,
        hook_title=req.hook_title,
        raw_segments=req.raw_segments,
        timeline_segments=timeline_segments,
        captions=remapped_captions,
        show_safe_zones=req.show_safe_zones,
        initial_edit=existing.initial_edit or capture_initial_edit(existing.style, existing.raw_segments),
    )
    _save_plan(pdir, updated)
    return updated


@app.get("/api/projects/{project_id}/rough-cut.mp4")
def get_rough_cut_video(project_id: str, request: Request):
    pdir = _project_dir(project_id)
    return _stream_video_range(pdir / "rough_cut.mp4", request)


@app.post("/api/projects/{project_id}/export")
def export_project(project_id: str, req: ExportRequest, request: Request):
    pdir = _project_dir(project_id)
    plan = _load_plan(pdir)

    if plan.initial_edit is None:
        plan.initial_edit = capture_initial_edit(plan.style, plan.raw_segments)
    if req.style is not None:
        plan.style = req.style
    if req.hook_title is not None:
        plan.hook_title = req.hook_title
    if req.captions is not None:
        plan.captions = req.captions
    _save_plan(pdir, plan)

    port = request.url.port or 8000
    video_url = f"http://127.0.0.1:{port}/api/projects/{project_id}/rough-cut.mp4"

    props = {
        "videoSrc": video_url,
        "durationInFrames": max(1, round(plan.output_duration * TARGET_FPS)),
        "fps": TARGET_FPS,
        "width": TARGET_WIDTH,
        "height": TARGET_HEIGHT,
        "style": plan.style.model_dump(),
        "hookTitle": plan.hook_title,
        "timelineSegments": [s.model_dump() for s in plan.timeline_segments],
        "captions": [c.model_dump() for c in plan.captions],
        "showSafeZones": False,
    }

    props_path = pdir / "render_props.json"
    props_path.write_text(json.dumps(props, indent=2), encoding="utf-8")

    output_mp4 = pdir / "final_export.mp4"
    frontend_dir = PROJECT_ROOT / "frontend"
    npx_cmd = shutil.which("npx.cmd") or shutil.which("npx")
    if not npx_cmd:
        raise HTTPException(status_code=500, detail="npx was not found on PATH for Remotion rendering")

    cmd = [
        npx_cmd,
        "remotion",
        "render",
        "src/remotion/index.tsx",
        "ShortFormVideo",
        str(output_mp4),
        f"--props={props_path}",
        "--concurrency=2",
        "--overwrite",
    ]
    proc = subprocess.run(
        cmd,
        cwd=str(frontend_dir),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if proc.returncode != 0:
        raise HTTPException(
            status_code=500,
            detail=f"Remotion export failed:\n{proc.stderr[-1500:]}\n{proc.stdout[-800:]}",
        )
    if not output_mp4.is_file() or output_mp4.stat().st_size == 0:
        raise HTTPException(status_code=500, detail="Remotion finished without creating an MP4.")

    suggestion_count = 0
    try:
        record_export_feedback(plan)
        profile = load_my_style() or STYLE_PRESETS["punchy-creator"]
        suggestion_count = len(memory_view(load_memory(), profile).suggestions)
    except (OSError, ValidationError, UnicodeError):
        logger.exception("Could not record feedback for exported project %s.", project_id)

    return {
        "ok": True,
        "download_url": f"/api/projects/{project_id}/export.mp4",
        "output_path": str(output_mp4),
        "duration": plan.output_duration,
        "style_suggestion_count": suggestion_count,
    }


@app.get("/api/projects/{project_id}/export.mp4")
def download_export(project_id: str, request: Request):
    pdir = _project_dir(project_id)
    export_path = pdir / "final_export.mp4"
    if not export_path.exists():
        raise HTTPException(status_code=404, detail="Export not rendered yet")
    if request.headers.get("range"):
        return _stream_video_range(export_path, request)
    return FileResponse(
        path=export_path,
        media_type="video/mp4",
        filename=f"{project_id}_edited.mp4",
    )


if has_studio_ui:
    app.mount("/", StaticFiles(directory=frontend_dist, html=True), name="studio")
