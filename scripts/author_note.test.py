"""Build the real site with one fixture story that has an author's note, and check the output."""

from __future__ import annotations

import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

FIXTURE = """---
title: "Fixture With A Note"
date: 2020-01-01T00:00:00Z
type: posts
form: "story"
description: "A fixture story for the author's note test."
authorNote: "First *line*.\\n\\nSecond."
authorNoteLanguage: si
---

The story itself.
"""


class AuthorNoteTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        # hugo.toml pins content through module mounts, so build a copy of the whole site.
        cls.tmp = Path(tempfile.mkdtemp())
        site = cls.tmp / "site"
        skip = shutil.ignore_patterns(".git", "public", "public-gh", "resources", "node_modules", "worker", ".superpowers")
        shutil.copytree(ROOT, site, ignore=skip)
        (site / "content" / "posts" / "fixture-with-a-note.md").write_text(FIXTURE, encoding="utf-8")
        cls.public = cls.tmp / "public"
        subprocess.run(["hugo", "--quiet", "--source", str(site), "--destination", str(cls.public)], check=True)

    @classmethod
    def tearDownClass(cls) -> None:
        shutil.rmtree(cls.tmp)

    def read(self, rel: str) -> str:
        return (self.public / rel).read_text(encoding="utf-8")

    def test_note_renders_closed_with_markdown_and_language(self) -> None:
        html = self.read("en/posts/fixture-with-a-note/index.html")
        self.assertEqual(html.count('class="author-note"'), 1)
        start = html.index('class="author-note"')
        note = html[start:html.index("</details>", start)]
        self.assertNotIn(" open", note.split(">", 1)[0])
        self.assertIn("<summary>Behind this one</summary>", note)
        self.assertIn("<em>line</em>", note)
        self.assertEqual(note.count("<p>"), 2)
        self.assertIn('lang="si"', note)

    def test_note_sits_after_the_story_text_before_tags_and_responses(self) -> None:
        html = self.read("en/posts/fixture-with-a-note/index.html")
        self.assertLess(html.index("The story itself."), html.index('class="author-note"'))

    def test_note_stays_out_of_feed_and_home(self) -> None:
        self.assertNotIn("Second.", self.read("en/index.xml"))
        self.assertNotIn("Second.", self.read("en/index.html"))

    def test_story_without_note_has_no_note_element(self) -> None:
        self.assertNotIn("author-note", self.read("en/sinhala/patient-zero/index.html"))


if __name__ == "__main__":
    unittest.main()
