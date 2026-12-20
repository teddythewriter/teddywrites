# Browse by Mood Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A "What are you in the mood for?" page grouping stories into five families, linked from story moods, the home browse row and the archive.
**Architecture:** `data/moods.yaml` + `themes/teddywrites/layouts/moods.html` + `content/moods/_index.md`; small edits to `posts/single.html`, `home.html`, `_default/section.html`, `main.css`.
**Tech Stack:** Hugo, Python unittest (builds the real site).
**Spec:** `docs/superpowers/specs/2026-12-20-browse-by-mood-design.md`

## Global Constraints
- Families, names, lines and mood lists exactly as in the spec table.
- Anchor ids are the family slugs.

## Review Focus
- A story whose mood is not in any family (must fail a test, not vanish).
- A story with no mood (About, policy, series index) must not appear or break the page.
- Sinhala pull-quote lines get `lang="si"`.

---

### Task 1: Moods page, links and test
**Files:** Create `data/moods.yaml`, `content/moods/_index.md`, `themes/teddywrites/layouts/moods.html`, `scripts/moods.test.py`; modify `posts/single.html`, `home.html`, `_default/section.html`, `assets/css/main.css`.

- [ ] Step 1: `scripts/moods.test.py`: (a) every `mood:` in `content/**/*.md` appears in exactly one family in `data/moods.yaml`, and the five families match the spec; (b) after `hugo` into a temp dir, `en/moods/index.html` has five `<section id="<slug>"` in spec order with their names and lines; every entry page with a mood is linked exactly once; Patient Zero's line sits inside an element with `lang="si"`; `en/sinhala/patient-zero/index.html` links its mood "Weary" to `/en/moods/#heavy-nights`; `en/index.html` and `en/posts/index.html` link to `/en/moods/`.
- [ ] Step 2: run → fail.
- [ ] Step 3: implement.
- [ ] Step 4: test, `check_site.py`, `check_home.py` pass; screenshot desktop and phone.
- [ ] Step 5: commit, push.
