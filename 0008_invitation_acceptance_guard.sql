-- Internal rollback sentinel for the invitation acceptance D1 batch.
-- A failed invariant violates CHECK(passed = 1), forcing the entire batch to roll back.
PRAGMA foreign_keys = ON;

CREATE TABLE invitation_acceptance_checks (
  id TEXT PRIMARY KEY,
  passed INTEGER NOT NULL CHECK (passed = 1),
  created_at TEXT NOT NULL
);

INSERT OR IGNORE INTO schema_migrations (version)
VALUES ('0008_invitation_acceptance_guard');
