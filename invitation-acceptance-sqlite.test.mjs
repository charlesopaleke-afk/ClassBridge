import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { acceptSchoolInvitation } from './invitation-acceptance.mjs';

const migrations = [
  '0001_initial.sql',
  '0002_assessments_and_results.sql',
  '0003_result_integrity_guards.sql',
  '0004_publication_version_guard.sql',
  '0005_score_edit_stage_guard.sql',
  '0006_auth_identity_links.sql',
  '0007_school_invitations.sql',
  '0008_invitation_acceptance_guard.sql'
];

const now = '2026-12-05T12:00:00.000Z';
const token = 'A'.repeat(43);
const tokenHash = 'c'.repeat(64);
const sessionUser = {
  id: 'auth-user-1',
  email: 'teacher@example.com',
  emailVerified: true
};

function createDatabase() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  for (const file of migrations) {
    sqlite.exec(readFileSync(new URL(`./${file}`, import.meta.url), 'utf8'));
  }
  sqlite.exec(`
    INSERT INTO schools (id,name,slug,status,created_at,updated_at)
      VALUES ('school-a','Example School','example-school','active','2026-12-01','2026-12-01');
    INSERT INTO profiles (id,display_name,email,created_at,updated_at) VALUES
      ('admin-profile','School Admin','admin@example.com','2026-12-01','2026-12-01'),
      ('teacher-profile','Teacher','teacher@example.com','2026-12-01','2026-12-01');
    INSERT INTO school_memberships (id,school_id,profile_id,role,status,created_at,updated_at) VALUES
      ('admin-membership','school-a','admin-profile','school_admin','active','2026-12-01','2026-12-01'),
      ('teacher-membership','school-a','teacher-profile','teacher','invited','2026-12-01','2026-12-01');
    INSERT INTO school_invitations
      (id,school_id,membership_id,invited_email,token_hash,status,created_by_membership_id,created_at,expires_at)
      VALUES ('invite-1','school-a','teacher-membership','teacher@example.com','${tokenHash}','pending','admin-membership','2026-12-01','2026-12-08T00:00:00.000Z');
  `);
  return sqlite;
}

// A small D1-compatible adapter backed by Node's real SQLite engine. Its batch
// method models D1's atomic batch contract; it is not a substitute for a live
// Cloudflare D1 integration test.
function asD1(sqlite) {
  return {
    prepare(sql) {
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        async first() { return sqlite.prepare(sql).get(...args) ?? null; },
        _sql: sql,
        _args: () => args
      };
    },
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map(statement => {
          const result = sqlite.prepare(statement._sql).run(...statement._args());
          return { meta: { changes: Number(result.changes) } };
        });
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    }
  };
}

function accept(db, suffix = 'one') {
  let sequence = 0;
  return acceptSchoolInvitation({
    db,
    sessionUser,
    token,
    now,
    hashSecret: async () => tokenHash,
    idFactory: () => `${suffix}-id-${++sequence}`
  });
}

test('SQLite-backed acceptance commits the invitation, identity link, membership and audit together', async () => {
  const sqlite = createDatabase();
  const result = await accept(asD1(sqlite));
  assert.equal(result.ok, true);
  assert.equal(sqlite.prepare("SELECT status FROM school_invitations WHERE id = 'invite-1'").get().status, 'accepted');
  assert.equal(sqlite.prepare("SELECT status FROM school_memberships WHERE id = 'teacher-membership'").get().status, 'active');
  assert.equal(sqlite.prepare("SELECT auth_user_id FROM auth_identity_links WHERE profile_id = 'teacher-profile'").get().auth_user_id, sessionUser.id);
  assert.equal(sqlite.prepare("SELECT count(*) AS count FROM audit_logs WHERE action = 'membership.invitation_accepted'").get().count, 1);
  assert.equal(sqlite.prepare('SELECT count(*) AS count FROM invitation_acceptance_checks').get().count, 0);
  sqlite.close();
});

test('a failed final acceptance invariant rolls back every preceding write', async () => {
  const sqlite = createDatabase();
  // Simulate an audit write that is silently suppressed. The final sentinel
  // must fail, and the transaction must restore every earlier row.
  sqlite.exec(`
    CREATE TRIGGER suppress_invitation_acceptance_audit
    BEFORE INSERT ON audit_logs
    WHEN NEW.action = 'membership.invitation_accepted'
    BEGIN
      SELECT RAISE(IGNORE);
    END;
  `);
  const result = await accept(asD1(sqlite), 'rollback');
  assert.equal(result.ok, false);
  assert.equal(sqlite.prepare("SELECT status FROM school_invitations WHERE id = 'invite-1'").get().status, 'pending');
  assert.equal(sqlite.prepare("SELECT status FROM school_memberships WHERE id = 'teacher-membership'").get().status, 'invited');
  assert.equal(sqlite.prepare('SELECT count(*) AS count FROM auth_identity_links').get().count, 0);
  assert.equal(sqlite.prepare('SELECT count(*) AS count FROM audit_logs').get().count, 0);
  assert.equal(sqlite.prepare('SELECT count(*) AS count FROM invitation_acceptance_checks').get().count, 0);
  sqlite.close();
});

test('two competing acceptance requests produce exactly one committed acceptance', async () => {
  const sqlite = createDatabase();
  const db = asD1(sqlite);
  const results = await Promise.all([
    accept(db, 'racer-a'),
    accept(db, 'racer-b')
  ]);
  assert.equal(results.filter(result => result.ok).length, 1);
  assert.equal(results.filter(result => !result.ok).length, 1);
  assert.equal(sqlite.prepare("SELECT count(*) AS count FROM auth_identity_links WHERE profile_id = 'teacher-profile'").get().count, 1);
  assert.equal(sqlite.prepare("SELECT count(*) AS count FROM audit_logs WHERE action = 'membership.invitation_accepted'").get().count, 1);
  assert.equal(sqlite.prepare("SELECT status FROM school_invitations WHERE id = 'invite-1'").get().status, 'accepted');
  assert.equal(sqlite.prepare("SELECT status FROM school_memberships WHERE id = 'teacher-membership'").get().status, 'active');
  sqlite.close();
});
