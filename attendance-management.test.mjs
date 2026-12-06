import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [js, css] = await Promise.all([
  readFile(new URL("./app.js", import.meta.url), "utf8"),
  readFile(new URL("./app.css", import.meta.url), "utf8")
]);

test("attendance workspace renders daily class register", () => {
  for (const marker of ["function renderAttendance()", "attendanceClassSelect", "attendanceDateInput", "attendanceRows"]) {
    assert.ok(js.includes(marker), `Missing attendance register feature: ${marker}`);
  }
});

test("attendance supports present, absent, late and excused states", () => {
  for (const marker of ['value="present"', 'value="absent"', 'value="late"', 'value="excused"']) {
    assert.ok(js.includes(marker), `Missing attendance status: ${marker}`);
  }
});

test("attendance records are unique by learner and date and later saves update them", () => {
  assert.ok(js.includes("r.studentId===s.id && r.date===attendanceDate"));
  assert.ok(js.includes("attendanceRecords[existing]=record"));
  assert.ok(js.includes("attendanceRecords.push(record)"));
});

test("attendance requires all active learners to be marked before saving", () => {
  assert.ok(js.includes("Mark all learners before saving."));
  assert.ok(js.includes("attendanceDraft[s.id] && !savedByStudent.has(s.id)"));
});

test("attendance summary includes presence, absence, lateness and excused/unmarked totals", () => {
  for (const marker of ["attendancePresent", "attendanceAbsentLate", "attendanceExcused", "attendanceRegisterCount", "counts.unmarked"]) {
    assert.ok(js.includes(marker), `Missing attendance summary: ${marker}`);
  }
});

test("attendance preview is session-only and makes no unauthenticated API writes", () => {
  assert.ok(js.includes("saved in memory for this browser session only"));
  assert.ok(js.includes("Attendance register saved in this demo session only."));
  assert.ok(!js.includes("fetch("), "Preview must not make unauthenticated API writes");
});

test("attendance layout adapts to narrow screens", () => {
  for (const marker of [".attendance-controls", ".attendance-summary", ".attendance-table", "@media(max-width:700px){.attendance-controls"]) {
    assert.ok(css.includes(marker), `Missing responsive attendance style: ${marker}`);
  }
});


test("attendance identifies the assigned class teacher", () => {
  assert.ok(js.includes("responsibleClass?.teacher"));
  assert.ok(js.includes("Class attendance responsibility"));
});

test("attendance history groups saved records by class and date with daily totals", () => {
  for (const marker of ["historyByDate", "Attendance history", "attendance-history-table", 'count("present")', 'count("absent")', 'count("late")', 'count("excused")']) {
    assert.ok(js.includes(marker), `Missing attendance history feature: ${marker}`);
  }
});

test("attendance history and responsibility are responsive", () => {
  for (const marker of [".attendance-responsibility", ".attendance-history-panel", "@media(max-width:700px){.attendance-responsibility"]) {
    assert.ok(css.includes(marker), `Missing responsive attendance style: ${marker}`);
  }
});
