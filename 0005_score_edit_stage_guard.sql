-- ClassBridge: restrict score writes to editable result-sheet stages.
-- Apply after 0004_publication_version_guard.sql.
-- Scores may be entered or corrected only while a sheet is draft,
-- changes_requested, or reopened. Submitted/approved/published/archived
-- sheets are locked at the database boundary.
PRAGMA foreign_keys = ON;

CREATE TRIGGER student_scores_edit_stage_insert
BEFORE INSERT ON student_scores
WHEN COALESCE((
  SELECT status FROM result_sheets
  WHERE school_id = NEW.school_id AND id = NEW.result_sheet_id
), '') NOT IN ('draft', 'changes_requested', 'reopened')
BEGIN
  SELECT RAISE(ABORT, 'scores can only be added while the result sheet is editable');
END;

CREATE TRIGGER student_scores_edit_stage_update
BEFORE UPDATE ON student_scores
WHEN COALESCE((
  SELECT status FROM result_sheets
  WHERE school_id = OLD.school_id AND id = OLD.result_sheet_id
), '') NOT IN ('draft', 'changes_requested', 'reopened')
OR COALESCE((
  SELECT status FROM result_sheets
  WHERE school_id = NEW.school_id AND id = NEW.result_sheet_id
), '') NOT IN ('draft', 'changes_requested', 'reopened')
BEGIN
  SELECT RAISE(ABORT, 'scores can only be changed while the result sheet is editable');
END;

CREATE TRIGGER student_scores_edit_stage_delete
BEFORE DELETE ON student_scores
WHEN COALESCE((
  SELECT status FROM result_sheets
  WHERE school_id = OLD.school_id AND id = OLD.result_sheet_id
), '') NOT IN ('draft', 'changes_requested', 'reopened')
BEGIN
  SELECT RAISE(ABORT, 'scores can only be removed while the result sheet is editable');
END;

INSERT OR IGNORE INTO schema_migrations (version) VALUES ('0005_score_edit_stage_guard');
