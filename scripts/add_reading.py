"""Prepare a recorded reading for a story and attach it.

Usage: python3 scripts/add_reading.py RECORDING STORY.md [--static-dir static]

Trims silence at both ends (keeping a short breath of room tone), evens out the
loudness for speech, writes a small mono MP3 to static/audio/readings/<story>.mp3,
and sets `reading` and `readingSeconds` in the story's front matter.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Trim the start, reverse, trim the (old) end, reverse back. 0.25 s of quiet is kept at each end.
TRIM = "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.25"
FILTERS = ",".join([TRIM, "areverse", TRIM, "areverse", "loudnorm=I=-18:TP=-1.5:LRA=11"])


def encode(src: Path, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run([
        "ffmpeg", "-y", "-loglevel", "error", "-i", str(src),
        "-af", FILTERS, "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "64k", str(dest),
    ], check=True)


def duration(path: Path) -> int:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", str(path)],
        check=True, capture_output=True, text=True,
    ).stdout
    return round(float(json.loads(out)["format"]["duration"]))


def set_front_matter(story: Path, fields: dict[str, str]) -> None:
    text = story.read_text(encoding="utf-8")
    match = re.match(r"---\n(.*?\n)---\n", text, re.S)
    if not match:
        raise SystemExit(f"{story}: no front matter found")
    lines = [line for line in match.group(1).splitlines(keepends=True)
             if not any(line.startswith(f"{key}:") for key in fields)]
    lines += [f"{key}: {value}\n" for key, value in fields.items()]
    story.write_text("---\n" + "".join(lines) + "---\n" + text[match.end():], encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("recording", type=Path)
    parser.add_argument("story", type=Path)
    parser.add_argument("--static-dir", type=Path, default=ROOT / "static")
    args = parser.parse_args()

    rel = f"audio/readings/{args.story.stem}.mp3"
    out = args.static_dir / rel
    encode(args.recording, out)
    seconds = duration(out)
    set_front_matter(args.story, {"reading": f'"{rel}"', "readingSeconds": str(seconds)})
    print(f"{out} ({seconds // 60}:{seconds % 60:02d}, {out.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
