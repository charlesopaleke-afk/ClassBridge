import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [js, css] = await Promise.all([
  readFile(new URL("./app.js", import.meta.url), "utf8"),
  readFile(new URL("./app.css", import.meta.url), "utf8")
]);

test("student register includes search, class and status filters", () => {
  assert.match(js, /id="studentSearch"/);
  assert.match(js, /id="classFilter"/);
  assert.match(js, /id="statusFilter"/);
  assert.match(js, /matchesQuery/);
  assert.match(js, /matchesClass/);
  assert.match(js, /matchesStatus/);
});

test("student registration validates required fields and duplicate admission numbers", () => {
  assert.match(js, /form\.reportValidity\(\)/);
  assert.match(js, /already in use in this demo register/);
  assert.match(js, /required maxlength="80"/);
  assert.match(js, /students\.unshift\(/);
});

test("student preview is explicit that records are not persisted to D1", () => {
  assert.match(js, /nothing is saved to ClassBridge D1/);
  assert.match(js, /has not been saved to the school database/);
  assert.match(js, /Parent or guardian access is set up separately/);
});

test("student content escapes user-entered values before rendering HTML", () => {
  assert.match(js, /function escapeHTML\(value\)/);
  assert.match(js, /escapeHTML\(studentName\(student\)\)/);
  assert.match(js, /escapeHTML\(student\.admission\)/);
});

test("student register has responsive table, filters and accessible dialog styles", () => {
  assert.match(css, /\.student-table/);
  assert.match(css, /\.student-dialog::backdrop/);
  assert.match(css, /@media\(max-width:700px\)\{\.student-summary-grid/);
});
