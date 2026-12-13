import test from "node:test";
import assert from "node:assert/strict";
import {
  CLASS_NAMES, STANDARD_GRADE_BANDS, WAEC_GRADE_BANDS, DEFAULT_ASSESSMENT_COMPONENTS,
  isValidAcademicSession, academicSessionFor, recentAcademicSessions, ordinal
} from "./nigeria-defaults.mjs";
import { validateGradeBands } from "./report-card-engine.mjs";

test("class list covers Nursery 1-3, Primary 1-6, JSS 1-3 and SSS 1-3", () => {
  assert.equal(CLASS_NAMES.length, 15);
  assert.ok(CLASS_NAMES.includes("Primary 6") && CLASS_NAMES.includes("JSS 3") && CLASS_NAMES.includes("SSS 3"));
});

test("both built-in grading presets pass the grade-band validator", () => {
  assert.equal(validateGradeBands(STANDARD_GRADE_BANDS).valid, true);
  assert.equal(validateGradeBands(WAEC_GRADE_BANDS).valid, true);
});

test("default assessment split totals 100 marks", () => {
  assert.equal(DEFAULT_ASSESSMENT_COMPONENTS.reduce((n, c) => n + c.maxScore, 0), 100);
});

test("academic sessions must be consecutive years", () => {
  assert.equal(isValidAcademicSession("2026/2027"), true);
  for (const bad of ["2026/2028", "2026-2027", "26/27", "2027/2026", "", null, undefined]) {
    assert.equal(isValidAcademicSession(bad), false, String(bad));
  }
});

test("the session rolls over in September", () => {
  assert.equal(academicSessionFor(new Date(2026, 7, 31)), "2025/2026");
  assert.equal(academicSessionFor(new Date(2026, 8, 1)), "2026/2027");
  assert.equal(academicSessionFor(new Date(2026, 11, 13)), "2026/2027");
  assert.equal(academicSessionFor(new Date(2027, 0, 5)), "2026/2027");
  assert.deepEqual(recentAcademicSessions(new Date(2026, 11, 13)), ["2026/2027", "2025/2026", "2024/2025"]);
});

test("ordinals handle teens and tens correctly", () => {
  const expected = { 1: "1st", 2: "2nd", 3: "3rd", 4: "4th", 11: "11th", 12: "12th", 13: "13th", 21: "21st", 22: "22nd", 101: "101st", 111: "111th" };
  for (const [n, text] of Object.entries(expected)) assert.equal(ordinal(Number(n)), text);
  assert.equal(ordinal(0), "");
});
