import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const migrationFiles = [
  '0001_initial.sql',
  '0002_assessments_and_results.sql',
  '0003_result_integrity_guards.sql',
  '0004_publication_version_guard.sql',
  '0005_score_edit_stage_guard.sql',
  '0006_auth_identity_links.sql',
  '0007_school_invitations.sql',
  '0008_invitation_acceptance_guard.sql',
  '0009_better_auth_schema.sql'
];

function applyMigrations() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  for (const file of migrationFiles) {
    const sql = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
    db.exec(sql);
  }
  return db;
}

test('the complete migration chain applies cleanly in order', () => {
  const db = applyMigrations();
  const applied = db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map(row => row.version);
  assert.deepEqual(applied, [
    '0001_initial',
    '0002_assessments_and_results',
    '0003_result_integrity_guards',
    '0004_publication_version_guard',
    '0005_score_edit_stage_guard',
    '0006_auth_identity_links',
    '0007_school_invitations',
    '0008_invitation_acceptance_guard',
    '0009_better_auth_schema'
  ]);
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  db.close();
});

test('the complete schema contains the expected academic, audit and identity tables', () => {
  const db = applyMigrations();
  const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(row => row.name));
  for (const name of [
    'user', 'session', 'account', 'verification', 'rateLimit',
    'schools', 'profiles', 'auth_identity_links', 'school_invitations', 'invitation_acceptance_claims', 'invitation_acceptance_checks', 'school_memberships',
    'academic_sessions', 'academic_terms', 'school_levels', 'classes',
    'class_arms', 'subjects', 'students', 'student_enrolments', 'staff',
    'teacher_assignments', 'parent_student_links', 'audit_logs',
    'grading_schemes', 'grade_bands', 'assessment_templates',
    'assessment_components', 'result_sheets', 'student_scores',
    'result_summaries', 'published_result_versions', 'result_events'
  ]) {
    assert.ok(tables.has(name), `missing expected table: ${name}`);
  }
  db.close();
});

test('auth identity links enforce one-to-one identity mapping and valid profiles', () => {
  const db = applyMigrations();
  db.exec("INSERT INTO profiles (id,display_name,created_at,updated_at) VALUES ('p','Profile','now','now')");
  db.prepare("INSERT INTO auth_identity_links (id,auth_user_id,profile_id,created_at) VALUES (?,?,?,?)").run('l1','auth-1','p','now');
  assert.throws(() => db.prepare("INSERT INTO auth_identity_links (id,auth_user_id,profile_id,created_at) VALUES (?,?,?,?)").run('l2','auth-1','p2','now'), /UNIQUE constraint failed/);
  assert.throws(() => db.prepare("INSERT INTO auth_identity_links (id,auth_user_id,profile_id,created_at) VALUES (?,?,?,?)").run('l3','auth-2','p','now'), /UNIQUE constraint failed/);
  assert.throws(() => db.prepare("INSERT INTO auth_identity_links (id,auth_user_id,profile_id,created_at) VALUES (?,?,?,?)").run('l4','auth-3','missing','now'), /FOREIGN KEY constraint failed/);
  db.close();
});

test('publication and append-only integrity triggers are present after the full chain', () => {
  const db = applyMigrations();
  const triggers = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger'").all().map(row => row.name));
  for (const name of [
    'result_sheets_no_direct_published_insert',
    'result_sheets_publish_requires_version',
    'published_versions_no_update',
    'published_versions_no_delete',
    'audit_logs_no_update',
    'audit_logs_no_delete',
    'result_events_no_update',
    'result_events_no_delete',
    'student_scores_edit_stage_insert',
    'student_scores_edit_stage_update',
    'student_scores_edit_stage_delete'
  ]) {
    assert.ok(triggers.has(name), `missing expected trigger: ${name}`);
  }
  db.close();
});

test('school invitations store only unique hashes and enforce pending membership scope', () => {
  const db = applyMigrations();
  db.exec(`
    INSERT INTO schools (id,name,slug,created_at,updated_at) VALUES ('s','Test School','test-school','now','now');
    INSERT INTO profiles (id,display_name,email,created_at,updated_at) VALUES
      ('admin-profile','Admin','admin@example.com','now','now'),
      ('teacher-profile','Teacher','teacher@example.com','now','now');
    INSERT INTO school_memberships (id,school_id,profile_id,role,status,created_at,updated_at) VALUES
      ('admin-membership','s','admin-profile','school_admin','active','now','now'),
      ('teacher-membership','s','teacher-profile','teacher','invited','now','now');
    INSERT INTO school_invitations
      (id,school_id,membership_id,invited_email,token_hash,created_by_membership_id,created_at,expires_at)
      VALUES ('i1','s','teacher-membership','teacher@example.com',printf('%064d',1),'admin-membership','2026-12-01','2026-12-03');
  `);
  assert.throws(() => db.exec(`
    INSERT INTO school_invitations
      (id,school_id,membership_id,invited_email,token_hash,created_by_membership_id,created_at,expires_at)
      VALUES ('i2','s','teacher-membership','teacher@example.com',printf('%064d',2),'admin-membership','2026-12-01','2026-12-03');
  `), /UNIQUE constraint failed/);
  assert.throws(() => db.exec(`
    INSERT INTO school_invitations
      (id,school_id,membership_id,invited_email,token_hash,created_by_membership_id,created_at,expires_at)
      VALUES ('i3','s','teacher-membership','teacher@example.com',printf('%064d',1),'admin-membership','2026-12-01','2026-12-03');
  `), /UNIQUE constraint failed/);
  assert.throws(() => db.exec("UPDATE school_invitations SET token_hash = printf('%064d',3) WHERE id = 'i1'"), /immutable/);
  assert.throws(() => db.exec("DELETE FROM school_invitations WHERE id = 'i1'"), /cannot be deleted/);
  db.close();
});

test('invitation schema rejects a membership that is not invited or belongs to a suspended school', () => {
  const db = applyMigrations();
  db.exec(`
    INSERT INTO schools (id,name,slug,status,created_at,updated_at) VALUES ('s','Test School','test-school','suspended','now','now');
    INSERT INTO profiles (id,display_name,created_at,updated_at) VALUES ('p','Teacher','now','now');
    INSERT INTO school_memberships (id,school_id,profile_id,role,status,created_at,updated_at)
      VALUES ('m','s','p','teacher','invited','now','now');
  `);
  assert.throws(() => db.exec(`
    INSERT INTO school_invitations
      (id,school_id,membership_id,invited_email,token_hash,created_by_membership_id,created_at,expires_at)
      VALUES ('i','s','m','teacher@example.com',printf('%064d',1),'m','2026-12-01','2026-12-03');
  `), /invited membership in an active school/);
  db.close();
});

test('invitation acceptance rollback sentinel rejects incomplete atomic outcomes', () => {
  const db = applyMigrations();
  assert.throws(() => db.prepare(
    'INSERT INTO invitation_acceptance_checks (id, passed, created_at) VALUES (?, ?, ?)'
  ).run('failed-guard', 0, 'now'), /CHECK constraint failed/);
  db.prepare(
    'INSERT INTO invitation_acceptance_checks (id, passed, created_at) VALUES (?, ?, ?)'
  ).run('passed-guard', 1, 'now');
  db.prepare('DELETE FROM invitation_acceptance_checks WHERE id = ?').run('passed-guard');
  assert.equal(db.prepare('SELECT count(*) AS n FROM invitation_acceptance_checks').get().n, 0);
  db.close();
});

test('Better Auth 1.7.29 schema has the generated tables, constraints and lookup indexes', () => {
  const db = applyMigrations();
  const tableNames = new Set(db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table'"
  ).all().map(row => row.name));
  for (const name of ['user', 'session', 'account', 'verification', 'rateLimit']) {
    assert.ok(tableNames.has(name), `missing Better Auth table: ${name}`);
  }

  const userColumns = db.prepare('PRAGMA table_info("user")').all();
  assert.deepEqual(userColumns.map(column => column.name), [
    'id', 'name', 'email', 'emailVerified', 'image', 'createdAt', 'updatedAt'
  ]);
  const sessionColumns = db.prepare('PRAGMA table_info("session")').all();
  assert.ok(sessionColumns.some(column => column.name === 'userId' && column.notnull === 1));
  const accountColumns = db.prepare('PRAGMA table_info("account")').all();
  assert.ok(accountColumns.some(column => column.name === 'providerId'));
  assert.ok(accountColumns.some(column => column.name === 'accountId'));

  const uniqueIndexes = (table) => db.prepare(`PRAGMA index_list("${table}")`)
    .all().filter(index => index.unique).map(index => {
      const columns = db.prepare(`PRAGMA index_info("${index.name}")`).all();
      return columns.map(column => column.name).join(',');
    });
  assert.ok(uniqueIndexes('user').includes('email'));
  assert.ok(uniqueIndexes('session').includes('token'));
  assert.ok(uniqueIndexes('rateLimit').includes('key'));

  const sessionForeignKeys = db.prepare('PRAGMA foreign_key_list("session")').all();
  assert.ok(sessionForeignKeys.some(key =>
    key.table === 'user' && key.from === 'userId' && key.to === 'id' && key.on_delete === 'CASCADE'
  ));
  const accountForeignKeys = db.prepare('PRAGMA foreign_key_list("account")').all();
  assert.ok(accountForeignKeys.some(key =>
    key.table === 'user' && key.from === 'userId' && key.to === 'id' && key.on_delete === 'CASCADE'
  ));

  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  db.close();
});
