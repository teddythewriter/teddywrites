// Reader responses for teddywrites: reactions, private notes and a password-protected inbox.

export const REACTIONS = Object.freeze(["stayed", "felt", "think"]);

const ALLOWED_ORIGINS = new Set([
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
