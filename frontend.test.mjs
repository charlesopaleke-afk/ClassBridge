import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, css, js, manifest, worker, icon, authPortal, pagesWorker] = await Promise.all([
  readFile(new URL("./index.html", import.meta.url), "utf8"),
  readFile(new URL("./app.css", import.meta.url), "utf8"),
  readFile(new URL("./app.js", import.meta.url), "utf8"),
  readFile(new URL("./manifest.webmanifest", import.meta.url), "utf8"),
  readFile(new URL("./sw.js", import.meta.url), "utf8"),
  readFile(new URL("./icon.svg", import.meta.url), "utf8"),
  readFile(new URL("./auth-portal.mjs", import.meta.url), "utf8"),
  readFile(new URL("./_worker.js", import.meta.url), "utf8")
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
  assert.doesNotMatch(css, /classbridge-auth-checking \.app-shell\s*\{\s*visibility:\s*hidden/);
  assert.match(js, /document\.querySelectorAll\("\[data-page\]"\)\.forEach/);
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
  assert.match(worker, /classbridge-shell-v6/);
  assert.match(worker, /icon\.svg/);
  assert.match(icon, /<svg[\s>]/);
  assert.match(icon, /viewBox="0 0 512 512"/);
  assert.match(worker, /APP_SHELL/);
  assert.match(worker, /report-card-engine\.mjs/);
  assert.match(worker, /nigeria-defaults\.mjs/);
});


test("auth bootstrap preserves the demo dashboard when authentication is disabled or unavailable", () => {
  assert.match(authPortal, /if \(result\.response\.status === 404 \|\| result\.response\.status >= 500\) \{[\s\S]*?return;/);
  assert.doesNotMatch(authPortal, /if \(result\.response\.status === 503\) \{\s*renderUnavailable/);
});

test("authenticated preview portal uses same-origin API routes and keeps API responses out of PWA cache", () => {
  assert.ok(html.includes('src="/auth-portal.mjs"'));
  assert.ok(authPortal.includes('credentials: "same-origin"'));
  assert.ok(authPortal.includes('"/api/me/schools"'));
  assert.ok(authPortal.includes('"/api/auth/sign-in/email"'));
  assert.ok(authPortal.includes('"/api/auth/sign-up/email"'));
  assert.ok(authPortal.includes('"/api/auth/reset-password"'));
  assert.ok(authPortal.includes('new URLSearchParams(location.search)'));
  assert.ok(authPortal.includes('"/api/schools/"'));
  assert.ok(worker.includes('url.pathname === "/api" || url.pathname.startsWith("/api/")'));
  assert.ok(pagesWorker.includes("classbridge-api.charlesopaleke.workers.dev"));
  assert.ok(pagesWorker.includes("env.ASSETS.fetch"));
});

test("connected workspace can load classes and subjects and run the Nigerian setup", () => {
  assert.ok(authPortal.includes('"/classes"') && authPortal.includes('"/subjects"'));
  assert.ok(authPortal.includes('"/academic-setup"'));
  // Setup is offered only to roles that can manage academics; every API value is escaped.
  assert.match(authPortal, /MANAGER_ROLES = new Set\(\["school_admin", "principal"\]\)/);
  assert.doesNotMatch(authPortal, /\$\{(?:item|arm|school)\.(?:name|level|code)\}/);
});
