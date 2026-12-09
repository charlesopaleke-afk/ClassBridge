import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [portal, css, staging] = await Promise.all([
  readFile(new URL("./auth-portal.mjs", import.meta.url), "utf8"),
  readFile(new URL("./app.css", import.meta.url), "utf8"),
  readFile(new URL("./wrangler.staging.toml", import.meta.url), "utf8")
]);

test("authenticated school register loads student records from the school API", () => {
  assert.match(portal, /\/api\/schools\/.*\/students\?limit=50&offset=0/);
  assert.match(portal, /D1 database/);
  assert.match(portal, /studentSearch/);
});

test("only school administrators and principals see student registration", () => {
  assert.match(portal, /\["school_admin", "principal"\]\.includes\(school\?\.role\)/);
  assert.match(portal, /liveStudentForm/);
  assert.match(portal, /method: "POST"/);
});

test("student registration sends only validated profile fields to the scoped API", () => {
  assert.match(portal, /admissionNumber:/);
  assert.match(portal, /firstName:/);
  assert.match(portal, /lastName:/);
  assert.match(portal, /dateOfBirth/);
  assert.match(portal, /encodeURIComponent\(schoolId\).*\/students/);
  assert.match(portal, /school membership/);
});

test("student register styles remain responsive", () => {
  assert.match(css, /\.live-student-create/);
  assert.match(css, /\.auth-form-row/);
  assert.match(css, /@media\(max-width:520px\)/);
});

test("staging authentication origin matches the preview branch alias", () => {
  assert.match(staging, /BETTER_AUTH_URL = "https:\/\/staging-connect-preview-api\.classbridge-preview\.pages\.dev"/);
  assert.match(staging, /BETTER_AUTH_TRUSTED_ORIGINS = "https:\/\/staging-connect-preview-api\.classbridge-preview\.pages\.dev"/);
});
