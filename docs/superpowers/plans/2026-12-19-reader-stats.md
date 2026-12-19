# Reader Stats Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A password-protected page at `https://responses.teddywrites.win/stats` showing readers, reactions, notes and share-reacted per story.

**Architecture:** Hugo emits a JSON list of entry pages at build time. The existing Worker gets a new `src/stats.js` module (pure functions + two fetchers) and a `GET /stats` route behind the existing `inboxGate`. Readers come from the Cloudflare GraphQL Analytics API; reactions and notes from D1.

**Tech Stack:** Hugo 0.154+, Cloudflare Worker (plain ES modules), D1, Cloudflare GraphQL Analytics (`rumPageloadEventsAdaptiveGroups`), `node --test` with the `node:sqlite` D1 adapter in `worker/test/d1.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-19-reader-stats-design.md`

## Global Constraints

- Route: `GET /stats`, gated by the existing `inboxGate(request, env)`; responses go through `inboxResponse` (no-framing headers), with `Cache-Control: no-store` and `<meta name="robots" content="noindex">`.
- Ranges: `?range=30` (default), `?range=90`, `?range=all`. Any other value is treated as `30`.
- `ALL_TIME_START = "2026-12-15"` (first day of reactions).
- Analytics site tag: `61dbb420b101456fa3798b9c173e1d4f`. Hosts: `teddywrites.win`, `teddythewriter.github.io`. Never query any other site tag.
- Cloudflare refuses analytics ranges wider than 13 weeks 2 days: split into chunks of at most 90 days and sum.
- `/teddywrites` prefix stripped from github.io paths (same rule as `pageKey` in `themes/teddywrites/assets/js/responses.js`).
- Percent shown only when readers ≥ 20; otherwise `—`. Reader numbers labelled "estimated".
- Secrets/vars: `CF_ANALYTICS_TOKEN` (secret, Account Analytics: Read only), `CF_ACCOUNT_ID = "3af13125fe3e1eee575dfa4e6f374c63"` (var in `wrangler.toml`).
- Page list URL: `https://teddywrites.win/en/stats-pages.json` (verify the built path in Task 1).
- Escape every title, path and number rendered into HTML with the existing `escapeHtml`.

## Review Focus

- Analytics token missing or API error → page still renders reactions and notes, says "Readers unavailable", no percentages, status 200.
- Page list fetch fails → page still renders, rows keyed by path (title = path), no crash.
- A reacted-to path that is not in the page list (old URL, deleted story) → ignored in rows but still counted in totals.
- A title containing `<script>` or `&` → rendered escaped.
- Range spanning more than 90 days → split into multiple analytics queries whose counts are summed.

---

### Task 1: Hugo emits the page list

**Files:**
- Modify: `hugo.toml`
- Create: `themes/teddywrites/layouts/home.stats.json`
- Modify: `scripts/check_site.py` (add an assertion) — or a new check if that script's structure makes it awkward

**Interfaces:**
- Produces: `public/en/stats-pages.json` — a JSON array of `{"path": string, "title": string, "lang": "si"|"en", "form": string}`, one per page of type `posts`, `path` relative to the site root with leading and trailing slash (e.g. `/en/sinhala/patient-zero/`). `lang` is `"si"` when `storyLanguage` is `"si"`, else `"en"`. `form` is `.Params.form` or `""`.

- [ ] **Step 1:** Add the failing check to `scripts/check_site.py`: the file `public/en/stats-pages.json` exists, parses as a JSON list, contains an entry with `path == "/en/sinhala/patient-zero/"`, `lang == "si"` and a non-empty `title`, and every entry has exactly the four keys.
- [ ] **Step 2:** Run `hugo --minify && python scripts/check_site.py`. Expected: FAIL on the missing file.
- [ ] **Step 3:** Add to `hugo.toml` an output format `stats` (`mediaType = "application/json"`, `baseName = "stats-pages"`, `isPlainText = true`, `notAlternative = true`) and add it to the home page outputs alongside the existing defaults (`html`, `rss`). Write the template with `jsonify` over `where site.RegularPages "Type" "posts"`, using `.RelPermalink`.
- [ ] **Step 4:** Run `hugo --minify && python scripts/check_site.py && python scripts/check_home.py`. Expected: all pass. If Hugo writes the file elsewhere than `public/en/`, fix the URL in Global Constraints and in Task 2's `PAGES_URL`.
- [ ] **Step 5:** Commit.

### Task 2: Stats logic module

**Files:**
- Create: `worker/src/stats.js`
- Create: `worker/test/stats.test.mjs`

**Interfaces:**
- Consumes: `escapeHtml` from `worker/src/index.js` (import it; move it to a small shared module only if the import cycle bites).
- Produces:
  - `rangeBounds(range: string, today: string) -> {range: "30"|"90"|"all", start: string, end: string, prevStart: string|null, prevEnd: string|null}` — dates `YYYY-MM-DD`, inclusive. `end = today`. `30` → `start = today − 29 days`, previous window the 30 days before. `all` → `start = ALL_TIME_START`, `prev* = null`. Unknown → as `30`.
  - `dateChunks(start: string, end: string, maxDays = 90) -> Array<[string, string]>`
  - `analyticsPath(host: string, path: string) -> string` — strips a leading `/teddywrites` when host is `teddythewriter.github.io`.
  - `fetchReaders(env, start, end, fetchFn = fetch) -> Promise<Map<string, number> | null>` — `null` when `env.CF_ANALYTICS_TOKEN` is missing, on a non-OK response, or when the GraphQL body has `errors`. POSTs to `https://api.cloudflare.com/client/v4/graphql` with `Authorization: Bearer <token>`, one request per `dateChunks` chunk, filter `{date_geq, date_leq, siteTag, requestHost_in}`, `limit: 5000`, dimensions `requestHost`, `requestPath`, value `count`. Sums by `analyticsPath`.
  - `fetchPages(fetchFn = fetch) -> Promise<Array<{path,title,lang,form}>>` — `[]` on any failure.
  - `buildStats({pages, readers, reactions, notes, prevTotals}) -> {totals, prev, rows, languages}` where `reactions` is `Array<{page, reaction, n}>`, `notes` is `Array<{page, n}>`, `readers` is `Map|null`, `prevTotals` is `{readers: number|null, reactions: number, notes: number}|null`. `totals = {readers: number|null, reactions, notes, share: number|null}`. `rows` has one entry per page in `pages`: `{path, title, lang, readers: number|null, stayed, felt, think, notes, share: number|null}`, sorted by `share` desc, then `readers` desc, then rows with nothing at all last. `languages = {si: {readers, share}, en: {readers, share}}`. `share = reactions ÷ readers`, `null` when readers is `null` or `< 20`. Totals count every reaction and note, including paths not in `pages`.
  - `renderStats(stats, bounds) -> string` (full HTML document).

- [ ] **Step 1: Write failing tests** in `worker/test/stats.test.mjs`:
  - `rangeBounds("30", "2027-01-31")` → `{range:"30", start:"2027-01-02", end:"2027-01-31", prevStart:"2026-12-03", prevEnd:"2027-01-01"}`; `rangeBounds("bogus", …)` equals the `"30"` result; `rangeBounds("all", "2027-01-31").start === "2026-12-15"` and `prevStart === null`.
  - `dateChunks("2026-01-01", "2026-12-31")` has 5 chunks, each ≤ 90 days, contiguous, first starts 2026-01-01, last ends 2026-12-31.
  - `analyticsPath("teddythewriter.github.io", "/teddywrites/en/x/")` → `"/en/x/"`; `analyticsPath("teddywrites.win", "/en/x/")` → `"/en/x/"`.
  - `fetchReaders` with no token → `null` and the stub fetch is never called; with a stub returning two rows for the same story on both hosts → Map with the summed count; with a stub returning `{errors:[…]}` → `null`; across a 200-day range the stub is called 3 times; the request body contains the site tag `61dbb420b101456fa3798b9c173e1d4f` and never `ca97592798294c5982c48f4139fdef7f`.
  - `fetchPages` with a stub that throws → `[]`.
  - `buildStats`: a story with 40 readers and 4 reactions → `share 0.1`; one with 10 readers and 5 reactions → `share null`, still listed; a reaction on a path missing from `pages` counts in `totals.reactions` but adds no row; `readers: null` → every `share` null and `totals.readers` null; sort order as specified; language line sums `si` and `en` separately.
  - `renderStats`: a title `<script>x</script>` appears as `&lt;script&gt;`; with `totals.readers === null` the HTML contains `Readers unavailable`; a `share` of `null` renders `—`; it contains links `?range=30`, `?range=90`, `?range=all` and `/inbox`.
- [ ] **Step 2:** `cd worker && npm test`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `worker/src/stats.js` to the interfaces above. Copy: heading `Reader stats`; top line labels `Readers (estimated)`, `Reactions`, `Notes`, `Reacted`; comparison shown as `vs N` beside each when `prev` is present; column heads `Story`, `Lang`, `Readers`, `Stayed`, `Felt`, `Think`, `Notes`, `Reacted`; footer `Reader numbers are Cloudflare estimates. Percentages appear once a story has 20 readers.` Reuse the inbox page's inline style; tables scroll horizontally on narrow screens.
- [ ] **Step 4:** `cd worker && npm test`. Expected: all pass.
- [ ] **Step 5:** Commit.

### Task 3: `/stats` route and config

**Files:**
- Modify: `worker/src/index.js` (route + handler)
- Modify: `worker/wrangler.toml` (`CF_ACCOUNT_ID` var; secret listed in the comment block)
- Modify: `worker/test/routes.test.mjs`

**Interfaces:**
- Consumes: everything Task 2 produces; existing `inboxGate`, `inboxResponse`.
- Produces: `GET /stats` → 200 HTML, or the gate's 401/429/503.

- [ ] **Step 1: Write failing tests** in `routes.test.mjs` (stub `globalThis.fetch` per test and restore it after):
  - no credentials → 401 with `WWW-Authenticate`; wrong password → 401 and counts toward the lockout (same as `/inbox`).
  - correct password, no `CF_ANALYTICS_TOKEN`, a seeded reaction and note → 200, `Content-Type` html, `Cache-Control: no-store`, `X-Frame-Options: DENY`, body contains `Readers unavailable` and the story's title from the stubbed page list.
  - correct password with token, stub returning 25 readers for a story with 5 reactions → body contains `20%`.
  - a reaction dated before the range start is excluded from the 30-day view and included in `?range=all`.
- [ ] **Step 2:** `cd worker && npm test`. Expected: the new tests FAIL with 404.
- [ ] **Step 3:** Add `case "GET /stats": return (await inboxGate(request, env)) ?? stats(request, env);`. `stats` computes `rangeBounds(url.searchParams.get("range") ?? "30", today)`, runs the D1 queries grouped by page (and by reaction) with `date(created_at) BETWEEN ? AND ?` for the current window and totals-only for the previous window, calls `fetchPages` and `fetchReaders` (current and previous), then `buildStats` and `renderStats`. Add a `Stats` link next to the `Notes` heading on `/inbox`.
- [ ] **Step 4:** `cd worker && npm test`. Expected: all pass. Then run the Worker locally against a local D1 (as in the reader-responses plan's Task 3) and open `/stats` in Playwright with credentials; screenshot at deviceScaleFactor 1 for the self-check.
- [ ] **Step 5:** Commit and push.

### Task 4: Deploy (ask Teddy first)

- [ ] **Step 1:** Ask Teddy to create an API token with only **Account Analytics: Read** for the account, and save it on the Worker as the secret `CF_ANALYTICS_TOKEN`. It never passes through chat.
- [ ] **Step 2:** Merge the Hugo change first (via PR) so `stats-pages.json` is live; confirm `curl -s https://teddywrites.win/en/stats-pages.json` returns JSON.
- [ ] **Step 3:** Upload the Worker with the same bindings as today plus the `CF_ACCOUNT_ID` var, keeping existing secrets.
- [ ] **Step 4:** Smoke test: `/stats` without credentials → 401; `/reactions?page=/en/` still 200. Teddy opens `/stats` and confirms readers show.
