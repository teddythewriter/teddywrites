# Browse by mood — design (short)

Status: approved by Teddy (2026-12-20), with the family names and lines as drafted.

**Intent.** Let readers choose a story by how it feels instead of by date or form.

**Goals.** One page, "What are you in the mood for?", at `/en/moods/`, with five
families. Each family has a one-line description and lists its stories (title, pull-quote
`line`, mood and reading time), Sinhala and English mixed, newest first, Sinhala text
marked `lang="si"`. The mood under a story's title links to its family on this page.
Reached from the home page's browse row and the archive header, not the main menu.

**Families.**
| slug | name | line | moods |
|---|---|---|---|
| something-you-miss | Something you miss | For when you're looking back. | Wistful, Tender, Quiet, Hopeful |
| heavy-nights | Heavy nights | When you don't need cheering up. | Weary, Aching, Hollow, Bleak |
| cant-sit-still | Can't sit still | Nerves, waiting, the hour before. | Restless, Uneasy, Tense |
| still-stings | Still stings | Anger that hasn't settled yet. | Raw, Bitter, Defiant |
| off-kilter | Off-kilter | Strange, haunted, a little sideways. | Strange, Haunted, Wry, Playful |

**Non-goals.** No filtering UI, no new menu item, no per-mood pages, no tag rework.

**Approaches.** (1) A data file mapping families to moods plus one page template (chosen:
names and groupings editable in one place). (2) A Hugo taxonomy for mood (rejected: gives
18 thin pages, not families). (3) A family field on every story (rejected: 58 edits, and
regrouping later means editing all of them).

**Decided.** `data/moods.yaml` holds the families; `content/moods/_index.md` uses
`layout: moods`. A test fails if any story's mood is missing from the data file, so a new
mood can't silently drop a story off the page.

**Left to the builder.** Styling, reusing the archive list look.
