// Reader responses for teddywrites: reactions, private notes and a password-protected inbox.

import { rangeBounds, fetchPages, fetchReaders, buildStats, renderStats } from "./stats.js";

export const REACTIONS = Object.freeze(["stayed", "felt", "think"]);

const SITE = "https://teddywrites.win";

const ALLOWED_ORIGINS = new Set([
  SITE,
  "https://teddythewriter.github.io",
  "https://teddywrites.pages.dev",
  "http://localhost:1313",
]);

const PAGE_RE = /^\/[A-Za-z0-9/_\-.%]*$/;

export function validPage(page) {
  return typeof page === "string" && page.length <= 200 && PAGE_RE.test(page);
}

export function validateNote({ body, contact } = {}) {
  if (typeof body !== "string") return { ok: false };
  const text = body.trim();
  if (text.length < 1 || text.length > 1000) return { ok: false };
  let who = null;
  if (contact != null) {
    if (typeof contact !== "string") return { ok: false };
    const c = contact.trim();
    if (c.length > 120) return { ok: false };
    who = c || null;
  }
  return { ok: true, body: text, contact: who };
}

export function corsHeaders(origin) {
  const headers = { Vary: "Origin" };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
  }
  return headers;
}

export async function ipDayHash(ip, salt, now) {
  const day = now.toISOString().slice(0, 10);
  const data = new TextEncoder().encode(`${salt}|${ip}|${day}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}

export function checkBasicAuth(header, password) {
  if (!password || typeof header !== "string" || !header.startsWith("Basic ")) return false;
  let decoded;
  try {
    decoded = atob(header.slice(6));
  } catch {
    return false;
  }
  const sep = decoded.indexOf(":");
  if (sep < 0) return false;
  return timingSafeEqual(decoded.slice(sep + 1), password);
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const NOTES_PER_DAY = 5;

export function noteEmail({ page, body, contact }, { from, to }) {
  const link = `${SITE}${page}`;
  const who = contact ? `From: ${contact}\n\n` : "";
  return {
    from,
    to,
    subject: `New note on ${page}`,
    text: `${who}${body}\n\n${link}\nAll notes: https://responses.teddywrites.win/inbox\n`,
    html: `<div style="font:16px/1.6 Georgia,serif;max-width:36rem">`
      + (contact ? `<p style="color:#777">From: ${escapeHtml(contact)}</p>` : "")
      + `<p style="white-space:pre-wrap">${escapeHtml(body)}</p>`
      + `<p><a href="${escapeHtml(link)}">${escapeHtml(page)}</a> · <a href="https://responses.teddywrites.win/inbox">All notes</a></p></div>`,
  };
}
const SHOW_TOTAL_FROM = 3;

function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders(origin) },
  });
}

async function readJson(request) {
  try {
    const data = await request.json();
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

async function readerHash(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") ?? "0.0.0.0";
  return ipDayHash(ip, env.SALT ?? "", new Date());
}

async function getReactions(url, env, origin) {
  const page = url.searchParams.get("page");
  if (!validPage(page)) return json({ error: "bad page" }, 400, origin);
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM reactions WHERE page = ?").bind(page).first();
  const n = Number(row?.n ?? 0);
  return json({ total: n >= SHOW_TOTAL_FROM ? n : 0 }, 200, origin);
}

async function postReaction(request, env, origin) {
  const data = await readJson(request);
  if (!data || !validPage(data.page) || !REACTIONS.includes(data.reaction)) {
    return json({ error: "bad request" }, 400, origin);
  }
  const hash = await readerHash(request, env);
  const result = await env.DB.prepare(
    "INSERT INTO reactions (page, reaction, ip_day_hash) VALUES (?, ?, ?) ON CONFLICT (page, ip_day_hash) DO NOTHING",
  ).bind(data.page, data.reaction, hash).run();
  if (result.meta.changes === 0) return json({ ok: true, duplicate: true }, 200, origin);
  return json({ ok: true }, 200, origin);
}

async function postNote(request, env, origin, ctx) {
  const data = await readJson(request);
  if (!data || !validPage(data.page)) return json({ error: "bad request" }, 400, origin);
  if (data.website) return json({ ok: true }, 200, origin);
  const note = validateNote(data);
  if (!note.ok) return json({ error: "bad request" }, 400, origin);
  const hash = await readerHash(request, env);
  const sent = await env.DB.prepare("SELECT COUNT(*) AS n FROM notes WHERE ip_day_hash = ?").bind(hash).first();
  if (Number(sent?.n ?? 0) >= NOTES_PER_DAY) return json({ error: "too many" }, 429, origin);
  await env.DB.prepare("INSERT INTO notes (page, body, contact, ip_day_hash) VALUES (?, ?, ?, ?)")
    .bind(data.page, note.body, note.contact, hash).run();
  if (env.EMAIL && env.NOTIFY_TO) {
    const message = noteEmail(
      { page: data.page, body: note.body, contact: note.contact },
      { from: env.NOTIFY_FROM || "notes@teddywrites.win", to: env.NOTIFY_TO },
    );
    // The note is already saved; a failed email must not fail the reader's request.
    const sending = env.EMAIL.send(message).catch((err) => console.error("note email failed", err?.message));
    if (ctx?.waitUntil) ctx.waitUntil(sending);
    else await sending;
  }
  return json({ ok: true }, 200, origin);
}

const INBOX_ORIGIN = "https://responses.teddywrites.win";
const INBOX_FAILURES_PER_DAY = 10;

// Inbox pages hold private notes: never let another site frame them.
const NO_FRAMING = { "X-Frame-Options": "DENY", "Content-Security-Policy": "frame-ancestors 'none'" };

function inboxResponse(body, init = {}) {
  return new Response(body, { ...init, headers: { ...NO_FRAMING, ...init.headers } });
}

async function inboxGate(request, env) {
  if (!env.INBOX_PASSWORD) return inboxResponse("Inbox password is not set.", { status: 503 });
  const hash = await readerHash(request, env);
  const row = await env.DB.prepare("SELECT failures FROM inbox_failures WHERE ip_day_hash = ?").bind(hash).first();
  if (Number(row?.failures ?? 0) >= INBOX_FAILURES_PER_DAY) {
    return inboxResponse("Too many wrong passwords today. Try again tomorrow.", { status: 429 });
  }
  const header = request.headers.get("Authorization");
  if (!checkBasicAuth(header, env.INBOX_PASSWORD)) {
    // A bare request is the browser asking for the login prompt, not a guess.
    if (header) {
      await env.DB.prepare(
        "INSERT INTO inbox_failures (ip_day_hash, failures) VALUES (?, 1) "
        + "ON CONFLICT (ip_day_hash) DO UPDATE SET failures = failures + 1, updated_at = CURRENT_TIMESTAMP",
      ).bind(hash).run();
    }
    return inboxResponse("Sign in to read notes.", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="teddywrites inbox", charset="UTF-8"' },
    });
  }
  return null;
}

// Browsers resend cached Basic credentials on cross-site form posts, so a
// state change must come from the inbox page itself.
function sameOriginPost(request) {
  const origin = request.headers.get("Origin");
  if (origin) return origin === INBOX_ORIGIN;
  return request.headers.get("Sec-Fetch-Site") === "same-origin";
}

async function inbox(env) {
  const { results } = await env.DB.prepare(
    "SELECT id, page, body, contact, created_at FROM notes ORDER BY created_at DESC, id DESC",
  ).all();
  const items = results.map((n) => `
    <article>
      <p class="meta"><a href="${SITE}${escapeHtml(n.page)}">${escapeHtml(n.page)}</a> · ${escapeHtml(n.created_at)} UTC${n.contact ? ` · ${escapeHtml(n.contact)}` : ""}</p>
      <p class="body">${escapeHtml(n.body)}</p>
      <form method="post" action="/inbox/delete"><input type="hidden" name="id" value="${Number(n.id)}"><button>Delete</button></form>
    </article>`).join("");
  const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Notes · teddywrites</title>
<style>body{font:16px/1.6 Georgia,serif;max-width:42rem;margin:2rem auto;padding:0 1rem;color:#222}
article{border-top:1px solid #ddd;padding:1rem 0}.meta{color:#777;font-size:.85rem;margin:0}.body{white-space:pre-wrap}
button{font:inherit;font-size:.8rem;background:none;border:1px solid #ccc;padding:.2rem .6rem;cursor:pointer}</style>
<h1>Notes</h1><p class="meta"><a href="/stats">Stats</a></p>${items || "<p>No notes yet.</p>"}</html>`;
  return inboxResponse(page, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

async function stats(request, env) {
  const url = new URL(request.url);
  const today = new Date().toISOString().slice(0, 10);
  const bounds = rangeBounds(url.searchParams.get("range") ?? "30", today);
  const between = "date(created_at) BETWEEN ? AND ?";
  const total = async (table, from, to) =>
    Number((await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${between}`).bind(from, to).first()).n);
  const [reactions, notes, pages, readers] = await Promise.all([
    env.DB.prepare(`SELECT page, reaction, COUNT(*) AS n FROM reactions WHERE ${between} GROUP BY page, reaction`)
      .bind(bounds.start, bounds.end).all().then((r) => r.results.map((x) => ({ ...x, n: Number(x.n) }))),
    env.DB.prepare(`SELECT page, COUNT(*) AS n FROM notes WHERE ${between} GROUP BY page`)
      .bind(bounds.start, bounds.end).all().then((r) => r.results.map((x) => ({ ...x, n: Number(x.n) }))),
    fetchPages(),
    fetchReaders(env, bounds.start, bounds.end),
  ]);
  let prevTotals = null;
  if (bounds.prevStart) {
    const prevReaders = await fetchReaders(env, bounds.prevStart, bounds.prevEnd);
    const known = new Set(pages.map((p) => p.path));
    prevTotals = {
      readers: prevReaders ? [...prevReaders].reduce((sum, [path, n]) => sum + (known.has(path) ? n : 0), 0) : null,
      reactions: await total("reactions", bounds.prevStart, bounds.prevEnd),
      notes: await total("notes", bounds.prevStart, bounds.prevEnd),
    };
  }
  const html = renderStats(buildStats({ pages, readers, reactions, notes, prevTotals }), bounds);
  return inboxResponse(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

async function deleteNote(request, env) {
  if (!sameOriginPost(request)) return inboxResponse("Forbidden", { status: 403 });
  const form = await request.formData();
  const id = Number(form.get("id"));
  if (Number.isInteger(id)) await env.DB.prepare("DELETE FROM notes WHERE id = ?").bind(id).run();
  return inboxResponse(null, { status: 303, headers: { Location: "/inbox" } });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const route = `${request.method} ${url.pathname}`;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    switch (route) {
      case "GET /reactions": return getReactions(url, env, origin);
      case "POST /reactions": return postReaction(request, env, origin);
      case "POST /notes": return postNote(request, env, origin, ctx);
      case "GET /inbox": return (await inboxGate(request, env)) ?? inbox(env);
      case "GET /stats": return (await inboxGate(request, env)) ?? stats(request, env);
      case "POST /inbox/delete": return (await inboxGate(request, env)) ?? deleteNote(request, env);
      default: return new Response("Not found", { status: 404 });
    }
  },
};
