# Reader Responses Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a one-tap reaction row and an optional private note to Teddy at the end of every entry page, backed by a Cloudflare Worker + D1 that also serves a password-protected inbox.

**Architecture:** A single-module Worker (`worker/src/index.js`) exports pure helpers plus a `fetch` handler that talks to D1 through `env.DB`. Tests run the real handler in Node against a tiny D1-shaped adapter over `node:sqlite`, using the same `schema.sql`. The site gets one Hugo partial, one browser script with exported pure helpers (tested like `opening-line.js`), and CSS appended to `main.css`. The Worker URL lives in `hugo.toml`, so the feature is off until it is set.

**Tech Stack:** Cloudflare Workers (ES modules), D1 (SQLite), Hugo 0.154+/0.165, vanilla JS, `node --test` on Node 22 (`node:sqlite`).

**Spec:** `docs/superpowers/specs/2026-12-15-reader-responses-design.md`

## Global Constraints

- Reactions are exactly `stayed`, `felt`, `think`. Labels: "Stayed with me", "Felt this", "Made me think". Heading: "Did this stay with you?" English on every page, Sinhala stories included.
- A count shows only when a page's total ≥ 3, as "N readers". `GET /reactions` returns `{ total: 0 }` below 3. Per-button counts are never exposed.
- Note body: 1–1000 characters after trimming. Contact: optional, ≤ 120 characters. Hidden honeypot field `website`: if it's non-empty, respond `200 {ok:true}` and store nothing.
- Rate limits are keyed on `ipDayHash = sha256(SALT + ip + YYYY-MM-DD UTC)` as hex: 1 reaction per page per hash, 5 notes per hash per day. Raw IPs are never stored or logged.
- `page`: must start with `/`, be ≤ 200 characters and match `^/[A-Za-z0-9/_\-.%]*$`. Anything else gets a 400.
- CORS allows only `https://teddythewriter.github.io`, `https://teddywrites.pages.dev` and `http://localhost:1313`.
- `/inbox` uses HTTP Basic auth with any username and password `env.INBOX_PASSWORD`. If the secret is unset, `/inbox` returns 503. Never fall open.
- The block only appears on `layouts/posts/single.html` pages, and only when `site.Params.responses.endpoint` is set. Without JS, nothing renders. The block is built by JS from a `<div hidden>` placeholder.
- UI copy, exactly as written: "Thank you." after a reaction. "Write to Teddy (only Teddy reads this)" for the toggle. "Name or how to reach you (optional)" for the contact field. "Sent. Thank you for reading." after sending. "Couldn't send, try again." on any failure.

## Review Focus

1. **The same reader taps twice, or from two tabs.** Expect one stored reaction, and the second attempt to show "Thank you." rather than an error. The server returns `200 {ok:true, duplicate:true}`. This is tested in Task 2.
2. **The site is served from both github.io (`/teddywrites/...` paths) and pages.dev (`/...` paths).** The same story is two `page` keys. Expect the client to normalise by stripping a leading `/teddywrites` before sending. This is tested in Task 3 (`pageKey`).
3. **A note that is only whitespace, or over 1000 characters.** Expect a 400 and the client message "Couldn't send, try again." A note of exactly 1000 characters is accepted. This is tested in Task 2.
4. **A wrong or missing password on `/inbox`, or the secret not configured.** Expect 401 with `WWW-Authenticate`, or 503. Never show the list. This is tested in Task 2.
5. **A note containing HTML or script.** Expect it to show as text in the inbox, escaped. This is tested in Task 2.

---

### Task 1: Worker helpers, schema and test harness

**Files:**
- Create: `worker/schema.sql`, `worker/src/index.js` (helpers only in this task), `worker/test/d1.mjs`, `worker/test/helpers.test.mjs`, `worker/wrangler.toml`

**Interfaces:**
- Produces (named exports from `worker/src/index.js`):
  - `REACTIONS: readonly string[]` = `["stayed","felt","think"]`
  - `validPage(page: unknown): boolean`
  - `validateNote({body, contact}): {ok: true, body: string, contact: string|null} | {ok: false}`
  - `corsHeaders(origin: string|null): Record<string,string>`. Returns `Access-Control-Allow-Origin` with the origin echoed only when allowed, plus `Vary: Origin`, `Access-Control-Allow-Methods: GET, POST, OPTIONS` and `Access-Control-Allow-Headers: Content-Type`. Returns `{Vary:"Origin"}` alone when the origin isn't allowed.
  - `ipDayHash(ip: string, salt: string, now: Date): Promise<string>` returns 64 hex characters using `crypto.subtle`.
  - `escapeHtml(s: string): string`
  - `checkBasicAuth(header: string|null, password: string): boolean`
- Produces `worker/test/d1.mjs`: `makeD1(): D1Database-like` over `node:sqlite` `DatabaseSync(':memory:')`, with `schema.sql` applied. It supports `prepare(sql).bind(...args)` → `{ run(), all() → {results}, first() }`, all async.
- Schema:
  - `reactions(id INTEGER PK, page TEXT NOT NULL, reaction TEXT NOT NULL, ip_day_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(page, ip_day_hash))`
  - `notes(id INTEGER PK, page TEXT NOT NULL, body TEXT NOT NULL, contact TEXT, ip_day_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`
  - Index on `notes(ip_day_hash)`.
- `wrangler.toml`: `name = "teddywrites-responses"`, `main = "src/index.js"`, a `compatibility_date` of `"2026-12-01"`, and `[[d1_databases]] binding = "DB", database_name = "teddywrites-responses"`, with `database_id` left as the placeholder `"SET_AT_DEPLOY"`.

- [ ] **Step 1: Write failing tests** in `worker/test/helpers.test.mjs`:
  - `validPage`: accepts `"/sinhala/patient-zero/"` and `"/en/posts/death/"`. Rejects `""`, `"sinhala/x"`, `"/a b"`, `"/<x>"`, a 201-character path and `42`.
  - `validateNote`: rejects `{body:"   "}` and a 1001-character body. Accepts a body of exactly 1000 characters. Trims the body. `contact:""` becomes `null`. Rejects a 121-character contact.
  - `corsHeaders("https://teddythewriter.github.io")["Access-Control-Allow-Origin"]` equals that origin. `corsHeaders("https://evil.example")` has no ACAO key.
  - `ipDayHash("1.2.3.4","s",new Date("2026-12-15T10:00Z"))` matches `/^[0-9a-f]{64}$/`. It equals the same call with `"2026-12-15T23:59Z"` and differs from the call for `"2026-12-16T00:00Z"`.
  - `escapeHtml("<script>&\"'")` gives `"&lt;script&gt;&amp;&quot;&#39;"`.
  - `checkBasicAuth("Basic " + btoa("any:pw"), "pw")` is true. A wrong password, `null`, `"Bearer x"` and an empty password are all false.
  - `makeD1()` smoke test: insert a reaction and read it back.
- [ ] **Step 2: Run** `node --test worker/test/`. Expected: FAIL (missing exports).
- [ ] **Step 3: Implement** the schema, helpers, `makeD1` and `wrangler.toml` to the interfaces above. `checkBasicAuth` must return false for an empty password.
- [ ] **Step 4: Run** `node --test worker/test/`. Expected: all pass.
- [ ] **Step 5: Commit** with `git add worker && git commit -m "worker: reader responses helpers, schema, D1 test harness"`

### Task 2: Worker routes

**Files:**
- Modify: `worker/src/index.js` (add `default export { fetch }`)
- Create: `worker/test/routes.test.mjs`

**Interfaces:**
- Consumes: everything from Task 1. `env = { DB, SALT, INBOX_PASSWORD }`. The client IP comes from `request.headers.get("CF-Connecting-IP") ?? "0.0.0.0"`.
- Produces the HTTP API. All JSON responses carry `corsHeaders(origin)`.
  - `OPTIONS *` returns 204.
  - `GET /reactions?page=` returns `200 {total}`, which is 0 when under 3. A bad page gets 400.
  - `POST /reactions {page, reaction}` returns `200 {ok:true}`, or `200 {ok:true, duplicate:true}` on a UNIQUE conflict. A bad page or reaction gets 400.
  - `POST /notes {page, body, contact?, website?}` returns `200 {ok:true}`. The honeypot also gets 200 but stores nothing. Invalid input gets 400. A 6th note in a day from the same hash gets 429.
  - `GET /inbox` uses Basic auth. Without a password configured it returns 503. Bad credentials get `401` with `WWW-Authenticate: Basic realm="teddywrites inbox"`. Otherwise it returns an HTML page: notes newest first, each with the page, `created_at`, contact and body (all escaped), plus a `<form method="post" action="/inbox/delete">` holding a hidden `id`.
  - `POST /inbox/delete` (form-encoded `id`) uses the same auth, deletes the note and returns `303` to `/inbox`.
  - Anything else returns 404. Malformed JSON gets 400.

- [ ] **Step 1: Write failing tests** in `routes.test.mjs`, calling `worker.fetch(new Request(...), env)` with `env = {DB: makeD1(), SALT:"t", INBOX_PASSWORD:"pw"}`:
  - Three reactions from different `CF-Connecting-IP`s, then `GET` gives `total: 3`. Two reactions give `total: 0`.
  - The same IP reacting twice on the same page gives a second response of `{ok:true, duplicate:true}`, and only one row in the table (Review Focus 1).
  - `reaction:"love"` gets 400. `page:"x"` gets 400. Malformed JSON gets 400.
  - Notes: a valid note stores one row. A honeypot note gets 200 and leaves 0 rows. A whitespace-only body gets 400. A 1000-character body gets 200 and a 1001-character body gets 400 (Review Focus 3). The 6th note from the same IP gets 429.
  - `/inbox`: no auth gets 401 with a `WWW-Authenticate` header. A wrong password gets 401. With `INBOX_PASSWORD` unset it gets 503. With correct auth it returns 200 and the page contains `&lt;b&gt;hi&lt;/b&gt;` for a note body of `<b>hi</b>` (Review Focus 4 and 5).
  - `/inbox/delete` with auth removes the row and returns 303.
  - An `Origin: https://teddywrites.pages.dev` request gets that value echoed in ACAO.
  - `GET /nope` gets 404.
- [ ] **Step 2: Run** `node --test worker/test/`. Expected: route tests FAIL.
- [ ] **Step 3: Implement** the `fetch` handler. Use `INSERT ... ON CONFLICT(page, ip_day_hash) DO NOTHING` and check `meta.changes` for a duplicate. The `makeD1` adapter's `run()` must return `{meta:{changes}}`; extend it if needed. Count today's notes with `SELECT COUNT(*) AS n FROM notes WHERE ip_day_hash = ?`, since the hash already includes the date.
- [ ] **Step 4: Run** `node --test worker/test/`. Expected: all pass.
- [ ] **Step 5: Commit** with `git commit -am "worker: reactions, notes and inbox routes"`

### Task 3: Site block

**Files:**
- Create: `themes/teddywrites/layouts/_partials/reader-responses.html`, `themes/teddywrites/assets/js/responses.js`, `scripts/responses.test.mjs`
- Modify: `themes/teddywrites/layouts/posts/single.html` (include the partial after the tags footer, before `related.html`), `themes/teddywrites/assets/css/main.css` (append a `.reader-responses` block), `hugo.toml` (add a commented `# [params.responses]` with `# endpoint = ""`)

**Interfaces:**
- Consumes: the HTTP API from Task 2.
- Partial: renders only when `site.Params.responses.endpoint` is set: `<section class="reader-responses" hidden data-endpoint="…" aria-label="Reader responses"></section>`. It also renders the fingerprinted `responses.js` with `defer`, in the same pattern as `opening-line.js` in `home.html`.
- `responses.js` exports (via `module.exports` guard, like `opening-line.js`):
  - `pageKey(pathname: string): string`. This strips one leading `/teddywrites` segment, so `"/teddywrites/en/sinhala/x/"` becomes `"/en/sinhala/x/"` and `"/en/sinhala/x/"` stays unchanged.
  - `countLabel(total: number): string`. This gives `""` below 3 and `"N readers"` otherwise.
- In the browser, the script fills the section with the heading, three `<button type="button">` reactions (`aria-pressed`), the count line (`aria-live="polite"`), and a `<details>` element whose `<summary>` reads "Write to Teddy (only Teddy reads this)". Inside the details: a `<textarea maxlength="1000" required>`, a contact `<input maxlength="120">`, an off-screen honeypot `<input name="website" tabindex="-1" autocomplete="off">` and a submit button. The script then unhides the section. A reaction stored in localStorage under `tw-reacted:<pageKey>` restores the pressed state and disables the row.

- [ ] **Step 1: Write failing tests** in `scripts/responses.test.mjs`: the `pageKey` cases above, plus `"/teddywrites"` and `"/teddywritesx/a/"` (that one is left unchanged). For `countLabel`: 0 and 2 give `""`, and 3 gives `"3 readers"`.
- [ ] **Step 2: Run** `node --test scripts/`. Expected: the new tests FAIL and the existing `opening-line` tests pass.
- [ ] **Step 3: Implement** the partial, the script, the CSS (quiet: reuse `.pill` styling for buttons, muted text, no emoji) and the template include.
- [ ] **Step 4: Verify.** Run `node --test scripts/`, which should all pass. Then build twice with Hugo:
  - **With the endpoint unset:** `grep -L reader-responses public/en/sinhala/patient-zero/index.html` lists the file, and `check_site.py` and `check_home.py` pass.
  - **With a temporary `endpoint = "http://localhost:8787"`:** the section and the script tag appear on `/en/sinhala/patient-zero/`, and not on `/en/sinhala/` (the index).
  - **Run it against the real Worker locally:** start the Worker with a small Node server that wraps `fetch` around `makeD1()`, and serve `public/`. Then use Playwright to click a reaction and send a note, and check the "Thank you." and "Sent. Thank you for reading." text.
- [ ] **Step 5: Commit** with `git commit -am "site: reader responses block"`. Leave the endpoint commented out in `hugo.toml`.

### Task 5: teddywrites.win + email alerts (repo side)

**Files:** Modify `worker/src/index.js`, `worker/wrangler.toml`, `worker/test/routes.test.mjs`, `hugo.toml`, `.github/workflows/hugo.yaml`. Create `scripts/redirect_stubs.py` and `scripts/redirect_stubs.test.py`.

**Interfaces:**
- `export default { fetch(request, env, ctx) }`, where `ctx.waitUntil(promise)` is used for the email. `env` gains `EMAIL` (`{ send({from,to,subject,text,html}) }`), `NOTIFY_TO` and `NOTIFY_FROM` (default `"notes@teddywrites.win"`).
- `export function noteEmail({page, body, contact}, {from, to}) -> {from, to, subject, text, html}`. The subject is `New note on ${page}`. The link is `https://teddywrites.win${page}`. The html is fully escaped.
- `scripts/redirect_stubs.py SRC DEST BASE`. For every `index.html` and `404.html` under SRC, it writes a stub at the same relative path under DEST. Each stub holds `<link rel="canonical" href="BASE/path">`, `<meta http-equiv="refresh" content="0; url=BASE/path">`, `<meta name="robots" content="noindex">` and a plain link.

- [ ] **Step 1: Failing tests.**
  - The routes test checks that a valid note with a fake `EMAIL` + `NOTIFY_TO` calls `send` once, to NOTIFY_TO from `notes@teddywrites.win`, with the escaped body in the html.
  - If `send` throws, the note request still gets 200 and the row is stored.
  - Without `NOTIFY_TO`, `send` is never called.
  - A honeypot note never triggers `send`.
  - An `https://teddywrites.win` origin is echoed in CORS.
  - `redirect_stubs` tests: `index.html` at `en/sinhala/x/` gives a stub with canonical `https://teddywrites.win/en/sinhala/x/`. Root `index.html` gives canonical `https://teddywrites.win/`.
- [ ] **Step 2:** Run `npm --prefix worker test` and `python3 scripts/redirect_stubs.test.py`. Expected: FAIL.
- [ ] **Step 3:** Implement. Set `baseURL = "https://teddywrites.win/"`. The workflow builds the site, runs both checks, then builds stubs into `public-gh/` and uploads that. In wrangler.toml: `routes = [{ pattern = "responses.teddywrites.win", custom_domain = true }]`, `[[send_email]] name = "EMAIL"`, and `[vars] NOTIFY_FROM = "notes@teddywrites.win"`.
- [ ] **Step 4:** All tests pass. A Hugo build plus both check scripts pass. Stubs build from it without error.
- [ ] **Step 5:** Commit.

### Task 4: Deploy (needs Teddy's go-ahead first)

- [ ] **Step 1: Ask Teddy before creating anything on Cloudflare.**
- [ ] **Step 2:** Create the D1 database `teddywrites-responses` via the Cloudflare API, apply `schema.sql`, and put the real `database_id` in `wrangler.toml`.
- [ ] **Step 3:** Enable Email Sending for `teddywrites.win`. Upload the Worker `teddywrites-responses` with the bindings `DB`, `EMAIL` (send_email), `NOTIFY_FROM` and a random `SALT` secret. Attach the custom domain `responses.teddywrites.win`. Attach `teddywrites.win` to the Pages project `teddywrites`.
- [ ] **Step 4:** Teddy sets `INBOX_PASSWORD` and `NOTIFY_TO` in the Cloudflare dashboard (Workers → teddywrites-responses → Settings → Variables and secrets), so the password never passes through chat. Check that `/inbox` returns 503 before it's set and 401 after.
- [ ] **Step 5: Smoke test against the live Worker.** `GET /reactions?page=/en/` returns `{"total":0}`, and an OPTIONS request from the github.io origin echoes ACAO.
- [ ] **Step 6:** Set `[params.responses] endpoint` in `hugo.toml` to the live URL, rebuild, run both check scripts, commit and push, and open a PR.
