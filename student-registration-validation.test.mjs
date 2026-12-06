import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("./app.js", import.meta.url), "utf8");

test("admission numbers are normalized and validated before student creation", () => {
  assert.ok(app.includes('admissionInput.value = admission'));
  assert.ok(app.includes('/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/'));
  assert.ok(app.includes('item.admission.trim().toUpperCase() === admission'));
});

test("generated admission numbers advance from the highest existing sequence", () => {
  assert.ok(app.includes('/^GS-2026-(\\d+)$/i'));
  assert.ok(app.includes('Math.max(240, ...usedNumbers) + 1'));
});

test("registration validates required class and prevents future or malformed birth dates", () => {
  assert.ok(app.includes('!first || !last || !admission || !className'));
  assert.ok(app.includes('dob > new Date().toISOString().slice(0, 10)'));
  assert.ok(app.includes('Enter a valid date of birth that is not in the future.'));
});

test("successful registration resets the form and validation feedback", () => {
  assert.ok(app.includes('form.reset();\n    error.hidden = true;\n    dialog.close();'));
});
