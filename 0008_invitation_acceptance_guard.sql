-- Internal claim and rollback guards for the invitation acceptance D1 batch.
-- A unique claim prevents two requests from accepting the same invitation.
-- A failed invariant violates CHECK(passed = 1), rolling back the entire batch.
PRAGMA foreign_keys = ON;

CREATE TABLE invitation_acceptance_claims (
  invitation_id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL UNIQUE,
  auth_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (invitation_id) REFERENCES school_invitations(id) ON DELETE RESTRICT
);

CREATE TABLE invitation_acceptance_checks (
  id TEXT PRIMARY KEY,
  passed INTEGER NOT NULL CHECK (passed = 1),
  created_at TEXT NOT NULL
);

INSERT OR IGNORE INTO schema_migrations (version)
VALUES ('0008_invitation_acceptance_guard');
