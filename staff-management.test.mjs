import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [js, css] = await Promise.all([
  readFile(new URL("./app.js", import.meta.url), "utf8"),
  readFile(new URL("./app.css", import.meta.url), "utf8")
]);

test("staff module supports teaching and non-teaching staff", () => {
  for (const marker of ["function renderStaffModule()", '"Teaching"', '"Non-teaching"', "demoStaff"]) {
    assert.ok(js.includes(marker), `Missing staff feature: ${marker}`);
  }
});

test("staff profiles include identity, role, employee number and status", () => {
  for (const marker of ["employeeNo", "staffName", "staffNumber", "staffRole", "staffStatus", "staffEmail"]) {
    assert.ok(js.includes(marker), `Missing staff profile field: ${marker}`);
  }
});

test("teaching staff can be assigned a class and subject", () => {
  for (const marker of ["staffClass", "staffSubject", "classId", "subjectIds", "toggleTeaching"]) {
    assert.ok(js.includes(marker), `Missing teacher assignment field: ${marker}`);
  }
});

test("staff directory supports search and category/status filters", () => {
  for (const marker of ["staffSearch", "staffEmployment", "staffStatus", "staffFilter.query", "staffEmpty"]) {
    assert.ok(js.includes(marker), `Missing staff directory interaction: ${marker}`);
  }
});

test("staff registration validates duplicate employee numbers and emails", () => {
  assert.ok(js.includes("That employee number already exists."));
  assert.ok(js.includes("That email is already in use in this preview."));
});

test("staff preview discloses in-memory-only storage and makes no API writes", () => {
  assert.ok(js.includes("New entries and assignments stay in this browser session"));
  assert.ok(js.includes("Staff member added to this demo session only."));
  assert.ok(!js.includes("fetch("), "Preview must not make unauthenticated API writes");
});

test("staff directory table remains horizontally usable on mobile", () => {
  assert.ok(css.includes(".staff-table{min-width:850px}"));
  assert.ok(css.includes("@media(max-width:700px){.staff-table"));
});

test("teaching staff can only be assigned to a class-subject pair configured for the active session", () => {
  assert.ok(js.includes("demoAssignments.some(a=>a.session===academicSession && a.classId===classId && a.subjectId===subjectId)"));
  assert.ok(js.includes("Choose a class and subject already assigned for the current academic session."));
});

test("staff directory exposes activate and deactivate actions", () => {
  assert.ok(js.includes('data-staff-status="${escapeHTML(person.id)}"'));
  assert.ok(js.includes('person.status=person.status==="active"?"inactive":"active"'));
  assert.ok(js.includes("Staff member activated in this demo session."));
  assert.ok(js.includes("Staff member deactivated in this demo session."));
  assert.ok(js.includes("<th>Action</th>"));
});

test("staff status actions have visible responsive-friendly styling", () => {
  assert.ok(css.includes(".staff-table .row-action"));
});

test("staff profiles can be edited with phone and email details", () => {
  for (const marker of ["data-staff-edit", "function openStaffEditor(id)", "staffPhone", "Object.assign(person,{name,email,phone", "Staff profile updated in this demo session only."]) {
    assert.ok(js.includes(marker), `Missing staff editing feature: ${marker}`);
  }
});

test("editing a staff member does not falsely trigger duplicate employee number validation", () => {
  assert.ok(js.includes("s.id!==editingId && s.employeeNo.toLowerCase()===employeeNo.toLowerCase()"));
  assert.ok(js.includes("s.id!==editingId && s.email.toLowerCase()===email.toLowerCase()"));
});

test("staff directory displays teaching workload for the active academic session", () => {
  assert.ok(js.includes("demoAssignments.filter(a=>a.session===academicSession"));
  assert.ok(js.includes("<th>Workload</th>"));
});
