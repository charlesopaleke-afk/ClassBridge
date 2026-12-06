import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("./app.js", import.meta.url), "utf8");
const css = await readFile(new URL("./app.css", import.meta.url), "utf8");

test("class-subject assignments can optionally select an active teaching staff member", () => {
  assert.match(app, /id="assignmentTeacher"/);
  assert.match(app, /demoStaff\.filter\(person=>person\.status==="active" && person\.employment==="Teaching"\)/);
  assert.match(app, /const teacherId = document\.getElementById\("assignmentTeacher"\)\.value/);
});

test("assigned teacher is shown in class-subject assignment rows", () => {
  assert.match(app, /Subject teacher/);
  assert.match(app, /assignedTeacher\?\.name \|\| "Not assigned"/);
  assert.match(app, /teacher\?\.name \|\| "Not assigned"/);
});

test("teacher assignment controls adapt to narrow screens", () => {
  assert.match(css, /\.assignment-form\{grid-template-columns:repeat\(3,minmax\(150px,1fr\)\)/);
  assert.match(css, /@media\(max-width:760px\)\{\.assignment-form\{grid-template-columns:1fr\}/);
});
