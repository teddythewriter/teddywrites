"""Browse by mood: every story's mood belongs to one family, and the page lists every story once."""

from __future__ import annotations

import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent

FAMILIES = [
    ("something-you-miss", "Something you miss", "For when you're looking back.", ["Wistful", "Tender", "Quiet", "Hopeful"]),
    ("heavy-nights", "Heavy nights", "When you don't need cheering up.", ["Weary", "Aching", "Hollow", "Bleak"]),
    ("cant-sit-still", "Can't sit still", "Nerves, waiting, the hour before.", ["Restless", "Uneasy", "Tense"]),
    ("still-stings", "Still stings", "Anger that hasn't settled yet.", ["Raw", "Bitter", "Defiant"]),
    ("off-kilter", "Off-kilter", "Strange, haunted, a little sideways.", ["Strange", "Haunted", "Wry", "Playful"]),
]


def story_moods() -> dict[Path, str]:
    moods = {}
    for path in (ROOT / "content").rglob("*.md"):
        match = re.search(r'^mood:\s*"?([^"\n]+)"?\s*$', path.read_text(encoding="utf-8"), re.M)
        if match:
            moods[path] = match.group(1).strip()
    return moods


class MoodDataTest(unittest.TestCase):
    def test_families_match_the_design(self) -> None:
        data = yaml.safe_load((ROOT / "data" / "moods.yaml").read_text(encoding="utf-8"))
        got = [(f["slug"], f["name"], f["line"], f["moods"]) for f in data["families"]]
        self.assertEqual(got, FAMILIES)

    def test_every_story_mood_has_exactly_one_family(self) -> None:
        data = yaml.safe_load((ROOT / "data" / "moods.yaml").read_text(encoding="utf-8"))
        owners: dict[str, list[str]] = {}
        for family in data["families"]:
            for mood in family["moods"]:
                owners.setdefault(mood, []).append(family["slug"])
        for path, mood in story_moods().items():
            self.assertEqual(len(owners.get(mood, [])), 1, f"{path.relative_to(ROOT)}: mood {mood!r} is in {owners.get(mood, [])}")


class MoodPageTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = Path(tempfile.mkdtemp())
        cls.public = cls.tmp / "public"
        subprocess.run(["hugo", "--quiet", "--source", str(ROOT), "--destination", str(cls.public)], check=True)
        cls.page = (cls.public / "en" / "moods" / "index.html").read_text(encoding="utf-8")

    @classmethod
    def tearDownClass(cls) -> None:
        shutil.rmtree(cls.tmp)

    def read(self, rel: str) -> str:
        return (self.public / rel).read_text(encoding="utf-8")

    def test_five_families_in_order_with_names_and_lines(self) -> None:
        ids = re.findall(r'<section[^>]*\bid="([^"]+)"', self.page)
        self.assertEqual(ids, [f[0] for f in FAMILIES])
        text = self.page.replace("&#39;", "'").replace("&rsquo;", "'")
        for _, name, line, _ in FAMILIES:
            self.assertIn(name, text)
            self.assertIn(line, text)

    def test_every_story_with_a_mood_is_listed_once(self) -> None:
        links = re.findall(r'<a class="mood-entry-title" href="([^"]+)"', self.page)
        self.assertEqual(len(links), len(set(links)))
        self.assertEqual(len(links), len(story_moods()))

    def test_sinhala_line_is_marked(self) -> None:
        self.assertRegex(self.page, r'lang="si"[^>]*>[^<]*මැරුණ මිනිස්සු')

    def test_story_mood_links_to_its_family(self) -> None:
        html = self.read("en/sinhala/patient-zero/index.html")
        self.assertRegex(html, r'<a href="/en/moods/#heavy-nights"[^>]*>Weary</a>')

    def test_home_and_archive_link_to_the_page(self) -> None:
        self.assertIn('href="/en/moods/"', self.read("en/index.html"))
        self.assertIn('href="/en/moods/"', self.read("en/posts/index.html"))


if __name__ == "__main__":
    unittest.main()
