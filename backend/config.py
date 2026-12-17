from pathlib import Path
from typing import Dict
from models import StylePreset

BASE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BASE_DIR.parent
DATA_DIR = BASE_DIR / "data"
PROJECTS_DIR = DATA_DIR / "projects"
PROJECTS_DIR.mkdir(parents=True, exist_ok=True)

TARGET_WIDTH = 1080
TARGET_HEIGHT = 1920
TARGET_FPS = 30

STYLE_PRESETS: Dict[str, StylePreset] = {
    "punchy-creator": StylePreset(
        id="punchy-creator",
        name="Punchy Creator",
        description="Fast jump cuts, bold yellow highlight pill, alternating 1.12x punch-ins, top hook banner.",
        pause_threshold=0.35,
        pad_before=0.05,
        pad_after=0.07,
        caption_style="pill",
        font_family="Montserrat",
        primary_color="#FFFFFF",
        accent_color="#FACC15",
        background_color="rgba(15, 23, 42, 0.82)",
        caption_position="lower-middle",
        words_per_chunk=3,
        zoom_scale=1.12,
        show_hook_banner=True,
        hook_bg_color="#FACC15",
        hook_text_color="#09090B",
        aspect_fit="crop",
    ),
    "clean-minimal": StylePreset(
        id="clean-minimal",
        name="Clean Minimal",
        description="Natural pacing, crisp white captions with subtle glow, gentle 1.07x zooms, no hook box.",
        pause_threshold=0.45,
        pad_before=0.07,
        pad_after=0.10,
        caption_style="minimal",
        font_family="Inter",
        primary_color="#F8FAFC",
        accent_color="#38BDF8",
        background_color="rgba(0, 0, 0, 0.45)",
        caption_position="bottom",
        words_per_chunk=4,
        zoom_scale=1.07,
        show_hook_banner=False,
        hook_bg_color="#0F172A",
        hook_text_color="#F8FAFC",
        aspect_fit="crop",
    ),
    "high-energy-shorts": StylePreset(
        id="high-energy-shorts",
        name="High-Energy Shorts",
        description="Zero dead air, bouncy pop captions in neon green, strong 1.15x punch-ins, bold hook header.",
        pause_threshold=0.25,
        pad_before=0.03,
        pad_after=0.05,
        caption_style="pop",
        font_family="Montserrat",
        primary_color="#FFFFFF",
        accent_color="#4ADE80",
        background_color="rgba(0, 0, 0, 0.78)",
        caption_position="center-low",
        words_per_chunk=2,
        zoom_scale=1.15,
        show_hook_banner=True,
        hook_bg_color="#EF4444",
        hook_text_color="#FFFFFF",
        aspect_fit="crop",
    ),
    "editorial-serif": StylePreset(
        id="editorial-serif",
        name="Editorial Story",
        description="Thoughtful pacing, warm cream & amber highlights, clean framing for storytelling.",
        pause_threshold=0.48,
        pad_before=0.08,
        pad_after=0.12,
        caption_style="karaoke",
        font_family="Georgia",
        primary_color="#FEF3C7",
        accent_color="#FB923C",
        background_color="rgba(24, 24, 27, 0.65)",
        caption_position="lower-middle",
        words_per_chunk=4,
        zoom_scale=1.06,
        show_hook_banner=True,
        hook_bg_color="#18181B",
        hook_text_color="#FEF3C7",
        aspect_fit="fit",
    ),
}
