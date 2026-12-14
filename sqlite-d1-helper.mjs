// Test helper: a D1-compatible adapter over Node's real SQLite engine, loaded
// with the project's migrations and a small two-school fixture. Not a substitute
// for a live Cloudflare D1 integration test.
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const migrations = ["0001_initial.sql", "0002_assessments_and_results.sql", "0003_result_integrity_guards.sql",
  "0004_publication_version_guard.sql", "0005_score_edit_stage_guard.sql", "0006_auth_identity_links.sql"];

export const ORIGIN = "https://classbridge.example.com";

export function createFixtureDb() {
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
      ('p-teacher2','Teacher Two','teacher2@a.test','2026-12-01','2026-12-01'),
      ('p-parent','Parent','parent@a.test','2026-12-01','2026-12-01');
    INSERT INTO school_memberships (id,school_id,profile_id,role,status,created_at,updated_at) VALUES
      ('m-admin','school-a','p-admin','school_admin','active','2026-12-01','2026-12-01'),
      ('m-teacher','school-a','p-teacher','teacher','active','2026-12-01','2026-12-01'),
      ('m-teacher2','school-a','p-teacher2','teacher','active','2026-12-01','2026-12-01'),
      ('m-parent','school-a','p-parent','parent','active','2026-12-01','2026-12-01');
    INSERT INTO auth_identity_links (id,auth_user_id,profile_id,created_at) VALUES
      ('l1','u-admin','p-admin','2026-12-01'),('l2','u-teacher','p-teacher','2026-12-01'),
      ('l3','u-teacher2','p-teacher2','2026-12-01'),('l4','u-parent','p-parent','2026-12-01');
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

/** Build a caller that sends requests to `handler` as the given auth user. */
export function callerFor(handler, d1, userId) {
  const auth = { api: { async getSession() { return { user: { id: userId }, session: { id: "s" } }; } } };
  const env = { DB: d1, BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN };
  return async (path, method = "GET", body, headers = {}) => {
    const response = await handler({
      request: new Request(ORIGIN + path, {
        method,
        headers: { origin: ORIGIN, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      }),
      env, auth
    });
    if (response === null) return { status: null, body: null };
    return { status: response.status, body: await response.json() };
  };
}
