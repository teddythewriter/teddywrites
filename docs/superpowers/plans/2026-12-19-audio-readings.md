# Audio Readings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A minimal "Listen" player on stories with a recording, ducking the rain while it plays, plus a script that prepares recordings.
**Architecture:** Hugo partial + `reading.js` (helpers exported for node tests, like `opening-line.js`); `ambient.js` listens for a `teddywrites:duck` event; `scripts/add_reading.py` uses ffmpeg/ffprobe.
**Tech Stack:** Hugo, vanilla JS, Python, ffmpeg, Playwright for the browser check.
**Spec:** `docs/superpowers/specs/2026-12-19-audio-readings-design.md`

## Global Constraints
- Label exactly `Listen · N min`, N = `ceil(readingSeconds / 60)`.
- Never autoplay; `preload="none"` until the reader opens the player.
- Duck factor 1/3; the reader's own rain volume setting is what is saved, never the ducked value.

## Review Focus
- Rain off: the reading must not start it.
- Reader changes rain volume while ducked: the saved value is the new full volume, and playback stays ducked.
- Reading ends: rain returns to full.
- Story without `reading`: no player markup, no script.
- Recording with no silence at the ends: script still works.

---

### Task 1: Helpers, player partial, ducking
**Files:** Create `themes/teddywrites/assets/js/reading.js`, `themes/teddywrites/layouts/_partials/reading-player.html`, `scripts/reading.test.mjs`, `scripts/reading_page.test.py`; modify `posts/single.html` (after the `story-meta` line), `assets/js/ambient.js`, `assets/css/main.css`.

**Interfaces (reading.js exports):** `formatTime(seconds) -> "m:ss"` (floors; NaN/negative → `"0:00"`); `minutesLabel(seconds) -> number` (ceil, min 1); `duckedVolume(volume, ducked) -> number` (`ducked ? volume / 3 : volume`). Event: `document.dispatchEvent(new CustomEvent("teddywrites:duck", { detail: { on: boolean } }))`.

- [ ] Step 1: node tests for the three helpers (`formatTime(0)="0:00"`, `(65.9)="1:05"`, `(3600)="60:00"`, `(NaN)="0:00"`; `minutesLabel(361)=7`, `(30)=1`; `duckedVolume(0.6,true)=0.2`, `(0.6,false)=0.6`). Python build test with a fixture story carrying `reading` and `readingSeconds: 361`: page has one `.reading-player`, text `Listen · 7 min`, an `<audio` with `preload="none"` and the mp3 path, the script tag; `en/sinhala/meet-again/` has none.
- [ ] Step 2: run both → fail.
- [ ] Step 3: implement. `ambient.js` keeps `userVolume`; slider sets it; actual `audio.volume = duckedVolume(userVolume, ducked)`; persist `userVolume`.
- [ ] Step 4: tests pass; site checks pass.
- [ ] Step 5: Playwright on a fixture site with a generated tone: open player, play, rain at 0.6 becomes 0.2, pause → 0.6; rain off stays paused; ended → 0.6. Commit.

### Task 2: `scripts/add_reading.py`
- [ ] Step 1: test generates `1s silence + 3s tone + 1s silence` (44.1 kHz stereo WAV) and a temp story file; runs the script; asserts output MP3 exists under the given static dir, is mono, duration between 2.5 and 3.6 s, and the story gains `reading: "audio/readings/<slug>.mp3"` and `readingSeconds: <int>` (replacing existing values on a second run, not duplicating).
- [ ] Step 2: fail. Step 3: implement (`--static-dir` option defaulting to repo `static/`). Step 4: pass. Step 5: commit, push.
