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
  '0006_auth_identity_links.sql'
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
    '0006_auth_identity_links'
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
    'schools', 'profiles', 'auth_identity_links', 'school_memberships',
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
