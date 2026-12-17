import logging
import uuid

from pydantic import ValidationError

from config import DATA_DIR
from models import StylePreset

MY_STYLE_ID = "my-style"
MY_STYLE_PATH = DATA_DIR / "my_style.json"
logger = logging.getLogger(__name__)


def load_my_style() -> StylePreset | None:
    try:
        return StylePreset.model_validate_json(MY_STYLE_PATH.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    except ValidationError:
        logger.warning("Could not read the saved My Style profile.", exc_info=True)
        return None


def save_my_style(style: StylePreset) -> StylePreset:
    saved = style.model_copy(
        update={
            "id": MY_STYLE_ID,
            "name": "My Style",
            "description": "Your saved default for new clips.",
            "director_notes": style.director_notes.strip(),
        },
    )
    temp_path = MY_STYLE_PATH.with_name(f".my-style-{uuid.uuid4().hex}.tmp")
    try:
        temp_path.write_text(saved.model_dump_json(indent=2), encoding="utf-8")
        temp_path.replace(MY_STYLE_PATH)
    finally:
        temp_path.unlink(missing_ok=True)
    return saved
