import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [js, css] = await Promise.all([
  readFile(new URL("./app.js", import.meta.url), "utf8"),
  readFile(new URL("./app.css", import.meta.url), "utf8")
]);

test("school settings exposes school profile and academic calendar fields", () => {
  for (const marker of ["function renderSchoolSettings()", 'name="name"', 'name="email"', 'name="phone"', 'name="address"', 'name="levels"', 'name="session"', 'name="terms"']) {
    assert.ok(js.includes(marker), `Missing school settings feature: ${marker}`);
  }
});

test("school settings validates selections and clearly remains demo-only", () => {
  for (const marker of ["form.reportValidity()", "if (!levels.length || !terms.length)", "not saved to D1 or a live school account", "updated in this demo session only"]) {
    assert.ok(js.includes(marker), `Missing school settings safety boundary: ${marker}`);
  }
});

test("school settings has responsive layout styling", () => {
  for (const marker of [".settings-layout", ".settings-form-grid", ".settings-check", "@media(max-width:700px){.settings-form-grid"]) {
    assert.ok(css.includes(marker), `Missing settings style: ${marker}`);
  }
});
