import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, css, js, manifest, worker, icon] = await Promise.all([
  readFile(new URL("./index.html", import.meta.url), "utf8"),
  readFile(new URL("./app.css", import.meta.url), "utf8"),
  readFile(new URL("./app.js", import.meta.url), "utf8"),
  readFile(new URL("./manifest.webmanifest", import.meta.url), "utf8"),
  readFile(new URL("./sw.js", import.meta.url), "utf8"),
  readFile(new URL("./icon.svg", import.meta.url), "utf8")
]);

test("portal shell exposes accessible navigation and a live content region", () => {
  assert.match(html, /aria-label="Main navigation"/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /id="pageContent"/);
});

test("portal shell references local stylesheet and application script", () => {
  assert.match(html, /href="\/app\.css"/);
  assert.match(html, /src="\/app\.js"/);
  assert.match(css, /@media\(max-width:700px\)/);
});

test("all planned MVP areas have a navigation entry and safe preview state", () => {
  for (const page of ["staff", "classes", "attendance", "assessments", "results", "reports", "settings"]) {
    assert.match(html, new RegExp(`data-page="${page}"`));
    assert.match(js, new RegExp(`^\\s*${page}:`, "m"));
  }
  assert.match(html, /data-page="students"/);
  assert.match(js, /function renderStudents\(\)/);
  assert.match(html, /Demo workspace/);
  assert.match(html, /id="dashboardDate"/);
  assert.doesNotMatch(html, /SATURDAY, 5 DECEMBER 2026/);
  assert.match(js, /No student or staff records are stored or changed/);
});

test("PWA manifest and service worker use a versioned local app-shell cache", () => {
  const parsed = JSON.parse(manifest);
  assert.equal(parsed.name, "ClassBridge School Portal");
  assert.equal(parsed.display, "standalone");
  assert.equal(parsed.icons.length, 1);
  assert.equal(parsed.icons[0].src, "/icon.svg");
  assert.match(worker, /classbridge-shell-v3/);
  assert.match(worker, /icon\.svg/);
  assert.match(icon, /<svg[\s>]/);
  assert.match(icon, /viewBox="0 0 512 512"/);
  assert.match(worker, /APP_SHELL/);
  assert.match(worker, /report-card-engine\.mjs/);
});
