"""Tests for redirect_stubs.py: run with `python3 scripts/redirect_stubs.test.py`."""

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).with_name("redirect_stubs.py")
BASE = "https://teddywrites.win"


class RedirectStubs(unittest.TestCase):
    def build(self, files):
        src = Path(tempfile.mkdtemp())
        dest = Path(tempfile.mkdtemp()) / "out"
        for rel in files:
            path = src / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("<html>real page</html>")
        subprocess.run([sys.executable, str(SCRIPT), str(src), str(dest), BASE], check=True)
        return dest

    def test_story_page_points_to_same_path(self):
        dest = self.build(["en/sinhala/x/index.html"])
        html = (dest / "en/sinhala/x/index.html").read_text()
        self.assertIn('<link rel="canonical" href="https://teddywrites.win/en/sinhala/x/">', html)
        self.assertIn('content="0; url=https://teddywrites.win/en/sinhala/x/"', html)
        self.assertIn('<meta name="robots" content="noindex">', html)
        self.assertNotIn("real page", html)

    def test_root_points_to_site_root(self):
        dest = self.build(["index.html"])
        self.assertIn('href="https://teddywrites.win/"', (dest / "index.html").read_text())

    def test_404_is_stubbed_too(self):
        dest = self.build(["404.html", "css/main.css"])
        self.assertTrue((dest / "404.html").exists())
        self.assertFalse((dest / "css/main.css").exists())


if __name__ == "__main__":
    unittest.main()
