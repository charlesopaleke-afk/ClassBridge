import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("./app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("./app.css", import.meta.url), "utf8");

test("student register supports selecting individual and all visible learners", () => {
  assert.match(app, /selectedStudentIds/);
  assert.match(app, /data-select-student-id/);
  assert.match(app, /selectAllVisibleStudents/);
  assert.match(app, /visibleSelected/);
});

test("changing filters clears selection to avoid hidden bulk actions", () => {
  assert.match(app, /studentSearch[\\s\\S]*?selectedStudentIds\\.clear\\(\\)/);
  assert.match(app, /classFilter[\\s\\S]*?selectedStudentIds\\.clear\\(\\)/);
  assert.match(app, /statusFilter[\\s\\S]*?selectedStudentIds\\.clear\\(\\)/);
});

test("bulk archive requires confirmation and stays in the demo session", () => {
  assert.match(app, /archiveSelectedStudents/);
  assert.match(app, /Archive \\$\\{selected\\.length\\} selected student record/);
  assert.match(app, /student\\.status = "archived"/);
  assert.match(app, /archived in this demo session only/);
  assert.match(app, /clearStudentSelection/);
});

test("bulk selection controls have responsive styling", () => {
  assert.match(css, /student-bulk-actions/);
  assert.match(css, /@media\\(max-width:600px\\)/);
});
