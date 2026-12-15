import { test } from "node:test";
import assert from "node:assert/strict";
import {
  REACTIONS, validPage, validateNote, corsHeaders, ipDayHash, escapeHtml, checkBasicAuth,
} from "../src/index.js";
import { makeD1 } from "./d1.mjs";

test("REACTIONS are exactly stayed, felt, think", () => {
  assert.deepEqual([...REACTIONS], ["stayed", "felt", "think"]);
});

test("validPage accepts site paths", () => {
  assert.ok(validPage("/sinhala/patient-zero/"));
  assert.ok(validPage("/en/posts/death/"));
});

test("validPage rejects bad input", () => {
  for (const bad of ["", "sinhala/x", "/a b", "/<x>", "/" + "a".repeat(200), 42]) {
    assert.equal(validPage(bad), false, String(bad).slice(0, 20));
  }
});

test("validateNote rejects blank and over-long bodies", () => {
  assert.equal(validateNote({ body: "   " }).ok, false);
  assert.equal(validateNote({ body: "a".repeat(1001) }).ok, false);
});

test("validateNote accepts exactly 1000 chars and trims", () => {
  assert.equal(validateNote({ body: "a".repeat(1000) }).ok, true);
  assert.deepEqual(validateNote({ body: "  hi  ", contact: "" }), { ok: true, body: "hi", contact: null });
});

test("validateNote rejects a 121-char contact", () => {
  assert.equal(validateNote({ body: "hi", contact: "c".repeat(121) }).ok, false);
});

test("corsHeaders echoes allowed origins only", () => {
  assert.equal(corsHeaders("https://teddythewriter.github.io")["Access-Control-Allow-Origin"], "https://teddythewriter.github.io");
  assert.equal("Access-Control-Allow-Origin" in corsHeaders("https://evil.example"), false);
  assert.equal(corsHeaders(null).Vary, "Origin");
});

test("ipDayHash is hex and rotates daily (UTC)", async () => {
  const a = await ipDayHash("1.2.3.4", "s", new Date("2026-12-15T10:00Z"));
  const b = await ipDayHash("1.2.3.4", "s", new Date("2026-12-15T23:59Z"));
  const c = await ipDayHash("1.2.3.4", "s", new Date("2026-12-16T00:00Z"));
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test("escapeHtml escapes markup and quotes", () => {
  assert.equal(escapeHtml(`<script>&"'`), "&lt;script&gt;&amp;&quot;&#39;");
});

test("checkBasicAuth", () => {
  assert.equal(checkBasicAuth("Basic " + btoa("any:pw"), "pw"), true);
  assert.equal(checkBasicAuth("Basic " + btoa("any:no"), "pw"), false);
  assert.equal(checkBasicAuth(null, "pw"), false);
  assert.equal(checkBasicAuth("Bearer x", "pw"), false);
  assert.equal(checkBasicAuth("Basic " + btoa("any:"), ""), false);
});

test("makeD1 round-trips a reaction", async () => {
  const db = makeD1();
  await db.prepare("INSERT INTO reactions (page, reaction, ip_day_hash) VALUES (?, ?, ?)").bind("/x/", "felt", "h").run();
  const row = await db.prepare("SELECT reaction FROM reactions WHERE page = ?").bind("/x/").first();
  assert.equal(row.reaction, "felt");
});
