import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { handleAcademicsApiRequest } from "./academics-api.mjs";
import { DEFAULT_SUBJECTS } from "./nigeria-defaults.mjs";

const migrations = ["0001_initial.sql", "0002_assessments_and_results.sql", "0003_result_integrity_guards.sql",
  "0004_publication_version_guard.sql", "0005_score_edit_stage_guard.sql", "0006_auth_identity_links.sql"];
const ORIGIN = "https://classbridge.example.com";

function createDb() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  for (const file of migrations) sqlite.exec(readFileSync(new URL(`./${file}`, import.meta.url), "utf8"));
  sqlite.exec(`
    INSERT INTO schools (id,name,slug,status,created_at,updated_at) VALUES
      ('school-a','School A','school-a','active','2026-12-01','2026-12-01'),
      ('school-b','School B','school-b','active','2026-12-01','2026-12-01');
    INSERT INTO profiles (id,display_name,email,created_at,updated_at) VALUES
      ('p-admin','Admin','admin@a.test','2026-12-01','2026-12-01'),
      ('p-teacher','Teacher','teacher@a.test','2026-12-01','2026-12-01'),
      ('p-parent','Parent','parent@a.test','2026-12-01','2026-12-01');
    INSERT INTO school_memberships (id,school_id,profile_id,role,status,created_at,updated_at) VALUES
      ('m-admin','school-a','p-admin','school_admin','active','2026-12-01','2026-12-01'),
      ('m-teacher','school-a','p-teacher','teacher','active','2026-12-01','2026-12-01'),
      ('m-parent','school-a','p-parent','parent','active','2026-12-01','2026-12-01');
    INSERT INTO auth_identity_links (id,auth_user_id,profile_id,created_at) VALUES
      ('l1','u-admin','p-admin','2026-12-01'),('l2','u-teacher','p-teacher','2026-12-01'),('l3','u-parent','p-parent','2026-12-01');
  `);
  const d1 = {
    prepare(sql) {
      let args = [];
      const statement = {
        bind(...values) { args = values; return statement; },
        async first() { return sqlite.prepare(sql).get(...args) ?? null; },
        async all() { return { results: sqlite.prepare(sql).all(...args) }; },
        _sql: sql, _args: () => args
      };
      return statement;
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const out = statements.map((s) => ({ meta: { changes: Number(sqlite.prepare(s._sql).run(...s._args()).changes) } }));
        sqlite.exec("COMMIT");
        return out;
      } catch (error) { sqlite.exec("ROLLBACK"); throw error; }
    }
  };
  return { sqlite, d1 };
}

function client(userId = "u-admin") {
  const { sqlite, d1 } = createDb();
  const auth = { api: { async getSession() { return { user: { id: userId }, session: { id: "s" } }; } } };
  const env = { DB: d1, BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN };
  const call = async (path, method = "GET", body, headers = {}) => {
    const response = await handleAcademicsApiRequest({
      request: new Request(ORIGIN + path, {
        method,
        headers: { origin: ORIGIN, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      }),
      env, auth
    });
    return { status: response.status, body: await response.json() };
  };
  const count = (table) => sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  return { call, sqlite, count, env, auth };
}

test("Nigerian setup creates levels, 15 classes with arm A, subjects, the session and three terms", async () => {
  const c = client();
  const res = await c.call("/api/schools/school-a/academic-setup", "POST", {});
  assert.equal(res.status, 201);
  assert.equal(c.count("school_levels"), 4);
  assert.equal(c.count("classes"), 15);
  assert.equal(c.count("class_arms"), 15);
  assert.equal(c.count("subjects"), DEFAULT_SUBJECTS.length);
  assert.equal(c.count("academic_sessions"), 1);
  assert.equal(c.count("academic_terms"), 3);
  assert.match(res.body.academicSession, /^\d{4}\/\d{4}$/);
});

test("running setup twice is safe and creates no duplicates", async () => {
  const c = client();
  await c.call("/api/schools/school-a/academic-setup", "POST", {});
  const second = await c.call("/api/schools/school-a/academic-setup", "POST", {});
  assert.equal(second.status, 201);
  assert.equal(c.count("classes"), 15);
  assert.equal(c.count("subjects"), DEFAULT_SUBJECTS.length);
  assert.equal(c.count("academic_terms"), 3);
});

test("classes list is ordered Nursery to SSS and includes arms", async () => {
  const c = client();
  await c.call("/api/schools/school-a/academic-setup", "POST", {});
  const { status, body } = await c.call("/api/schools/school-a/classes");
  assert.equal(status, 200);
  assert.equal(body.classes[0].name, "Nursery 1");
  assert.equal(body.classes.at(-1).name, "SSS 3");
  assert.deepEqual(body.classes[0].arms.map((a) => a.name), ["A"]);
});

test("a class can be added once, with extra arms, and a missing class gets no arm or audit row", async () => {
  const c = client();
  await c.call("/api/schools/school-a/academic-setup", "POST", {});
  const dup = await c.call("/api/schools/school-a/classes", "POST", { name: "Primary 1", level: "Primary" });
  assert.equal(dup.status, 409);
  const added = await c.call("/api/schools/school-a/classes", "POST", { name: "Primary 7", level: "Primary" });
  assert.equal(added.status, 201);
  const arm = await c.call(`/api/schools/school-a/classes/${added.body.class.id}/arms`, "POST", { name: "Blue" });
  assert.equal(arm.status, 201);
  const before = c.count("audit_logs");
  const missing = await c.call("/api/schools/school-a/classes/nope/arms", "POST", { name: "Gold" });
  assert.equal(missing.status, 404);
  assert.equal(c.count("audit_logs"), before);
  assert.equal((await c.call("/api/schools/school-a/classes", "POST", { name: "X", level: "College" })).status, 400);
});

test("subjects are added with unique codes and class-subject assignment is session-scoped", async () => {
  const c = client();
  const setup = await c.call("/api/schools/school-a/academic-setup", "POST", {});
  const subject = await c.call("/api/schools/school-a/subjects", "POST", { name: "Fine Art", code: "art", level: "SSS" });
  assert.equal(subject.status, 201);
  assert.equal(subject.body.subject.code, "ART");
  assert.equal((await c.call("/api/schools/school-a/subjects", "POST", { name: "Art 2", code: "ART" })).status, 409);

  const classes = (await c.call("/api/schools/school-a/classes")).body.classes;
  const sessionId = c.sqlite.prepare("SELECT id FROM academic_sessions WHERE name = ?").get(setup.body.academicSession).id;
  const payload = { classId: classes[0].id, subjectId: subject.body.subject.id, academicSessionId: sessionId };
  assert.equal((await c.call("/api/schools/school-a/class-subjects", "POST", payload)).status, 201);
  assert.equal((await c.call("/api/schools/school-a/class-subjects", "POST", payload)).status, 409);
  const noSession = await c.call("/api/schools/school-a/class-subjects", "POST", { ...payload, academicSessionId: "missing" });
  assert.equal(noSession.status, 404);
  const listed = await c.call(`/api/schools/school-a/class-subjects?academicSessionId=${sessionId}`);
  assert.equal(listed.body.assignments.length, 1);
  assert.equal((await c.call("/api/schools/school-a/class-subjects")).status, 400);
});

test("teachers can read structure but not change it; parents see nothing", async () => {
  const teacher = client("u-teacher");
  assert.equal((await teacher.call("/api/schools/school-a/classes")).status, 200);
  assert.equal((await teacher.call("/api/schools/school-a/academic-setup", "POST", {})).status, 403);
  assert.equal(teacher.count("classes"), 0);
  const parent = client("u-parent");
  assert.equal((await parent.call("/api/schools/school-a/classes")).status, 403);
});

test("another school's admin cannot touch this school and bad origins are refused", async () => {
  const c = client();
  assert.equal((await c.call("/api/schools/school-b/academic-setup", "POST", {})).status, 403);
  assert.equal(c.count("classes"), 0);
  const bad = await c.call("/api/schools/school-a/academic-setup", "POST", {}, { origin: "https://evil.example" });
  assert.equal(bad.status, 403);
  assert.equal(bad.body.error, "untrusted_origin");
});

test("unknown paths fall through so other handlers can answer", async () => {
  const c = client();
  const response = await handleAcademicsApiRequest({
    request: new Request(ORIGIN + "/api/schools/school-a/students"), env: c.env, auth: c.auth
  });
  assert.equal(response, null);
});
