import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const migration = readFileSync(new URL('./0005_score_edit_stage_guard.sql', import.meta.url), 'utf8');

function makeDb(status) {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE schema_migrations (version TEXT PRIMARY KEY);
    CREATE TABLE result_sheets (
      id TEXT PRIMARY KEY, school_id TEXT NOT NULL, status TEXT NOT NULL
    );
    CREATE TABLE student_scores (
      id TEXT PRIMARY KEY, school_id TEXT NOT NULL, result_sheet_id TEXT NOT NULL,
      score_value REAL
    );
    INSERT INTO result_sheets VALUES ('sheet-1', 'school-1', '${status}');
    INSERT INTO student_scores VALUES ('score-1', 'school-1', 'sheet-1', 8);
  `);
  db.exec(migration);
  return db;
}

for (const status of ['draft', 'changes_requested', 'reopened']) {
  test(`score insert, update and delete are allowed in ${status}`, () => {
    const db = makeDb(status);
    assert.doesNotThrow(() => db.prepare("INSERT INTO student_scores VALUES ('score-2', 'school-1', 'sheet-1', 9)").run());
    assert.doesNotThrow(() => db.prepare("UPDATE student_scores SET score_value = 10 WHERE id = 'score-1'").run());
    assert.doesNotThrow(() => db.prepare("DELETE FROM student_scores WHERE id = 'score-2'").run());
    db.close();
  });
}

for (const status of ['submitted', 'approved', 'published', 'archived']) {
  test(`score insert, update and delete are rejected in ${status}`, () => {
    const db = makeDb(status);
    assert.throws(
      () => db.prepare("INSERT INTO student_scores VALUES ('score-2', 'school-1', 'sheet-1', 9)").run(),
      /only be added while the result sheet is editable/
    );
    assert.throws(
      () => db.prepare("UPDATE student_scores SET score_value = 10 WHERE id = 'score-1'").run(),
      /only be changed while the result sheet is editable/
    );
    assert.throws(
      () => db.prepare("DELETE FROM student_scores WHERE id = 'score-1'").run(),
      /only be removed while the result sheet is editable/
    );
    db.close();
  });
}

test('score writes fail closed when the referenced result sheet is missing', () => {
  const db = makeDb('draft');
  assert.throws(
    () => db.prepare("INSERT INTO student_scores VALUES ('score-2', 'school-1', 'missing-sheet', 9)").run(),
    /only be added while the result sheet is editable/
  );
  db.close();
});
