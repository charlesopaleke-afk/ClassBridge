import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [js, css] = await Promise.all([
  readFile(new URL("./app.js", import.meta.url), "utf8"),
  readFile(new URL("./app.css", import.meta.url), "utf8")
]);

test("classes module models Nigerian school levels and class arms", () => {
  for (const marker of ['"Nursery"', '"Primary"', '"JSS"', '"SSS"', 'arm:"A"', "function renderClasses()"]) {
    assert.ok(js.includes(marker), `Missing academic structure: ${marker}`);
  }
});

test("subject catalogue includes codes and level applicability", () => {
  for (const marker of ["demoSubjects", "code:", "level:", "newSubjectCode", "already exists"]) {
    assert.ok(js.includes(marker), `Missing subject catalogue rule: ${marker}`);
  }
});

test("class-subject assignments are scoped to an academic session", () => {
  for (const marker of ["academicSession", "a.session === academicSession", "assignmentForm", "already assigned to this class"]) {
    assert.ok(js.includes(marker), `Missing session assignment behavior: ${marker}`);
  }
});

test("academic structure writes remain demo-only and do not call live APIs", () => {
  for (const marker of ["changes below are held in this browser session only", "Class added to this demo session only", "Subject assigned for this demo session only"]) {
    assert.ok(js.includes(marker), `Missing demo boundary: ${marker}`);
  }
  assert.ok(!js.includes("fetch("), "Preview must not make unauthenticated API writes");
});

test("classes and subjects screen has responsive academic layout", () => {
  for (const marker of [".academic-panel", ".assignment-form", "@media(max-width:700px){.academic-section-head"]) {
    assert.ok(css.includes(marker), `Missing responsive academic styling: ${marker}`);
  }
});
