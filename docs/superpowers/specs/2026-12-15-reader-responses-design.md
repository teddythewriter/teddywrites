# Reader responses: design

Date: 2026-12-15
Status: approved (Sinhala labels dropped at review; English labels everywhere)

## Intent

Let readers respond to a story without turning the site into a comment section. The writing is personal. Public threads on a small site usually sit empty or fill with spam, and neither suits the site. Readers get two things instead:

1. A one-tap **reaction** at the end of each piece, so Teddy can see what landed.
2. An optional **private note** to Teddy, which is never shown on the site, like replying to a letter.

## Goals

- Works on every entry page (stories, fragments, letters, serial chapters, Sinhala stories). Section index pages don't get it.
- No accounts, logins or third-party trackers.
- Labels are English on every page, Sinhala stories included (Teddy's call).
- Teddy can read notes in one private place.
- The site stays fast and readable without JavaScript. Without it the block doesn't appear.

## Non-goals

- Public comments or replies between readers.
- Email notifications. The only Cloudflare zone on the account belongs to an unrelated business, so there's no domain to send from. This can be added later if Teddy gets a domain.
- Analytics beyond reaction counts.

## Anti-goals (a failure even if it works)

- A loud UI: emoji bars, "Be the first to comment!", counters showing 0.
- Collecting or storing readers' IP addresses or anything identifying beyond what they choose to type.
- A spam inbox Teddy stops opening.

## What readers see

At the end of the story, after the tags and before "related":

```
        Did this stay with you?

   [ Stayed with me ]  [ Felt this ]  [ Made me think ]
                          12 readers

   Write to Teddy (only Teddy reads this) ▸
```

- Tapping a reaction highlights it, sends it and disables the row ("Thank you."). Each browser can react once per story, and the choice is remembered in localStorage.
- Counts show only when a story has **3 or more** reactions in total, as "N readers". Per-button counts are never shown.
- "Write to Teddy" expands a textarea (max 1000 characters), an optional "Name or how to reach you" field (max 120 characters) and a Send button. After sending: "Sent. Thank you for reading."

## Approaches considered

1. **Cloudflare Worker + D1 (chosen).** One small Worker on workers.dev stores reactions and notes in a D1 database and serves a private inbox page. It's free-tier, on an account Teddy already uses, and keeps all data under Teddy's control. It works from both places the site is served: GitHub Pages (canonical) and teddywrites.pages.dev.
2. **Cloudflare Pages Functions.** These run on the same origin, but only the pages.dev copy gets them. The canonical github.io site would still need cross-origin calls, so this gains nothing.
3. **Third-party services** (giscus for comments, Formspree for notes). These are quick, but giscus needs GitHub accounts, which Sinhala readers coming from Facebook won't have. It's also public comments, which is an anti-goal. Formspree's free tier caps submissions, and the data lives elsewhere.

## How it's built

- **Worker** `teddywrites-responses` (code in `worker/` in this repo, deployed to `teddywrites-responses.<account>.workers.dev`):
  - `GET  /reactions?page=<path>` returns `{ total }`, where total is 0 if under 3, so the client hides it.
  - `POST /reactions` with `{ page, reaction }`, where reaction is one of `stayed|felt|think`.
  - `POST /notes` with `{ page, body, contact?, website? }`. `website` is a hidden honeypot field: if it's filled in, the Worker reports success and stores nothing.
  - `GET  /inbox` is an HTML list of notes, newest first, each showing the page, time, contact and body, with a delete button. It's protected with HTTP Basic auth, and the password is a Worker secret (`INBOX_PASSWORD`) Teddy sets.
  - CORS allows only `https://teddythewriter.github.io`, `https://teddywrites.pages.dev` and `http://localhost:1313`.
  - Abuse limits: a salted SHA-256 of IP + day decides rate limits (at most 1 reaction per page and 5 notes per day per hash). Only the hash is stored, and it rotates daily, so raw IPs are never kept.
  - `page` must match `^/teddywrites/` or `^/`, with a length cap, so arbitrary strings aren't stored.
- **D1** database `teddywrites-responses`, with tables `reactions(page, reaction, ip_day_hash, created_at)` and `notes(id, page, body, contact, created_at)`.
- **Site:** a partial `reader-responses.html` included in `posts/single.html`, plus `assets/js/responses.js` loaded only on those pages, and styles in the theme's existing CSS. The Worker URL lives in `hugo.toml` under `[params.responses] endpoint`, so turning it off means removing that one line.

## Left to the builder

- Exact styling, matched to the existing story footer and pills.
- Where the Worker's error responses show up in the UI: a quiet "Couldn't send, try again." is enough.
- Tests: Worker logic with plain Node tests (`node --test`), in the same style as `scripts/opening-line.test.mjs`.

## Addendum (2026-12-15): teddywrites.win and email alerts

Teddy bought `teddywrites.win` through Cloudflare Registrar (the zone is active on the account) and approved both of these:

- **The site moves to `https://teddywrites.win/`.** `baseURL` changes to the new domain, and the domain is attached to the existing Cloudflare Pages project. The GitHub Pages deploy becomes a forwarding copy: every page there is a stub with a canonical link and an instant redirect to the same path on teddywrites.win. Old links keep working and nothing is listed twice. *(Builder's call: a redirect rather than a second full copy, because a full copy built with a root `baseURL` would break its asset paths under `/teddywrites/`.)*
- **The Worker moves to `https://responses.teddywrites.win`** (a Workers custom domain). `https://teddywrites.win` is added to the CORS allowlist. Inbox links point to `https://teddywrites.win<page>`.
- **Email alerts.** After a note is stored, the Worker sends Teddy a plain-text and HTML email through the Email Service binding (`env.EMAIL.send`), from `notes@teddywrites.win`. The subject is `New note on <page>`. The email holds the page link, the contact (if any) and the note. The recipient address is the `NOTIFY_TO` secret, set in the dashboard, so Teddy's address never goes into the repo. The email is sent after the note is saved, in `ctx.waitUntil`. If sending fails, the reader still sees success and the note stays in the inbox. If `EMAIL` or `NOTIFY_TO` is missing, no email is sent.
- Non-goal update: email is now in scope. Everything else is unchanged.
