import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { makeD1 } from "./d1.mjs";

const BASE = "https://responses.example";
const INBOX_ORIGIN = "https://responses.teddywrites.win";
const PAGE = "/en/sinhala/patient-zero/";
const auth = (pw) => ({ Authorization: "Basic " + btoa("teddy:" + pw) });

function env(overrides = {}) {
  return { DB: makeD1(), SALT: "t", INBOX_PASSWORD: "pw", ...overrides };
}

function post(path, body, { ip = "1.1.1.1", headers = {} } = {}) {
  return new Request(BASE + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": ip, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const get = (path, headers = {}) => new Request(BASE + path, { headers });

async function count(e, table) {
  return (await e.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first()).n;
}

test("total stays hidden below 3 and shows at 3", async () => {
  const e = env();
  for (const ip of ["1.0.0.1", "1.0.0.2"]) await worker.fetch(post("/reactions", { page: PAGE, reaction: "felt" }, { ip }), e);
  let res = await worker.fetch(get(`/reactions?page=${encodeURIComponent(PAGE)}`), e);
  assert.deepEqual(await res.json(), { total: 0 });
  await worker.fetch(post("/reactions", { page: PAGE, reaction: "think" }, { ip: "1.0.0.3" }), e);
  res = await worker.fetch(get(`/reactions?page=${encodeURIComponent(PAGE)}`), e);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { total: 3 });
});

test("same reader reacting twice is a duplicate, stored once", async () => {
  const e = env();
  const first = await worker.fetch(post("/reactions", { page: PAGE, reaction: "felt" }), e);
  assert.deepEqual(await first.json(), { ok: true });
  const second = await worker.fetch(post("/reactions", { page: PAGE, reaction: "stayed" }), e);
  assert.equal(second.status, 200);
  assert.deepEqual(await second.json(), { ok: true, duplicate: true });
  assert.equal(await count(e, "reactions"), 1);
});

test("bad reaction, bad page and malformed JSON are 400", async () => {
  const e = env();
  assert.equal((await worker.fetch(post("/reactions", { page: PAGE, reaction: "love" }), e)).status, 400);
  assert.equal((await worker.fetch(post("/reactions", { page: "x", reaction: "felt" }), e)).status, 400);
  assert.equal((await worker.fetch(post("/reactions", "{nope"), e)).status, 400);
  assert.equal((await worker.fetch(get("/reactions?page=x"), e)).status, 400);
});

test("a valid note is stored", async () => {
  const e = env();
  const res = await worker.fetch(post("/notes", { page: PAGE, body: "This one stayed.", contact: "fb: someone" }), e);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  const row = await e.DB.prepare("SELECT body, contact FROM notes").first();
  assert.deepEqual({ ...row }, { body: "This one stayed.", contact: "fb: someone" });
});

test("honeypot note is accepted but not stored", async () => {
  const e = env();
  const res = await worker.fetch(post("/notes", { page: PAGE, body: "buy now", website: "http://spam" }), e);
  assert.equal(res.status, 200);
  assert.equal(await count(e, "notes"), 0);
});

test("note body limits: blank 400, 1000 ok, 1001 400", async () => {
  const e = env();
  assert.equal((await worker.fetch(post("/notes", { page: PAGE, body: "   " }), e)).status, 400);
  assert.equal((await worker.fetch(post("/notes", { page: PAGE, body: "a".repeat(1000) }), e)).status, 200);
  assert.equal((await worker.fetch(post("/notes", { page: PAGE, body: "a".repeat(1001) }), e)).status, 400);
});

test("sixth note in a day from the same reader is 429", async () => {
  const e = env();
  for (let i = 0; i < 5; i++) {
    assert.equal((await worker.fetch(post("/notes", { page: PAGE, body: `note ${i}` }), e)).status, 200);
  }
  assert.equal((await worker.fetch(post("/notes", { page: PAGE, body: "one more" }), e)).status, 429);
  assert.equal(await count(e, "notes"), 5);
});

test("inbox refuses missing or wrong credentials", async () => {
  const e = env();
  const none = await worker.fetch(get("/inbox"), e);
  assert.equal(none.status, 401);
  assert.match(none.headers.get("WWW-Authenticate"), /^Basic /);
  assert.equal((await worker.fetch(get("/inbox", auth("wrong")), e)).status, 401);
});

test("inbox is 503 when no password is configured", async () => {
  const e = env({ INBOX_PASSWORD: undefined });
  assert.equal((await worker.fetch(get("/inbox", auth("")), e)).status, 503);
});

test("inbox lists notes with HTML escaped", async () => {
  const e = env();
  await worker.fetch(post("/notes", { page: PAGE, body: "<b>hi</b>" }), e);
  const res = await worker.fetch(get("/inbox", auth("pw")), e);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes("&lt;b&gt;hi&lt;/b&gt;"));
  assert.ok(!html.includes("<b>hi</b>"));
  assert.ok(html.includes(PAGE));
});

test("inbox delete removes the note and redirects", async () => {
  const e = env();
  await worker.fetch(post("/notes", { page: PAGE, body: "bye" }), e);
  const { id } = await e.DB.prepare("SELECT id FROM notes").first();
  const req = new Request(BASE + "/inbox/delete", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: INBOX_ORIGIN, ...auth("pw") },
    body: `id=${id}`,
  });
  const res = await worker.fetch(req, e);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("Location"), "/inbox");
  assert.equal(await count(e, "notes"), 0);
});

test("inbox delete requires auth", async () => {
  const e = env();
  const req = new Request(BASE + "/inbox/delete", { method: "POST", body: "id=1" });
  assert.equal((await worker.fetch(req, e)).status, 401);
});

test("CORS echoes an allowed origin and answers preflight", async () => {
  const e = env();
  const origin = "https://teddywrites.pages.dev";
  const res = await worker.fetch(get(`/reactions?page=${PAGE}`, { Origin: origin }), e);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), origin);
  const pre = await worker.fetch(new Request(BASE + "/notes", { method: "OPTIONS", headers: { Origin: origin } }), e);
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("Access-Control-Allow-Origin"), origin);
});

test("unknown route is 404", async () => {
  assert.equal((await worker.fetch(get("/nope"), env())).status, 404);
});

function fakeEmail({ fail = false } = {}) {
  const sent = [];
  return { sent, async send(msg) { sent.push(msg); if (fail) throw new Error("send failed"); return { messageId: "m1" }; } };
}

function fakeCtx() {
  const pending = [];
  return { pending, waitUntil(p) { pending.push(p); }, settle: () => Promise.allSettled(pending) };
}

test("a stored note emails Teddy once, escaped", async () => {
  const EMAIL = fakeEmail();
  const e = env({ EMAIL, NOTIFY_TO: "teddy@example.com" });
  const ctx = fakeCtx();
  const res = await worker.fetch(post("/notes", { page: PAGE, body: "<i>stayed</i>", contact: "R" }), e, ctx);
  await ctx.settle();
  assert.equal(res.status, 200);
  assert.equal(EMAIL.sent.length, 1);
  const msg = EMAIL.sent[0];
  assert.equal(msg.to, "teddy@example.com");
  assert.equal(msg.from, "notes@teddywrites.win");
  assert.equal(msg.subject, `New note on ${PAGE}`);
  assert.ok(msg.text.includes("<i>stayed</i>") && msg.text.includes("R"));
  assert.ok(msg.html.includes("&lt;i&gt;stayed&lt;/i&gt;") && !msg.html.includes("<i>stayed"));
  assert.ok(msg.html.includes(`https://teddywrites.win${PAGE}`));
});

test("a failed email still keeps the note and answers 200", async () => {
  const e = env({ EMAIL: fakeEmail({ fail: true }), NOTIFY_TO: "teddy@example.com" });
  const ctx = fakeCtx();
  const res = await worker.fetch(post("/notes", { page: PAGE, body: "hello" }), e, ctx);
  await ctx.settle();
  assert.equal(res.status, 200);
  assert.equal(await count(e, "notes"), 1);
});

test("no NOTIFY_TO means no email", async () => {
  const EMAIL = fakeEmail();
  const ctx = fakeCtx();
  await worker.fetch(post("/notes", { page: PAGE, body: "hello" }), env({ EMAIL }), ctx);
  await ctx.settle();
  assert.equal(EMAIL.sent.length, 0);
});

test("honeypot never emails", async () => {
  const EMAIL = fakeEmail();
  const ctx = fakeCtx();
  await worker.fetch(post("/notes", { page: PAGE, body: "x", website: "y" }), env({ EMAIL, NOTIFY_TO: "t@example.com" }), ctx);
  await ctx.settle();
  assert.equal(EMAIL.sent.length, 0);
});

test("teddywrites.win is an allowed origin", async () => {
  const res = await worker.fetch(get(`/reactions?page=${PAGE}`, { Origin: "https://teddywrites.win" }), env());
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "https://teddywrites.win");
});

// --- /inbox hardening (security review 2026-12-15) ---

const inboxGet = (pw, ip = "9.9.9.9") =>
  new Request(BASE + "/inbox", { headers: { "CF-Connecting-IP": ip, ...(pw == null ? {} : auth(pw)) } });

test("inbox locks an address out with 429 after 10 wrong passwords in a day", async () => {
  const e = env();
  for (let i = 0; i < 10; i++) assert.equal((await worker.fetch(inboxGet("wrong"), e)).status, 401);
  assert.equal((await worker.fetch(inboxGet("wrong"), e)).status, 429);
  // Locked out even with the right password, so guessing gains nothing.
  assert.equal((await worker.fetch(inboxGet("pw"), e)).status, 429);
  // Another address is unaffected.
  assert.equal((await worker.fetch(inboxGet("pw", "8.8.8.8"), e)).status, 200);
});

test("inbox requests with no credentials do not count as failures", async () => {
  const e = env();
  for (let i = 0; i < 12; i++) assert.equal((await worker.fetch(inboxGet(null), e)).status, 401);
  assert.equal((await worker.fetch(inboxGet("pw"), e)).status, 200);
});

test("wrong passwords on /inbox/delete count toward the lockout", async () => {
  const e = env();
  const del = () => new Request(BASE + "/inbox/delete", {
    method: "POST",
    headers: { "CF-Connecting-IP": "9.9.9.9", Origin: INBOX_ORIGIN, ...auth("wrong") },
    body: "id=1",
  });
  for (let i = 0; i < 10; i++) assert.equal((await worker.fetch(del(), e)).status, 401);
  assert.equal((await worker.fetch(inboxGet("pw"), e)).status, 429);
});

async function deleteWith(headers) {
  const e = env();
  await worker.fetch(post("/notes", { page: PAGE, body: "keep me" }), e);
  const { id } = await e.DB.prepare("SELECT id FROM notes").first();
  const res = await worker.fetch(new Request(BASE + "/inbox/delete", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", ...auth("pw"), ...headers },
    body: `id=${id}`,
  }), e);
  return { res, left: await count(e, "notes") };
}

test("inbox delete refuses a foreign Origin", async () => {
  const { res, left } = await deleteWith({ Origin: "https://evil.example" });
  assert.equal(res.status, 403);
  assert.equal(left, 1);
});

test("inbox delete refuses a missing Origin", async () => {
  const { res, left } = await deleteWith({});
  assert.equal(res.status, 403);
  assert.equal(left, 1);
});

test("inbox delete refuses a cross-site Sec-Fetch-Site even without Origin", async () => {
  const { res, left } = await deleteWith({ "Sec-Fetch-Site": "cross-site" });
  assert.equal(res.status, 403);
  assert.equal(left, 1);
});

test("inbox delete accepts the inbox's own Origin", async () => {
  const { res, left } = await deleteWith({ Origin: INBOX_ORIGIN });
  assert.equal(res.status, 303);
  assert.equal(left, 0);
});

test("inbox delete accepts Sec-Fetch-Site: same-origin", async () => {
  const { res, left } = await deleteWith({ "Sec-Fetch-Site": "same-origin" });
  assert.equal(res.status, 303);
  assert.equal(left, 0);
});

function assertNoFraming(res) {
  assert.equal(res.headers.get("X-Frame-Options"), "DENY");
  assert.equal(res.headers.get("Content-Security-Policy"), "frame-ancestors 'none'");
}

test("inbox responses forbid framing", async () => {
  const e = env();
  assertNoFraming(await worker.fetch(inboxGet("pw"), e));
  assertNoFraming(await worker.fetch(inboxGet(null), e));
  assertNoFraming(await worker.fetch(inboxGet("wrong"), e));
  assertNoFraming(await worker.fetch(inboxGet("pw"), env({ INBOX_PASSWORD: undefined })));
  assertNoFraming((await deleteWith({ Origin: INBOX_ORIGIN })).res);
  assertNoFraming((await deleteWith({ Origin: "https://evil.example" })).res);
});

test("a locked-out inbox response also forbids framing", async () => {
  const e = env();
  for (let i = 0; i < 10; i++) await worker.fetch(inboxGet("wrong"), e);
  const res = await worker.fetch(inboxGet("wrong"), e);
  assert.equal(res.status, 429);
  assertNoFraming(res);
});

// ---- /stats ----

const STATS_PAGES = [{ path: PAGE, title: "Patient Zero", lang: "si", form: "story" }];

function withFetch(handler, fn) {
  return async (t) => {
    const original = globalThis.fetch;
    globalThis.fetch = async (url, init) => handler(String(url), init);
    try { await fn(t); } finally { globalThis.fetch = original; }
  };
}

function statsFetch({ readers = null } = {}) {
  return (url) => {
    if (url.endsWith("/stats-pages.json")) return new Response(JSON.stringify(STATS_PAGES));
    if (url.includes("/graphql")) {
      const rows = readers === null ? [] : [{ count: readers, dimensions: { requestHost: "teddywrites.win", requestPath: PAGE } }];
      return new Response(JSON.stringify({ data: { viewer: { accounts: [{ rumPageloadEventsAdaptiveGroups: rows }] } }, errors: null }));
    }
    return new Response("unexpected", { status: 500 });
  };
}

async function seed(e, table, created, extra = {}) {
  if (table === "reactions") {
    await e.DB.prepare("INSERT INTO reactions (page, reaction, ip_day_hash, created_at) VALUES (?, ?, ?, ?)")
      .bind(extra.page ?? PAGE, extra.reaction ?? "felt", extra.hash ?? crypto.randomUUID(), created).run();
  } else {
    await e.DB.prepare("INSERT INTO notes (page, body, contact, ip_day_hash, created_at) VALUES (?, ?, NULL, ?, ?)")
      .bind(PAGE, "hi", crypto.randomUUID(), created).run();
  }
}

test("stats needs the inbox password and counts wrong guesses", withFetch(statsFetch(), async () => {
  const e = env();
  let res = await worker.fetch(get("/stats"), e);
  assert.equal(res.status, 401);
  assert.ok(res.headers.get("WWW-Authenticate"));
  for (let i = 0; i < 10; i++) await worker.fetch(get("/stats", { ...auth("wrong"), "CF-Connecting-IP": "9.9.9.9" }), e);
  res = await worker.fetch(get("/stats", { ...auth("pw"), "CF-Connecting-IP": "9.9.9.9" }), e);
  assert.equal(res.status, 429);
}));

test("stats without an analytics token still shows reactions and notes", withFetch(statsFetch(), async () => {
  const e = env();
  const today = new Date().toISOString().slice(0, 10);
  await seed(e, "reactions", `${today} 10:00:00`);
  await seed(e, "notes", `${today} 10:00:00`);
  const res = await worker.fetch(get("/stats", auth("pw")), e);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Content-Type"), /text\/html/);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(res.headers.get("X-Frame-Options"), "DENY");
  const html = await res.text();
  assert.ok(html.includes("Readers unavailable"));
  assert.ok(html.includes("Patient Zero"));
}));

test("stats with analytics shows the share of readers who reacted", withFetch(statsFetch({ readers: 25 }), async () => {
  const e = env({ CF_ANALYTICS_TOKEN: "tok", CF_ACCOUNT_ID: "acct" });
  const today = new Date().toISOString().slice(0, 10);
  for (let i = 0; i < 5; i++) await seed(e, "reactions", `${today} 10:00:00`);
  const html = await (await worker.fetch(get("/stats", auth("pw")), e)).text();
  assert.ok(html.includes("20%"), html);
}));

test("stats ranges filter reactions by date", withFetch(statsFetch(), async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-03-01T12:00:00Z") });
  const e = env();
  await seed(e, "reactions", "2027-01-01 10:00:00", { reaction: "think" });
  await seed(e, "reactions", "2027-02-25 10:00:00", { reaction: "felt" });
  const cells = async (q) => {
    const html = await (await worker.fetch(get(`/stats${q}`, auth("pw")), e)).text();
    return html.match(/<tbody>[\s\S]*<\/tbody>/)[0].match(/<td>(\d+|—)<\/td>/g).slice(2, 6);
  };
  assert.deepEqual(await cells(""), ["<td>0</td>", "<td>1</td>", "<td>0</td>", "<td>0</td>"]);
  assert.deepEqual(await cells("?range=all"), ["<td>0</td>", "<td>1</td>", "<td>1</td>", "<td>0</td>"]);
}));
