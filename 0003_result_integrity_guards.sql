-- ClassBridge database-enforced result integrity guards
-- Apply after 0002_assessments_and_results.sql.
PRAGMA foreign_keys = ON;

CREATE TRIGGER result_sheets_scope_insert
BEFORE INSERT ON result_sheets
WHEN
  NOT EXISTS (
    SELECT 1 FROM academic_terms t
    WHERE t.school_id = NEW.school_id
      AND t.id = NEW.academic_term_id
      AND t.session_id = NEW.academic_session_id
  )
  OR NOT EXISTS (
    SELECT 1 FROM assessment_templates a
    WHERE a.school_id = NEW.school_id
      AND a.id = NEW.assessment_template_id
      AND a.academic_session_id = NEW.academic_session_id
      AND a.class_id = NEW.class_id
      AND a.subject_id = NEW.subject_id
  )
BEGIN
  SELECT RAISE(ABORT, 'result sheet academic scope mismatch');
END;

CREATE TRIGGER result_sheets_scope_update
BEFORE UPDATE OF school_id, academic_session_id, academic_term_id, class_id, subject_id, assessment_template_id
ON result_sheets
WHEN
  NOT EXISTS (
    SELECT 1 FROM academic_terms t
    WHERE t.school_id = NEW.school_id
      AND t.id = NEW.academic_term_id
      AND t.session_id = NEW.academic_session_id
  )
  OR NOT EXISTS (
    SELECT 1 FROM assessment_templates a
    WHERE a.school_id = NEW.school_id
      AND a.id = NEW.assessment_template_id
      AND a.academic_session_id = NEW.academic_session_id
      AND a.class_id = NEW.class_id
      AND a.subject_id = NEW.subject_id
  )
BEGIN
  SELECT RAISE(ABORT, 'result sheet academic scope mismatch');
END;

CREATE TRIGGER result_sheets_status_transition
BEFORE UPDATE OF status ON result_sheets
WHEN OLD.status <> NEW.status
  AND NOT (
    (OLD.status = 'draft' AND NEW.status IN ('submitted','archived'))
    OR (OLD.status = 'submitted' AND NEW.status IN ('changes_requested','approved','archived'))
    OR (OLD.status = 'changes_requested' AND NEW.status IN ('submitted','archived'))
    OR (OLD.status = 'approved' AND NEW.status IN ('published','reopened'))
    OR (OLD.status = 'published' AND NEW.status = 'reopened')
    OR (OLD.status = 'reopened' AND NEW.status IN ('submitted','archived'))
  )
BEGIN
  SELECT RAISE(ABORT, 'invalid result sheet status transition');
END;

CREATE TRIGGER student_scores_validate_insert
BEFORE INSERT ON student_scores
WHEN
  (SELECT status FROM result_sheets WHERE school_id = NEW.school_id AND id = NEW.result_sheet_id) = 'published'
  OR NOT EXISTS (
    SELECT 1
    FROM result_sheets rs
    JOIN assessment_components ac
      ON ac.school_id = rs.school_id
     AND ac.assessment_template_id = rs.assessment_template_id
     AND ac.id = NEW.assessment_component_id
    WHERE rs.school_id = NEW.school_id
      AND rs.id = NEW.result_sheet_id
      AND (NEW.score_status <> 'scored' OR NEW.score_value <= ac.max_score)
  )
  OR NOT EXISTS (
    SELECT 1
    FROM result_sheets rs
    JOIN student_enrolments se
      ON se.school_id = rs.school_id
     AND se.student_id = NEW.student_id
     AND se.academic_session_id = rs.academic_session_id
     AND se.class_id = rs.class_id
     AND (rs.class_arm_id IS NULL OR se.class_arm_id = rs.class_arm_id)
     AND se.admission_status IN ('enrolled','promoted','repeated')
    WHERE rs.school_id = NEW.school_id
      AND rs.id = NEW.result_sheet_id
  )
BEGIN
  SELECT RAISE(ABORT, 'score exceeds component maximum, is outside the assessment template, or student is not enrolled in this class');
END;

CREATE TRIGGER student_scores_validate_update
BEFORE UPDATE ON student_scores
WHEN
  (SELECT status FROM result_sheets WHERE school_id = OLD.school_id AND id = OLD.result_sheet_id) = 'published'
  OR (SELECT status FROM result_sheets WHERE school_id = NEW.school_id AND id = NEW.result_sheet_id) = 'published'
  OR NOT EXISTS (
    SELECT 1
    FROM result_sheets rs
    JOIN assessment_components ac
      ON ac.school_id = rs.school_id
     AND ac.assessment_template_id = rs.assessment_template_id
     AND ac.id = NEW.assessment_component_id
    WHERE rs.school_id = NEW.school_id
      AND rs.id = NEW.result_sheet_id
      AND (NEW.score_status <> 'scored' OR NEW.score_value <= ac.max_score)
  )
  OR NOT EXISTS (
    SELECT 1
    FROM result_sheets rs
    JOIN student_enrolments se
      ON se.school_id = rs.school_id
     AND se.student_id = NEW.student_id
     AND se.academic_session_id = rs.academic_session_id
     AND se.class_id = rs.class_id
     AND (rs.class_arm_id IS NULL OR se.class_arm_id = rs.class_arm_id)
     AND se.admission_status IN ('enrolled','promoted','repeated')
    WHERE rs.school_id = NEW.school_id
      AND rs.id = NEW.result_sheet_id
  )
BEGIN
  SELECT RAISE(ABORT, 'score exceeds component maximum, is outside the assessment template, or student is not enrolled in this class');
END;

CREATE TRIGGER student_scores_no_delete_published
BEFORE DELETE ON student_scores
WHEN (SELECT status FROM result_sheets WHERE school_id = OLD.school_id AND id = OLD.result_sheet_id) = 'published'
BEGIN
  SELECT RAISE(ABORT, 'published result scores cannot be deleted; reopen with authorization');
END;

CREATE TRIGGER result_summaries_no_write_published_insert
BEFORE INSERT ON result_summaries
WHEN (SELECT status FROM result_sheets WHERE school_id = NEW.school_id AND id = NEW.result_sheet_id) = 'published'
BEGIN
  SELECT RAISE(ABORT, 'published result summaries are immutable');
END;
CREATE TRIGGER result_summaries_no_write_published_update
BEFORE UPDATE ON result_summaries
WHEN (SELECT status FROM result_sheets WHERE school_id = OLD.school_id AND id = OLD.result_sheet_id) = 'published'
  OR (SELECT status FROM result_sheets WHERE school_id = NEW.school_id AND id = NEW.result_sheet_id) = 'published'
BEGIN
  SELECT RAISE(ABORT, 'published result summaries are immutable');
END;
CREATE TRIGGER result_summaries_no_write_published_delete
BEFORE DELETE ON result_summaries
WHEN (SELECT status FROM result_sheets WHERE school_id = OLD.school_id AND id = OLD.result_sheet_id) = 'published'
BEGIN
  SELECT RAISE(ABORT, 'published result summaries are immutable');
END;

CREATE TRIGGER published_versions_require_approval
BEFORE INSERT ON published_result_versions
WHEN (SELECT status FROM result_sheets WHERE school_id = NEW.school_id AND id = NEW.result_sheet_id) <> 'approved'
BEGIN
  SELECT RAISE(ABORT, 'result sheet must be approved before publication');
END;
CREATE TRIGGER published_versions_no_update
BEFORE UPDATE ON published_result_versions
BEGIN
  SELECT RAISE(ABORT, 'published result versions are immutable');
END;
CREATE TRIGGER published_versions_no_delete
BEFORE DELETE ON published_result_versions
BEGIN
  SELECT RAISE(ABORT, 'published result versions are immutable');
END;

INSERT OR IGNORE INTO schema_migrations (version) VALUES ('0003_result_integrity_guards');
