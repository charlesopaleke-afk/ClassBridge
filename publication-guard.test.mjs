import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const migration = readFileSync(new URL('./0004_publication_version_guard.sql', import.meta.url), 'utf8');

function makeDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE schema_migrations (version TEXT PRIMARY KEY);
    CREATE TABLE result_sheets (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      status TEXT NOT NULL,
      version_number INTEGER NOT NULL
    );
    CREATE TABLE published_result_versions (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      result_sheet_id TEXT NOT NULL,
      version_number INTEGER NOT NULL
    );
    INSERT INTO result_sheets VALUES ('sheet-1', 'school-1', 'approved', 1);
  `);
  db.exec(migration);
  return db;
}

test('publication is rejected until a matching immutable version exists', () => {
  const db = makeDb();
  assert.throws(
    () => db.prepare("UPDATE result_sheets SET status = 'published' WHERE id = 'sheet-1'").run(),
    /requires a matching immutable publication version/
  );
  assert.equal(db.prepare("SELECT status FROM result_sheets WHERE id = 'sheet-1'").get().status, 'approved');
  db.close();
});

test('publication succeeds after the matching version is inserted', () => {
  const db = makeDb();
  db.prepare('INSERT INTO published_result_versions VALUES (?, ?, ?, ?)').run('version-1', 'school-1', 'sheet-1', 1);
  db.prepare("UPDATE result_sheets SET status = 'published' WHERE id = 'sheet-1'").run();
  assert.equal(db.prepare("SELECT status FROM result_sheets WHERE id = 'sheet-1'").get().status, 'published');
  db.close();
});

test('a version from another school or version number cannot authorize publication', () => {
  const db = makeDb();
  db.prepare('INSERT INTO published_result_versions VALUES (?, ?, ?, ?)').run('version-1', 'other-school', 'sheet-1', 1);
  assert.throws(() => db.prepare("UPDATE result_sheets SET status = 'published' WHERE id = 'sheet-1'").run(), /requires a matching immutable publication version/);
  db.prepare('DELETE FROM published_result_versions').run();
  db.prepare('INSERT INTO published_result_versions VALUES (?, ?, ?, ?)').run('version-2', 'school-1', 'sheet-1', 2);
  assert.throws(() => db.prepare("UPDATE result_sheets SET status = 'published' WHERE id = 'sheet-1'").run(), /requires a matching immutable publication version/);
  db.close();
});

test('a result sheet cannot be inserted directly in published state', () => {
  const db = makeDb();
  assert.throws(
    () => db.prepare("INSERT INTO result_sheets VALUES ('sheet-2', 'school-1', 'published', 1)").run(),
    /must pass through approval and versioned publication/
  );
  db.close();
});
