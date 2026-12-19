"""Build the real site with one fixture story that has a reading, and check the player markup."""

from __future__ import annotations

import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

FIXTURE = """---
title: "Fixture With A Reading"
date: 2020-01-01T00:00:00Z
type: posts
form: "story"
description: "A fixture story for the reading player test."
reading: "audio/readings/fixture.mp3"
readingSeconds: 361
---

The story itself.
"""


class ReadingPageTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        # hugo.toml pins content through module mounts, so build a copy of the whole site.
        cls.tmp = Path(tempfile.mkdtemp())
        site = cls.tmp / "site"
        skip = shutil.ignore_patterns(".git", "public", "public-gh", "resources", "node_modules", "worker", ".superpowers")
        shutil.copytree(ROOT, site, ignore=skip)
        (site / "content" / "posts" / "fixture-with-a-reading.md").write_text(FIXTURE, encoding="utf-8")
        cls.public = cls.tmp / "public"
        subprocess.run(["hugo", "--quiet", "--source", str(site), "--destination", str(cls.public)], check=True)

    @classmethod
    def tearDownClass(cls) -> None:
        shutil.rmtree(cls.tmp)

    def read(self, rel: str) -> str:
        return (self.public / rel).read_text(encoding="utf-8")

    def test_player_renders_closed_with_label_and_lazy_audio(self) -> None:
        html = self.read("en/posts/fixture-with-a-reading/index.html")
        self.assertEqual(html.count('class="reading-player"'), 1)
        self.assertIn("Listen · 7 min", html)
        audio = html[html.index("<audio", html.index('class="reading-player"')):]
        audio = audio[:audio.index(">")]
        self.assertIn('preload="none"', audio)
        self.assertIn("audio/readings/fixture.mp3", html)
        self.assertIn("/js/reading", html)

    def test_player_sits_in_the_header_before_the_story(self) -> None:
        html = self.read("en/posts/fixture-with-a-reading/index.html")
        self.assertLess(html.index('class="reading-player"'), html.index("The story itself."))

    def test_story_without_reading_has_no_player(self) -> None:
        html = self.read("en/sinhala/meet-again/index.html")
        self.assertNotIn("reading-player", html)
        self.assertNotIn("/js/reading", html)


if __name__ == "__main__":
    unittest.main()
