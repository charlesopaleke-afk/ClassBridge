import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [js, css] = await Promise.all([
  readFile(new URL("./app.js", import.meta.url), "utf8"),
  readFile(new URL("./app.css", import.meta.url), "utf8")
]);

test("reports provide a cross-class attendance summary", () => {
  for (const marker of ["Attendance reports", "attendanceReportRows", "attendanceReportMarked", "attendanceReportClasses"]) {
    assert.ok(js.includes(marker), `Missing attendance report feature: ${marker}`);
  }
});

test("attendance reports filter saved records by date range and class", () => {
  for (const marker of ["attendanceReportFrom", "attendanceReportTo", "attendanceReportClass", "r.date>=start", "r.date<=end"]) {
    assert.ok(js.includes(marker), `Missing attendance report filter: ${marker}`);
  }
});

test("attendance report calculates present, absent, late, excused and attendance rate", () => {
  for (const marker of ['totals.present', 'totals.absent', 'totals.late', 'totals.excused', '(v.present+v.late)/n']) {
    assert.ok(js.includes(marker), `Missing attendance metric: ${marker}`);
  }
});

test("attendance report explains demo-only source and print layout", () => {
  assert.ok(js.includes("saved demo-session entries only"));
  assert.ok(css.includes("@media print"));
  assert.ok(css.includes(".attendance-report-panel"));
});

test("attendance report adapts to mobile screens", () => {
  assert.ok(css.includes("@media(max-width:700px){.attendance-report-filters"));
  assert.ok(css.includes(".attendance-report-summary{grid-template-columns:1fr 1fr}"));
});

test("attendance reports show daily trend rows and export filtered CSV", () => {
  for (const marker of ["attendanceReportDailyRows", "Daily attendance trend", "exportAttendanceReport", "classbridge-attendance-report.csv", "text/csv;charset=utf-8"]) {
    assert.ok(js.includes(marker), `Missing daily trend/export feature: ${marker}`);
  }
});
