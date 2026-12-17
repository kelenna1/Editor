import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import editing_memory
from config import STYLE_PRESETS
from editing_memory import (
    CorrectionChange,
    apply_caption_corrections,
    capture_initial_edit,
    load_memory,
    memory_view,
    record_export_feedback,
    restore_remembered_lines,
    update_memory,
)
from models import EditPlan, SpeechSegment, WordTimestamp


class EditingMemoryTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="editor-memory-test-")
        self.addCleanup(temp.cleanup)
        self.memory_path = Path(temp.name) / "editing_memory.json"
        files = patch.object(editing_memory, "MEMORY_PATH", self.memory_path)
        files.start()
        self.addCleanup(files.stop)
        self.style = STYLE_PRESETS["punchy-creator"]

    def test_spelling_reuses_original_token_and_preserves_punctuation_and_time(self):
        update_memory(CorrectionChange(action="remember_caption", source="cap,", replacement="CapCut"))
        word = WordTimestamp(id="w0", word="“CAP,”", start=0.2, end=0.5)
        other = WordTimestamp(id="w1", word="capital", start=0.6, end=1.0)
        speech = SpeechSegment(id="s0", start=0.2, end=1.0, text="“CAP,” capital", words=[word, other])

        self.assertEqual(apply_caption_corrections([speech], load_memory()), 1)
        self.assertEqual(word.word, "“CapCut,”")
        self.assertEqual(word.recognized_word, "“CAP,”")
        self.assertEqual((word.start, word.end), (0.2, 0.5))
        self.assertEqual(other.word, "capital")
        update_memory(CorrectionChange(action="forget_caption", source="cap"))
        self.assertEqual(load_memory().captions, {})

    def test_remembered_line_restores_one_match_when_all_takes_are_cut(self):
        update_memory(CorrectionChange(action="remember_line", source="Stay tuned."))
        other = SpeechSegment(id="other", start=0, end=1, text="Other line", words=[])
        first = SpeechSegment(id="first", start=1, end=2, text="Stay tuned!", words=[], keep=False)
        final = SpeechSegment(id="final", start=2, end=3, text="stay tuned", words=[], keep=False)

        self.assertEqual(restore_remembered_lines([other, first, final], load_memory()), 1)
        self.assertFalse(first.keep)
        self.assertTrue(final.keep)
        self.assertEqual(restore_remembered_lines([other, first, final], load_memory()), 0)

    def test_only_distinct_exports_count_and_reverting_one_removes_its_vote(self):
        original = capture_initial_edit(self.style, [])
        plan = EditPlan(
            project_id="first",
            source_filename="demo.mp4",
            source_duration=3,
            output_duration=2.8,
            preset_id=self.style.id,
            style=self.style.model_copy(update={"show_hook_banner": False}),
            ai_provider_used="heuristic",
            initial_edit=original,
        )
        record_export_feedback(plan)
        record_export_feedback(plan)
        self.assertEqual(memory_view(load_memory(), self.style).suggestions, [])

        second = plan.model_copy(update={"project_id": "second"})
        record_export_feedback(second)
        suggestion, = memory_view(load_memory(), self.style).suggestions
        self.assertEqual((suggestion.field, suggestion.value, suggestion.count), ("show_hook_banner", False, 2))
        self.assertEqual(memory_view(load_memory(), second.style).suggestions, [])

        record_export_feedback(second.model_copy(update={"style": self.style}))
        self.assertEqual(memory_view(load_memory(), self.style).suggestions, [])

    def test_removing_zooms_from_kept_lines_can_suggest_fewer_punch_ins(self):
        line = SpeechSegment(id="s0", start=0, end=2, text="Keep this line", words=[], zoom=1.12)
        baseline = capture_initial_edit(self.style, [line])
        plan = EditPlan(
            project_id="a",
            source_filename="demo.mp4",
            source_duration=2,
            output_duration=2,
            preset_id=self.style.id,
            style=self.style,
            ai_provider_used="heuristic",
            initial_edit=baseline,
            raw_segments=[line.model_copy(update={"zoom": 1.0})],
        )
        record_export_feedback(plan)
        record_export_feedback(plan.model_copy(update={"project_id": "b"}))
        suggestion, = memory_view(load_memory(), self.style).suggestions
        self.assertEqual((suggestion.field, suggestion.value, suggestion.count), ("punch_in_mode", "key_moments", 2))
