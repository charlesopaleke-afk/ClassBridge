import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("./app.js", import.meta.url), "utf8");

test("student register exposes a CSV export action", () => {
  assert.match(app, /id="exportStudentsButton"/);
  assert.match(app, /addEventListener\("click", exportVisibleStudents\)/);
});

test("student CSV export respects active search, class and status filters", () => {
  assert.match(app, /function exportVisibleStudents\(\)/);
  assert.match(app, /studentFilter\.query/);
  assert.match(app, /studentFilter\.className/);
  assert.match(app, /studentFilter\.status/);
  assert.match(app, /classbridge-students\.csv/);
});

test("student CSV export escapes quotes and includes a UTF-8 BOM", () => {
  assert.ok(app.includes("replace(/\"/g, '\"\"')"));
  assert.ok(app.includes('join("\\r\\n")'));
  assert.ok(app.includes('new Blob(["\\uFEFF", csv]'));
  assert.match(app, /notify\(\`Exported/);
  assert.match(app, /URL\.revokeObjectURL\(url\)/);
});
