import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("./app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("./app.css", import.meta.url), "utf8");

test("student register supports selecting individual and all visible learners", () => {
  assert.ok(app.includes("selectedStudentIds"));
  assert.ok(app.includes("data-select-student-id"));
  assert.ok(app.includes("selectAllVisibleStudents"));
  assert.ok(app.includes("visibleSelected"));
});

test("changing filters clears selection to avoid hidden bulk actions", () => {
  assert.ok((app.match(/selectedStudentIds\.clear\(\)/g) || []).length >= 4);
  assert.ok(app.includes('studentFilter.query = event.target.value;'));
  assert.ok(app.includes('studentFilter.className = event.target.value;'));
  assert.ok(app.includes('studentFilter.status = event.target.value;'));
});

test("bulk archive requires confirmation and stays in the demo session", () => {
  assert.ok(app.includes('id="archiveSelectedStudents"'));
  assert.ok(app.includes('window.confirm(`Archive ${selected.length} selected student record(s)?'));
  assert.ok(app.includes('student.status = "archived"'));
  assert.ok(app.includes("archived in this demo session only"));
  assert.ok(app.includes("clearStudentSelection"));
});

test("bulk selection controls have responsive styling", () => {
  assert.ok(css.includes(".student-bulk-actions"));
  assert.ok(css.includes("@media(max-width:600px)"));
});
