# Audio readings — design (short)

Status: approved by Teddy (2026-12-19)

**Intent.** Let readers hear a story in Teddy's own voice. Recordings are new
(phone voice memos), added a few at a time; Sinhala stories first.

**Goals.** A slim "Listen · N min" line under the story meta, only on stories with a
recording. Tapping it reveals a quiet player: play/pause, a draggable progress bar,
time left. No autoplay, no download button, no speed control. If the reader has the
rain ambience on, it drops to a third of its volume while the reading plays and
returns when it pauses or ends; the reading never starts the rain.

**Non-goals.** No transcript sync, no playlists, no analytics on listening.

**Approaches.** (1) Native `<audio>` with custom minimal controls, a small
`reading.js`, and a custom DOM event to duck the rain (chosen: no dependency, matches
the rain player). (2) Native browser controls (rejected: look differs per browser and
shows download menus). (3) A third-party player such as SoundCloud embeds (rejected:
third-party tracking and branding on a quiet site).

**Decided.** Front matter `reading` (path under `static/`, e.g.
`audio/readings/patient-zero.mp3`) and `readingSeconds`. `scripts/add_reading.py
INPUT STORY.md` trims leading/trailing silence, normalises loudness to −18 LUFS, writes
mono 64 kbps MP3 to `static/audio/readings/<slug>.mp3`, and sets both fields. Files live
in the repo for now (move to Cloudflare storage past ~10 readings). Teddy drops
recordings into a Drive folder named after the story; Claude fetches and runs the script.

**Left to the builder.** Exact styling, using the theme's variables and the
`.icon-button` / mono-label look.
