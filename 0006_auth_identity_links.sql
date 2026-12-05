-- Explicit mapping from Better Auth's global user ID to the
-- application-owned profile ID. Populate only from trusted invitation /
-- account-linking flows; never from client-supplied profile identifiers.
PRAGMA foreign_keys = ON;

CREATE TABLE auth_identity_links (
  id TEXT PRIMARY KEY,
  auth_user_id TEXT NOT NULL UNIQUE,
  profile_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE RESTRICT
);

CREATE INDEX auth_identity_links_profile ON auth_identity_links(profile_id);

INSERT OR IGNORE INTO schema_migrations (version)
VALUES ('0006_auth_identity_links');
