# Reader stats dashboard — design

Status: approved by Teddy (2026-12-19)

## Intent

A private page that shows how each story is landing with readers, so Teddy can
decide what to write, translate or record next. Builds on the reader-responses
Worker (`worker/`, see `2026-12-15-reader-responses-design.md`).

## Goals

- One page at `https://responses.teddywrites.win/stats`, behind the same login
  and wrong-password lockout as `/inbox`.
- Top line for the chosen range: readers, reactions, notes, and the share of
  readers who reacted, each compared with the previous range of equal length.
- A table with one row per story: title, language, readers, the three reaction
  counts (stayed / felt / think), notes, and the share of readers who reacted.
  Sorted by that share, highest first.
- A single Sinhala-vs-English comparison line: readers and share reacted per
  language.
- Range switch: last 30 days (default), last 90 days, all time.
- Readable on a phone. A link to the inbox.

## Non-goals and anti-goals

- No charts in this version.
- Nothing public: no counts leak to the site, no new public endpoint.
- Never misleading precision: a story with fewer than 20 readers in the range
  shows its counts but "—" instead of a percentage. Reader counts are labelled
  as estimates (Cloudflare samples analytics).
- Never mix in the unrelated business site that shares the Cloudflare account.

## Approaches considered

1. **Reactions and notes only, from D1.** No new secret, but cannot tell "nobody
   reacted" from "nobody read it". Rejected.
2. **D1 plus Cloudflare Web Analytics readers (chosen).** The Worker queries the
   Cloudflare GraphQL Analytics API for page loads per path, with a read-only
   API token stored as a Worker secret. Gives the share of readers who reacted.
3. **Count readers ourselves in the Worker** (a beacon per page view). Duplicates
   what Web Analytics already records, and adds a new public endpoint and
   privacy questions. Rejected.

## How it works (decided)

- **Readers** come from `rumPageloadEventsAdaptiveGroups` (`count` = page loads)
  grouped by `requestPath`, filtered to the site tag of the beacon in
  `baseof.html` (`61dbb420b101456fa3798b9c173e1d4f`) and to the hosts
  `teddywrites.win` and `teddythewriter.github.io`. Github.io paths have the
  `/teddywrites` prefix stripped, the same rule as `pageKey` in `responses.js`,
  so a story's old and new readers add up. The business site's tag
  (`ca97…`) is never queried.
- **Secrets:** `CF_ANALYTICS_TOKEN` (an API token with only *Account Analytics:
  Read*), and the account id as a plain var. Teddy creates the token and sets
  the secret in the dashboard; it never passes through chat or the repo.
- **If analytics is unavailable** (token missing, API error), the page still
  renders reactions and notes, shows "Readers unavailable" and no percentages.
- **Story list and titles:** Hugo emits `/stats-pages.json` at build time:
  `[{path, title, lang: "si"|"en", form}]` for every entry page. The Worker
  fetches it (cached a few minutes). Stories with no readers and no reactions
  in the range still appear, at the bottom, so nothing silently drops out.
  Paths that are not in the list (home page, section pages) are ignored.
- **Range math:** reactions and notes are filtered on `created_at`; analytics on
  `date`. "All time" starts at 2026-12-15 for reactions; analytics retention is
  whatever Cloudflare keeps (about 6 months) and the page says so.
- **Security:** same `inboxGate` and no-framing headers as `/inbox`;
  `Cache-Control: no-store`; every title and path escaped.

## Left to the builder

- Exact layout and CSS (reuse the inbox page's plain style).
- How the range is passed (`?range=30|90|all` is fine).
- Whether the site also auto-injects a second analytics beacon on
  teddywrites.win (tag `94534c8b…` shows a little traffic). Do not count it
  unless checking shows the manual beacon misses those pages; flag it to Teddy.
