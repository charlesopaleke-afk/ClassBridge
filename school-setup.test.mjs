import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [js, html, css] = await Promise.all([
  readFile(new URL("./app.js", import.meta.url), "utf8"),
  readFile(new URL("./index.html", import.meta.url), "utf8"),
  readFile(new URL("./app.css", import.meta.url), "utf8")
]);

test("school setup is reachable from workspace navigation", () => {
  assert.match(html, /data-page="setup"/);
  assert.match(js, /if \(page === "setup"\)/);
  assert.match(js, /function renderSchoolSetupWizard\(\)/);
});

test("school onboarding includes profile, academic structure, classes and review", () => {
  for (const marker of ["School profile", "Academic structure", "Classes", "Review", "setupName", "setupSession", "setupLevel", "setupTerms", "setupClasses"]) {
    assert.ok(js.includes(marker), `Missing onboarding element: ${marker}`);
  }
});

test("school setup validates required fields and remains demo-only", () => {
  for (const marker of ["reportValidity()", "Enter at least one class.", "School setup completed in this demo session only.", "does not create live school records or write to D1"]) {
    assert.ok(js.includes(marker), `Missing onboarding guard: ${marker}`);
  }
});

test("school setup has responsive progress and review styling", () => {
  for (const marker of [".setup-stepper", ".setup-panel", ".setup-review-grid", "@media(max-width:600px)"]) {
    assert.ok(css.includes(marker), `Missing onboarding style: ${marker}`);
  }
});
