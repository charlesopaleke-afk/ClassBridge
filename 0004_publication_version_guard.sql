-- Require an immutable publication snapshot before a result sheet becomes published.
-- Apply after 0003_result_integrity_guards.sql. Do not edit earlier applied migrations.
PRAGMA foreign_keys = ON;

CREATE TRIGGER result_sheets_no_direct_published_insert
BEFORE INSERT ON result_sheets
WHEN NEW.status = 'published'
BEGIN
  SELECT RAISE(ABORT, 'result sheets must pass through approval and versioned publication');
END;

CREATE TRIGGER result_sheets_publish_requires_version
BEFORE UPDATE OF status ON result_sheets
WHEN NEW.status = 'published'
  AND OLD.status <> 'published'
  AND NOT EXISTS (
    SELECT 1
    FROM published_result_versions prv
    WHERE prv.school_id = NEW.school_id
      AND prv.result_sheet_id = NEW.id
      AND prv.version_number = NEW.version_number
  )
BEGIN
  SELECT RAISE(ABORT, 'published result sheet requires a matching immutable publication version');
END;

INSERT OR IGNORE INTO schema_migrations (version) VALUES ('0004_publication_version_guard');
