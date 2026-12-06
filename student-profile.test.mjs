import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("./app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("./app.css", import.meta.url), "utf8");

test("student register opens a learner profile instead of a toast-only action", () => {
  assert.match(app, /studentProfileDialog/);
  assert.match(app, /profileName/);
  assert.match(app, /profileAdmission/);
  assert.match(app, /profileDob/);
});

test("student profile can update class and enrolment status in the demo session", () => {
  assert.match(app, /profileClassEdit/);
  assert.match(app, /profileStatusEdit/);
  assert.match(app, /student\.className = document\.getElementById\("profileClassEdit"\)\.value/);
  assert.match(app, /student\.status = document\.getElementById\("profileStatusEdit"\)\.value/);
  assert.match(app, /updated in this demo session only/);
});

test("student profile remains responsive on narrow screens", () => {
  assert.match(css, /student-profile-grid/);
  assert.match(css, /@media\(max-width:520px\)/);
});

test("student profile displays attendance totals, rate and exact-student history", () => {
  for (const marker of ["studentAttendanceSummary(studentId)", "record.studentId === studentId", "profileAttendanceMarked", "profileAttendanceRate", "profileAttendanceRows", "counts.present + counts.late"]) {
    assert.ok(app.includes(marker), `Missing learner attendance feature: ${marker}`);
  }
  assert.ok(app.includes("renderStudentAttendanceProfile(student.id)"));
});

test("student attendance profile clearly identifies demo-only records", () => {
  assert.match(app, /Attendance rate counts Present and Late as attended/);
  assert.match(app, /not saved to ClassBridge D1/);
  assert.match(css, /\.profile-attendance-summary/);
  assert.match(css, /\.attendance-profile-table/);
});

test("student register includes attendance rate and low-attendance drill-down filters", () => {
  for (const marker of ["studentAttendanceFilter", "below-75", "below-90", "no-records", "studentAttendanceSummary(student.id)", "attendance.rate < 75"]) {
    assert.ok(app.includes(marker), `Missing register attendance drill-down: ${marker}`);
  }
  assert.match(app, /<th>Attendance<\/th>/);
  assert.match(app, /studentAttendanceFilter = event\.target\.value/);
});

test("attendance filter resets with the other student register filters", () => {
  assert.match(app, /studentAttendanceFilter = "all"/);
  assert.match(css, /student-attendance-indicator/);
});
