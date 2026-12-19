// Private reader stats: readers from Cloudflare Web Analytics, reactions and notes from D1.

import { escapeHtml } from "./index.js";

export const ALL_TIME_START = "2026-12-15";
export const MIN_READERS_FOR_SHARE = 20;
// The beacon in themes/teddywrites/layouts/_default/baseof.html. The account also
// holds an unrelated site; only this tag is ever queried.
const SITE_TAG = "61dbb420b101456fa3798b9c173e1d4f";
const HOSTS = ["teddywrites.win", "teddythewriter.github.io"];
const GRAPHQL_URL = "https://api.cloudflare.com/client/v4/graphql";
const PAGES_URL = "https://teddywrites.win/en/stats-pages.json";
const DAY = 864e5;

const addDays = (date, n) => new Date(Date.parse(date) + n * DAY).toISOString().slice(0, 10);

export function rangeBounds(range, today) {
  if (range === "all") {
    return { range: "all", start: ALL_TIME_START, end: today, prevStart: null, prevEnd: null };
  }
  const span = range === "90" ? 90 : 30;
  const start = addDays(today, -(span - 1));
  const prevEnd = addDays(start, -1);
  return { range: String(span), start, end: today, prevStart: addDays(prevEnd, -(span - 1)), prevEnd };
}

export function dateChunks(start, end, maxDays = 90) {
  const chunks = [];
  for (let from = start; from <= end; from = addDays(from, maxDays)) {
    const to = addDays(from, maxDays - 1);
    chunks.push([from, to < end ? to : end]);
  }
  return chunks;
}

export function analyticsPath(host, path) {
  return host === "teddythewriter.github.io" ? path.replace(/^\/teddywrites(?=\/)/, "") : path;
}

const READERS_QUERY = `query Readers($account: String!, $start: Date!, $end: Date!, $site: String!, $hosts: [String!]) {
  viewer { accounts(filter: { accountTag: $account }) {
    rumPageloadEventsAdaptiveGroups(limit: 5000, filter: {
      date_geq: $start, date_leq: $end, siteTag: $site, requestHost_in: $hosts
    }) { count dimensions { requestHost requestPath } }
  } }
}`;

export async function fetchReaders(env, start, end, fetchFn = fetch) {
  if (!env.CF_ANALYTICS_TOKEN) return null;
  const readers = new Map();
  try {
    for (const [from, to] of dateChunks(start, end)) {
      const res = await fetchFn(GRAPHQL_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${env.CF_ANALYTICS_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          query: READERS_QUERY,
          variables: { account: env.CF_ACCOUNT_ID, start: from, end: to, site: SITE_TAG, hosts: HOSTS },
        }),
      });
      if (!res.ok) return null;
      const body = await res.json();
      if (body.errors?.length) return null;
      const rows = body.data?.viewer?.accounts?.[0]?.rumPageloadEventsAdaptiveGroups;
      if (!Array.isArray(rows)) return null;
      for (const { count, dimensions } of rows) {
        const path = analyticsPath(dimensions.requestHost, dimensions.requestPath);
        readers.set(path, (readers.get(path) ?? 0) + Number(count));
      }
    }
  } catch (err) {
    console.error("analytics fetch failed", err?.message);
    return null;
  }
  return readers;
}

export async function fetchPages(fetchFn = fetch) {
  try {
    const res = await fetchFn(PAGES_URL, { cf: { cacheTtl: 300 } });
    if (!res.ok) return [];
    const pages = await res.json();
    return Array.isArray(pages) ? pages : [];
  } catch {
    return [];
  }
}

const isEmptyRow = (r) => !r.readers && !r.stayed && !r.felt && !r.think && !r.notes;

const shareOf = (reactions, readers) =>
  readers === null || readers === undefined || readers < MIN_READERS_FOR_SHARE ? null : reactions / readers;

export function buildStats({ pages, readers, reactions, notes, prevTotals }) {
  if (!pages.length) {
    // Page list unavailable: list what readers reacted to or wrote about, titled by path.
    // Analytics paths are left out because they include the home and section pages.
    const paths = [...new Set([...reactions, ...notes].map((r) => r.page))];
    pages = paths.map((path) => ({ path, title: path, lang: path.includes("/sinhala/") ? "si" : "en", form: "" }));
  }
  const rows = new Map(pages.map((p) => [p.path, {
    path: p.path, title: p.title, lang: p.lang,
    readers: readers ? readers.get(p.path) ?? 0 : null,
    stayed: 0, felt: 0, think: 0, notes: 0, share: null,
  }]));
  let reactionTotal = 0;
  for (const { page, reaction, n } of reactions) {
    reactionTotal += n;
    const row = rows.get(page);
    if (row && reaction in row) row[reaction] += n;
  }
  let noteTotal = 0;
  for (const { page, n } of notes) {
    noteTotal += n;
    const row = rows.get(page);
    if (row) row.notes += n;
  }
  const languages = { si: { readers: 0, reacted: 0 }, en: { readers: 0, reacted: 0 } };
  let readerTotal = 0;
  for (const row of rows.values()) {
    const reacted = row.stayed + row.felt + row.think;
    row.share = shareOf(reacted, row.readers);
    const lang = languages[row.lang] ?? languages.en;
    lang.readers += row.readers ?? 0;
    lang.reacted += reacted;
    readerTotal += row.readers ?? 0;
  }
  const sorted = [...rows.values()].sort((a, b) =>
    (isEmptyRow(a) - isEmptyRow(b))
    || ((b.share ?? -1) - (a.share ?? -1))
    || ((b.readers ?? 0) - (a.readers ?? 0))
    || a.title.localeCompare(b.title));
  const totalReaders = readers ? readerTotal : null;
  const langLine = (l) => ({ readers: readers ? l.readers : null, share: shareOf(l.reacted, readers ? l.readers : null) });
  return {
    totals: { readers: totalReaders, reactions: reactionTotal, notes: noteTotal, share: shareOf(reactionTotal, totalReaders) },
    prev: prevTotals,
    rows: sorted,
    languages: { si: langLine(languages.si), en: langLine(languages.en) },
  };
}

const pct = (share) => (share === null ? "—" : `${Math.round(share * 100)}%`);
const num = (n) => (n === null || n === undefined ? "—" : String(n));

export function renderStats(stats, bounds) {
  const { totals, prev, rows, languages } = stats;
  const vs = (key) => (prev && prev[key] !== null && prev[key] !== undefined ? ` <span class="vs">vs ${escapeHtml(num(prev[key]))}</span>` : "");
  const tile = (label, value, key) => `<div class="tile"><div class="label">${label}</div><div class="value">${escapeHtml(value)}${key ? vs(key) : ""}</div></div>`;
  const readersTile = totals.readers === null
    ? `<div class="tile"><div class="label">Readers (estimated)</div><div class="value small">Readers unavailable</div></div>`
    : tile("Readers (estimated)", num(totals.readers), "readers");
  const ranges = [["30", "Last 30 days"], ["90", "Last 90 days"], ["all", "All time"]]
    .map(([r, label]) => `<a href="?range=${r}"${r === bounds.range ? ' aria-current="page"' : ""}>${label}</a>`).join(" · ");
  const langName = { si: "Sinhala", en: "English" };
  const langLine = ["si", "en"].map((k) => `${langName[k]}: ${escapeHtml(num(languages[k].readers))} readers, ${pct(languages[k].share)} reacted`).join(" · ");
  const head = "<thead><tr><th>Story</th><th>Lang</th><th>Readers</th><th>Reacted</th><th>Stayed</th><th>Felt</th><th>Think</th><th>Notes</th></tr></thead>";
  const table = (list) => `<div class="scroll"><table>${head}<tbody>${list.map((r) => `<tr>
      <td><a href="https://teddywrites.win${escapeHtml(r.path)}"${r.lang === "si" ? ' lang="si"' : ""}>${escapeHtml(r.title)}</a></td>
      <td>${r.lang === "si" ? "SI" : "EN"}</td><td>${num(r.readers)}</td><td>${pct(r.share)}</td><td>${r.stayed}</td><td>${r.felt}</td><td>${r.think}</td><td>${r.notes}</td>
    </tr>`).join("")}</tbody></table></div>`;
  const active = rows.filter((r) => !isEmptyRow(r));
  const quiet = rows.filter(isEmptyRow);
  const folded = quiet.length
    ? `<details><summary>${quiet.length} ${quiet.length === 1 ? "story" : "stories"} with no readers or reactions in this range</summary>${table(quiet)}</details>`
    : "";
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Reader stats · teddywrites</title>
<style>body{font:16px/1.6 Georgia,serif;max-width:52rem;margin:2rem auto;padding:0 1rem;color:#222}
a{color:inherit}a[aria-current]{font-weight:bold;text-decoration:none}.muted,.vs,.label{color:#777;font-size:.85rem}.tiles{display:flex;flex-wrap:wrap;gap:1rem;margin:1rem 0}
.tile{border-top:1px solid #ddd;padding-top:.4rem;min-width:8rem}.value{font-size:1.5rem}.value.small{font-size:1rem}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:.9rem}th,td{padding:.4rem .5rem;border-top:1px solid #eee;text-align:right;white-space:nowrap}
th:first-child,td:first-child{text-align:left;white-space:normal}th{color:#777;font-weight:normal}summary{cursor:pointer;color:#777;margin:1.5rem 0 .5rem}</style>
<h1>Reader stats</h1>
<p class="muted">${ranges} · <a href="/inbox">Notes</a></p>
<p class="muted">${escapeHtml(bounds.start)} to ${escapeHtml(bounds.end)}</p>
<div class="tiles">${readersTile}${tile("Reactions", num(totals.reactions), "reactions")}${tile("Notes", num(totals.notes), "notes")}${tile("Reacted", pct(totals.share))}</div>
<p>${langLine}</p>
${active.length ? table(active) : "<p>No readers or reactions in this range yet.</p>"}${folded}
<p class="muted">Reader numbers are Cloudflare estimates. Percentages appear once a story has 20 readers.</p></html>`;
}
