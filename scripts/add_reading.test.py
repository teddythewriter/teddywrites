"""add_reading.py trims silence, makes a small mono MP3 and records it on the story."""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "add_reading.py"

STORY = """---
title: "A Story"
type: posts
reading: "audio/readings/old.mp3"
readingSeconds: 999
---

Body.
"""


def probe(path: Path) -> dict:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=channels,codec_name", "-of", "json", str(path)],
        check=True, capture_output=True, text=True,
    ).stdout
    return json.loads(out)


class AddReadingTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp())
        self.wav = self.tmp / "take.wav"
        subprocess.run([
            "ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo:d=1",
            "-f", "lavfi", "-i", "sine=frequency=330:duration=3:sample_rate=44100",
            "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo:d=1",
            "-filter_complex", "[1]aformat=channel_layouts=stereo[t];[0][t][2]concat=n=3:v=0:a=1", str(self.wav),
        ], check=True)
        self.story = self.tmp / "my-story.md"
        self.story.write_text(STORY, encoding="utf-8")
        self.static = self.tmp / "static"

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp)

    def run_script(self, src: Path) -> None:
        subprocess.run([sys.executable, str(SCRIPT), str(src), str(self.story), "--static-dir", str(self.static)], check=True)

    def test_makes_trimmed_mono_mp3_and_updates_story(self) -> None:
        self.run_script(self.wav)
        mp3 = self.static / "audio" / "readings" / "my-story.mp3"
        self.assertTrue(mp3.is_file())
        info = probe(mp3)
        self.assertEqual(info["streams"][0]["codec_name"], "mp3")
        self.assertEqual(info["streams"][0]["channels"], 1)
        self.assertTrue(2.5 <= float(info["format"]["duration"]) <= 3.6, info["format"]["duration"])
        text = self.story.read_text(encoding="utf-8")
        self.assertEqual(text.count("reading:"), 1)
        self.assertEqual(text.count("readingSeconds:"), 1)
        self.assertIn('reading: "audio/readings/my-story.mp3"', text)
        self.assertRegex(text, r"readingSeconds: [34]\n")
        self.assertTrue(text.endswith("---\n\nBody.\n"))

    def test_recording_without_silence_still_works(self) -> None:
        tone = self.tmp / "tone.wav"
        subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=330:duration=2", str(tone)], check=True)
        self.run_script(tone)
        info = probe(self.static / "audio" / "readings" / "my-story.mp3")
        self.assertTrue(1.7 <= float(info["format"]["duration"]) <= 2.3, info["format"]["duration"])

    def test_story_without_reading_fields_gains_them_once(self) -> None:
        self.story.write_text('---\ntitle: "A Story"\ntype: posts\n---\n\nBody.\n', encoding="utf-8")
        self.run_script(self.wav)
        self.run_script(self.wav)
        text = self.story.read_text(encoding="utf-8")
        self.assertEqual(text.count("reading:"), 1)
        self.assertEqual(text.count("readingSeconds:"), 1)


if __name__ == "__main__":
    unittest.main()
