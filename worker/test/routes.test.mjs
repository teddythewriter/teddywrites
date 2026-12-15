import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { makeD1 } from "./d1.mjs";

const BASE = "https://responses.example";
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
    headers: { "Content-Type": "application/x-www-form-urlencoded", ...auth("pw") },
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
