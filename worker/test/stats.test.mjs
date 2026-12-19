import { test } from "node:test";
import assert from "node:assert/strict";
import {
  rangeBounds, dateChunks, analyticsPath, fetchReaders, fetchPages, buildStats, renderStats,
} from "../src/stats.js";

const SITE_TAG = "61dbb420b101456fa3798b9c173e1d4f";
const OTHER_TAG = "ca97592798294c5982c48f4139fdef7f";
const env = { CF_ANALYTICS_TOKEN: "tok", CF_ACCOUNT_ID: "acct" };

function stubFetch(rowsOrBody, { ok = true } = {}) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const body = Array.isArray(rowsOrBody)
      ? { data: { viewer: { accounts: [{ rumPageloadEventsAdaptiveGroups: rowsOrBody }] } }, errors: null }
      : rowsOrBody;
    return new Response(JSON.stringify(body), { status: ok ? 200 : 500 });
  };
  fn.calls = calls;
  return fn;
}

const row = (host, path, count) => ({ count, dimensions: { requestHost: host, requestPath: path } });

const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5 + 1;

test("rangeBounds: 30-day window and the one before it", () => {
  assert.deepEqual(rangeBounds("30", "2027-01-31"), {
    range: "30", start: "2027-01-02", end: "2027-01-31", prevStart: "2026-12-03", prevEnd: "2027-01-01",
  });
});

test("rangeBounds: unknown range is 30, all starts at first reaction day", () => {
  assert.deepEqual(rangeBounds("bogus", "2027-01-31"), rangeBounds("30", "2027-01-31"));
  const all = rangeBounds("all", "2027-01-31");
  assert.equal(all.range, "all");
  assert.equal(all.start, "2026-12-15");
  assert.equal(all.end, "2027-01-31");
  assert.equal(all.prevStart, null);
  assert.equal(all.prevEnd, null);
  const ninety = rangeBounds("90", "2027-03-31");
  assert.equal(days(ninety.start, ninety.end), 90);
  assert.equal(days(ninety.prevStart, ninety.prevEnd), 90);
});

test("dateChunks: contiguous chunks of at most 90 days", () => {
  const chunks = dateChunks("2026-01-01", "2026-12-31");
  assert.equal(chunks.length, 5);
  assert.equal(chunks[0][0], "2026-01-01");
  assert.equal(chunks.at(-1)[1], "2026-12-31");
  for (const [a, b] of chunks) assert.ok(days(a, b) <= 90 && days(a, b) >= 1);
  for (let i = 1; i < chunks.length; i++) assert.equal(days(chunks[i - 1][1], chunks[i][0]), 2);
});

test("analyticsPath strips the github.io project prefix only", () => {
  assert.equal(analyticsPath("teddythewriter.github.io", "/teddywrites/en/x/"), "/en/x/");
  assert.equal(analyticsPath("teddywrites.win", "/en/x/"), "/en/x/");
  assert.equal(analyticsPath("teddywrites.win", "/teddywrites/en/x/"), "/teddywrites/en/x/");
});

test("fetchReaders: no token means null and no request", async () => {
  const f = stubFetch([]);
  assert.equal(await fetchReaders({}, "2026-12-15", "2026-12-19", f), null);
  assert.equal(f.calls.length, 0);
});

test("fetchReaders: sums one story across both hosts", async () => {
  const f = stubFetch([
    row("teddywrites.win", "/en/a/", 30),
    row("teddythewriter.github.io", "/teddywrites/en/a/", 10),
    row("teddywrites.win", "/en/b/", 5),
  ]);
  const readers = await fetchReaders(env, "2026-12-15", "2026-12-19", f);
  assert.equal(readers.get("/en/a/"), 40);
  assert.equal(readers.get("/en/b/"), 5);
  const { url, init, body } = f.calls[0];
  assert.equal(url, "https://api.cloudflare.com/client/v4/graphql");
  assert.equal(init.headers.Authorization, "Bearer tok");
  const sent = JSON.stringify(body);
  assert.ok(sent.includes(SITE_TAG));
  assert.ok(!sent.includes(OTHER_TAG));
  assert.equal(body.variables.account, "acct");
});

test("fetchReaders: GraphQL errors or HTTP failure mean null", async () => {
  assert.equal(await fetchReaders(env, "2026-12-15", "2026-12-19", stubFetch({ data: null, errors: [{ message: "no" }] })), null);
  assert.equal(await fetchReaders(env, "2026-12-15", "2026-12-19", stubFetch([], { ok: false })), null);
  const throws = async () => { throw new Error("network"); };
  assert.equal(await fetchReaders(env, "2026-12-15", "2026-12-19", throws), null);
});

test("fetchReaders: a 200-day range is asked in 3 pieces and summed", async () => {
  const f = stubFetch([row("teddywrites.win", "/en/a/", 7)]);
  const readers = await fetchReaders(env, "2026-01-01", "2026-07-19", f);
  assert.equal(f.calls.length, 3);
  assert.equal(readers.get("/en/a/"), 21);
});

test("fetchPages: any failure is an empty list", async () => {
  assert.deepEqual(await fetchPages(async () => { throw new Error("x"); }), []);
  assert.deepEqual(await fetchPages(async () => new Response("nope", { status: 500 })), []);
  const pages = [{ path: "/en/a/", title: "A", lang: "en", form: "story" }];
  assert.deepEqual(await fetchPages(async () => new Response(JSON.stringify(pages))), pages);
});

const PAGES = [
  { path: "/en/a/", title: "A", lang: "en", form: "story" },
  { path: "/en/b/", title: "B", lang: "si", form: "story" },
  { path: "/en/c/", title: "C", lang: "en", form: "story" },
  { path: "/en/quiet/", title: "Quiet", lang: "si", form: "story" },
];

function sample(readers = new Map([["/en/a/", 40], ["/en/b/", 10], ["/en/c/", 100]])) {
  return buildStats({
    pages: PAGES,
    readers,
    reactions: [
      { page: "/en/a/", reaction: "felt", n: 3 },
      { page: "/en/a/", reaction: "think", n: 1 },
      { page: "/en/b/", reaction: "stayed", n: 5 },
      { page: "/en/c/", reaction: "felt", n: 2 },
      { page: "/en/gone/", reaction: "felt", n: 1 },
    ],
    notes: [{ page: "/en/a/", n: 2 }, { page: "/en/gone/", n: 1 }],
    prevTotals: { readers: 50, reactions: 4, notes: 1 },
  });
}

test("buildStats: shares, small-number honesty, totals include unknown paths", () => {
  const s = sample();
  const a = s.rows.find((r) => r.path === "/en/a/");
  assert.deepEqual(a, { path: "/en/a/", title: "A", lang: "en", readers: 40, stayed: 0, felt: 3, think: 1, notes: 2, share: 0.1 });
  const b = s.rows.find((r) => r.path === "/en/b/");
  assert.equal(b.share, null);
  assert.equal(b.stayed, 5);
  assert.equal(s.rows.some((r) => r.path === "/en/gone/"), false);
  assert.equal(s.rows.length, 4);
  assert.deepEqual(s.totals, { readers: 150, reactions: 12, notes: 3, share: 0.08 });
  assert.deepEqual(s.prev, { readers: 50, reactions: 4, notes: 1 });
});

test("buildStats: sorted by share, then readers, empty rows last", () => {
  assert.deepEqual(sample().rows.map((r) => r.path), ["/en/a/", "/en/c/", "/en/b/", "/en/quiet/"]);
});

test("buildStats: no analytics means no readers and no shares", () => {
  const s = sample(null);
  assert.equal(s.totals.readers, null);
  assert.equal(s.totals.share, null);
  assert.ok(s.rows.every((r) => r.share === null && r.readers === null));
  assert.equal(s.rows.at(-1).path, "/en/quiet/");
});

test("buildStats: Sinhala and English are summed separately", () => {
  const { languages } = sample();
  assert.deepEqual(languages.en, { readers: 140, share: 6 / 140 });
  assert.deepEqual(languages.si, { readers: 10, share: null });
});

test("renderStats: escapes titles and shows the range links", () => {
  const s = buildStats({
    pages: [{ path: "/en/x/", title: "<script>x</script> & co", lang: "en", form: "" }],
    readers: null, reactions: [], notes: [], prevTotals: null,
  });
  const html = renderStats(s, rangeBounds("30", "2027-01-31"));
  assert.ok(html.includes("&lt;script&gt;x&lt;/script&gt; &amp; co"));
  assert.ok(!html.includes("<script>x"));
  assert.ok(html.includes("Readers unavailable"));
  assert.ok(html.includes("—"));
  for (const href of ['href="?range=30"', 'href="?range=90"', 'href="?range=all"', 'href="/inbox"']) assert.ok(html.includes(href), href);
});

test("renderStats: percentages and comparison with the previous window", () => {
  const html = renderStats(sample(), rangeBounds("30", "2027-01-31"));
  assert.ok(html.includes("10%"));
  assert.ok(html.includes("vs 50"));
  assert.ok(html.includes("Readers (estimated)"));
});

test("renderStats: inactive stories fold away; Reacted sits next to Readers", () => {
  const html = renderStats(sample(), rangeBounds("30", "2027-01-31"));
  const [active, folded] = html.split("<details");
  assert.ok(folded, "has a folded section");
  assert.ok(folded.includes("1 story with no readers or reactions"));
  assert.ok(folded.includes(">Quiet<"));
  assert.ok(!active.includes(">Quiet<"));
  assert.ok(active.indexOf("<th>Readers</th><th>Reacted</th>") > 0);
});

test("buildStats: with no page list, rows fall back to the paths seen, titled by path", () => {
  const s = buildStats({
    pages: [],
    readers: new Map([["/en/a/", 30], ["/", 500]]),
    reactions: [{ page: "/en/a/", reaction: "felt", n: 3 }],
    notes: [{ page: "/en/b/", n: 1 }],
    prevTotals: null,
  });
  assert.deepEqual(s.rows.map((r) => [r.path, r.title]), [["/en/a/", "/en/a/"], ["/en/b/", "/en/b/"]]);
  assert.equal(s.rows[0].share, 0.1);
});
