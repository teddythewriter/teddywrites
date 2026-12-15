import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { pageKey, countLabel } = require("../themes/teddywrites/assets/js/responses.js");

test("pageKey strips the GitHub Pages project prefix", () => {
  assert.equal(pageKey("/teddywrites/en/sinhala/x/"), "/en/sinhala/x/");
  assert.equal(pageKey("/teddywrites"), "/");
});

test("pageKey leaves other paths alone", () => {
  assert.equal(pageKey("/en/sinhala/x/"), "/en/sinhala/x/");
  assert.equal(pageKey("/teddywritesx/a/"), "/teddywritesx/a/");
});

test("countLabel hides totals under 3", () => {
  assert.equal(countLabel(0), "");
  assert.equal(countLabel(2), "");
  assert.equal(countLabel(3), "3 readers");
});
