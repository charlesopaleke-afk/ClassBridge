-- ClassBridge trusted school invitations.
-- Apply after 0006_auth_identity_links.sql. Raw invitation secrets are never stored.
PRAGMA foreign_keys = ON;

CREATE TABLE school_invitations (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  membership_id TEXT NOT NULL,
  invited_email TEXT NOT NULL CHECK (
    length(invited_email) BETWEEN 3 AND 254
    AND invited_email = lower(trim(invited_email))
  ),
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','revoked')),
  created_by_membership_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  revoked_at TEXT,
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, membership_id)
    REFERENCES school_memberships(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, created_by_membership_id)
    REFERENCES school_memberships(school_id, id) ON DELETE RESTRICT,
  CHECK (expires_at > created_at),
  CHECK (
    (status = 'pending' AND accepted_at IS NULL AND revoked_at IS NULL)
    OR (status = 'accepted' AND accepted_at IS NOT NULL AND revoked_at IS NULL)
    OR (status = 'revoked' AND accepted_at IS NULL AND revoked_at IS NOT NULL)
  )
);
CREATE INDEX school_invitations_membership_status
  ON school_invitations(school_id, membership_id, status, created_at DESC);
CREATE INDEX school_invitations_expiry
  ON school_invitations(status, expires_at);

CREATE UNIQUE INDEX school_invitations_one_pending_per_membership
  ON school_invitations(school_id, membership_id) WHERE status = 'pending';

CREATE TRIGGER school_invitations_require_invited_membership
BEFORE INSERT ON school_invitations
WHEN NOT EXISTS (
  SELECT 1
  FROM school_memberships sm
  JOIN schools s ON s.id = sm.school_id
  WHERE sm.school_id = NEW.school_id
    AND sm.id = NEW.membership_id
    AND sm.status = 'invited'
    AND s.status = 'active'
)
BEGIN
  SELECT RAISE(ABORT, 'invitation requires an invited membership in an active school');
END;

CREATE TRIGGER school_invitations_immutable_identity
BEFORE UPDATE OF school_id, membership_id, invited_email, token_hash,
  created_by_membership_id, created_at, expires_at
ON school_invitations
BEGIN
  SELECT RAISE(ABORT, 'invitation identity fields are immutable');
END;

CREATE TRIGGER school_invitations_no_delete
BEFORE DELETE ON school_invitations
BEGIN
  SELECT RAISE(ABORT, 'school invitations cannot be deleted');
END;

INSERT OR IGNORE INTO schema_migrations (version)
VALUES ('0007_school_invitations');
