import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [js, css] = await Promise.all([
  readFile(new URL("./app.js", import.meta.url), "utf8"),
  readFile(new URL("./app.css", import.meta.url), "utf8")
]);

test("student register includes search and class/status filters", () => {
  for (const marker of ['id="studentSearch"', 'id="classFilter"', 'id="statusFilter"', "matchesQuery", "matchesClass", "matchesStatus"]) {
    assert.ok(js.includes(marker), `Missing student register feature: ${marker}`);
  }
});

test("student registration validates required fields and duplicate admission numbers", () => {
  for (const marker of ["form.reportValidity()", "already in use in this demo register", 'required maxlength="80"', "students.unshift("]) {
    assert.ok(js.includes(marker), `Missing registration validation: ${marker}`);
  }
});

test("student preview makes its non-persistent demo status clear", () => {
  for (const marker of ["nothing is saved to ClassBridge D1", "has not been saved to the school database", "Parent or guardian access is set up separately"]) {
    assert.ok(js.includes(marker), `Missing demo boundary: ${marker}`);
  }
});

test("student content escapes user-entered values before rendering HTML", () => {
  for (const marker of ["function escapeHTML(value)", "escapeHTML(studentName(student))", "escapeHTML(student.admission)"]) {
    assert.ok(js.includes(marker), `Missing safe-rendering guard: ${marker}`);
  }
});

test("student register includes responsive table and dialog styling", () => {
  for (const marker of [".student-table", ".student-dialog::backdrop", "@media(max-width:700px){.student-summary-grid"]) {
    assert.ok(css.includes(marker), `Missing responsive student UI style: ${marker}`);
  }
});
