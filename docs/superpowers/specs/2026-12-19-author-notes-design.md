# Author's notes — design (short)

Status: approved by Teddy (2026-12-19)

**Intent.** Let readers who want it get closer to a story ("where this came from")
without intruding on readers who only want the story.

**Goals.** An optional note per story, closed by default, opened by a quiet
"Behind this one" line directly under the story text (before series navigation,
tags and reader responses). Written in any language; label stays English.

**Non-goals / anti-goals.** Never shown in previews, the home page, related
stories or the RSS feed. Never open by default. Stories without a note are unchanged.

**Approaches.** (1) Front-matter field `authorNote` rendered with markdownify
(chosen: one place per story, invisible to RSS and previews because it is not
part of `.Content`). (2) A shortcode inside the story body (rejected: it would leak
into RSS and `.Summary`). (3) Separate note files (rejected: two files per story
for no gain).

**Decided.** `authorNote` (markdown string) and optional `authorNoteLanguage`
(defaults to `storyLanguage`, else `en`). Markup: `<details class="author-note">`
with `<summary>Behind this one</summary>` and a smaller, softer prose body with the
right `lang`. Styled with the existing CSS variables, like `.reader-note summary`.

**Left to the builder.** Exact spacing and type size.
