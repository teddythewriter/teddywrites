# Author's Notes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Optional, closed-by-default "Behind this one" notes under a story's text.
**Architecture:** Front-matter `authorNote` rendered by a partial in `posts/single.html`.
**Tech Stack:** Hugo templates, CSS, Python unittest driving a real Hugo build.
**Spec:** `docs/superpowers/specs/2026-12-19-author-notes-design.md`

## Global Constraints
- Label text exactly `Behind this one`; `<details>` never has the `open` attribute.
- Note never appears in `index.xml`, the home page or related-story cards.

## Review Focus
- Note with markdown (paragraphs, emphasis) renders as HTML, not literal asterisks.
- Sinhala note on an English story (and vice versa) gets the right `lang`.
- A story without `authorNote` renders no `author-note` element.

---

### Task 1: Author's note partial, styles and test

**Files:**
- Create: `themes/teddywrites/layouts/_partials/author-note.html`
- Modify: `themes/teddywrites/layouts/posts/single.html` (include right after the `story-prose` div)
- Modify: `themes/teddywrites/assets/css/main.css`
- Create: `scripts/author_note.test.py`

- [ ] **Step 1:** Write `scripts/author_note.test.py`: copies the repo's `content/` plus a fixture story (`authorNote: "First *line*.\n\nSecond."`, `authorNoteLanguage: si`, English story) into a temp dir, builds with `hugo --contentDir <tmp> --destination <tmp>/public`, and asserts: the fixture page has exactly one `<details class="author-note">` without `open`, `<summary>Behind this one</summary>`, `<em>line</em>`, two `<p>`, and `lang="si"` on the body; `en/index.xml` and `en/index.html` do not contain `First`; an existing story (`en/sinhala/patient-zero/index.html`) has no `author-note`.
- [ ] **Step 2:** `python3 scripts/author_note.test.py` → FAIL (no author-note element).
- [ ] **Step 3:** Implement the partial and include it; add `.author-note` styles (top border, mono summary like `.reader-note summary`, body ~0.85em of prose, `--meta` colour).
- [ ] **Step 4:** Test passes; `hugo --minify --cleanDestinationDir`, copy 404, `check_site.py`, `check_home.py` pass.
- [ ] **Step 5:** Commit.
