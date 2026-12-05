-- ClassBridge assessment and result lifecycle
-- Apply after 0001_initial.sql. Keep this file at repository root.
PRAGMA foreign_keys = ON;

CREATE TABLE grading_schemes (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  name TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','retired')),
  rounding_policy TEXT NOT NULL DEFAULT 'half_up' CHECK (rounding_policy IN ('half_up','half_even','down')),
  created_at TEXT NOT NULL,
  activated_at TEXT,
  UNIQUE (school_id, id),
  UNIQUE (school_id, name, version),
  FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE RESTRICT
);

CREATE TABLE grade_bands (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  grading_scheme_id TEXT NOT NULL,
  min_score REAL NOT NULL CHECK (min_score >= 0),
  max_score REAL NOT NULL CHECK (max_score >= min_score),
  grade_label TEXT NOT NULL,
  remark TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE (school_id, id),
  UNIQUE (grading_scheme_id, sort_order),
  FOREIGN KEY (school_id, grading_scheme_id) REFERENCES grading_schemes(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX grade_bands_scheme_range ON grade_bands(school_id, grading_scheme_id, min_score, max_score);

CREATE TABLE assessment_templates (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  name TEXT NOT NULL,
  academic_session_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (school_id, id),
  UNIQUE (school_id, academic_session_id, class_id, subject_id, name),
  FOREIGN KEY (school_id, academic_session_id) REFERENCES academic_sessions(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, class_id) REFERENCES classes(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, subject_id) REFERENCES subjects(school_id, id) ON DELETE RESTRICT
);

CREATE TABLE assessment_components (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  assessment_template_id TEXT NOT NULL,
  name TEXT NOT NULL,
  max_score REAL NOT NULL CHECK (max_score > 0),
  weight_percent REAL CHECK (weight_percent IS NULL OR (weight_percent >= 0 AND weight_percent <= 100)),
  is_required INTEGER NOT NULL DEFAULT 1 CHECK (is_required IN (0,1)),
  sequence_number INTEGER NOT NULL CHECK (sequence_number > 0),
  created_at TEXT NOT NULL,
  UNIQUE (school_id, id),
  UNIQUE (assessment_template_id, sequence_number),
  FOREIGN KEY (school_id, assessment_template_id) REFERENCES assessment_templates(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX assessment_components_template ON assessment_components(school_id, assessment_template_id, sequence_number);

CREATE TABLE result_sheets (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  academic_session_id TEXT NOT NULL,
  academic_term_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  class_arm_id TEXT,
  subject_id TEXT NOT NULL,
  assessment_template_id TEXT NOT NULL,
  grading_scheme_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','changes_requested','approved','published','reopened','archived')),
  version_number INTEGER NOT NULL DEFAULT 1 CHECK (version_number > 0),
  created_by_membership_id TEXT NOT NULL,
  submitted_by_membership_id TEXT,
  reviewed_by_membership_id TEXT,
  approved_by_membership_id TEXT,
  published_by_membership_id TEXT,
  submitted_at TEXT,
  reviewed_at TEXT,
  approved_at TEXT,
  published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, academic_session_id) REFERENCES academic_sessions(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, academic_term_id) REFERENCES academic_terms(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, class_id) REFERENCES classes(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, class_id, class_arm_id) REFERENCES class_arms(school_id, class_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, subject_id) REFERENCES subjects(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, assessment_template_id) REFERENCES assessment_templates(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, grading_scheme_id) REFERENCES grading_schemes(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, created_by_membership_id) REFERENCES school_memberships(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, submitted_by_membership_id) REFERENCES school_memberships(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, reviewed_by_membership_id) REFERENCES school_memberships(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, approved_by_membership_id) REFERENCES school_memberships(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, published_by_membership_id) REFERENCES school_memberships(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX result_sheets_work_queue ON result_sheets(school_id, status, academic_session_id, academic_term_id);
CREATE INDEX result_sheets_class_lookup ON result_sheets(school_id, academic_session_id, academic_term_id, class_id, class_arm_id);

CREATE TABLE student_scores (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  result_sheet_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  assessment_component_id TEXT NOT NULL,
  score_value REAL,
  score_status TEXT NOT NULL DEFAULT 'scored' CHECK (score_status IN ('scored','missing','absent','exempt')),
  teacher_remark TEXT,
  updated_by_membership_id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (score_value IS NULL OR score_value >= 0),
  CHECK (
    (score_status = 'scored' AND score_value IS NOT NULL) OR
    (score_status IN ('missing','absent','exempt') AND score_value IS NULL)
  ),
  UNIQUE (result_sheet_id, student_id, assessment_component_id),
  FOREIGN KEY (school_id, result_sheet_id) REFERENCES result_sheets(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, student_id) REFERENCES students(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, assessment_component_id) REFERENCES assessment_components(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, updated_by_membership_id) REFERENCES school_memberships(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX student_scores_sheet_student ON student_scores(school_id, result_sheet_id, student_id);
CREATE INDEX student_scores_student ON student_scores(school_id, student_id);

CREATE TABLE result_summaries (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  result_sheet_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  total_score REAL,
  grade_label TEXT,
  overall_remark TEXT,
  class_average REAL,
  position INTEGER CHECK (position IS NULL OR position > 0),
  calculation_snapshot TEXT NOT NULL,
  calculated_at TEXT NOT NULL,
  UNIQUE (result_sheet_id, student_id),
  FOREIGN KEY (school_id, result_sheet_id) REFERENCES result_sheets(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, student_id) REFERENCES students(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX result_summaries_student ON result_summaries(school_id, student_id);

CREATE TABLE published_result_versions (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  result_sheet_id TEXT NOT NULL,
  version_number INTEGER NOT NULL CHECK (version_number > 0),
  published_by_membership_id TEXT NOT NULL,
  published_at TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  correction_reason TEXT,
  supersedes_version_id TEXT,
  UNIQUE (school_id, id),
  UNIQUE (result_sheet_id, version_number),
  FOREIGN KEY (school_id, result_sheet_id) REFERENCES result_sheets(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, published_by_membership_id) REFERENCES school_memberships(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, supersedes_version_id) REFERENCES published_result_versions(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX published_versions_sheet ON published_result_versions(school_id, result_sheet_id, version_number DESC);

CREATE TABLE result_events (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  result_sheet_id TEXT NOT NULL,
  actor_membership_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('created','score_saved','submitted','changes_requested','reviewed','approved','published','reopened','archived')),
  from_status TEXT,
  to_status TEXT,
  reason TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (school_id, result_sheet_id) REFERENCES result_sheets(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, actor_membership_id) REFERENCES school_memberships(school_id, id) ON DELETE RESTRICT
);
CREATE INDEX result_events_sheet_created ON result_events(school_id, result_sheet_id, created_at);

CREATE TRIGGER audit_logs_no_update
BEFORE UPDATE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'audit_logs are append-only');
END;
CREATE TRIGGER audit_logs_no_delete
BEFORE DELETE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'audit_logs are append-only');
END;
CREATE TRIGGER result_events_no_update
BEFORE UPDATE ON result_events
BEGIN
  SELECT RAISE(ABORT, 'result_events are append-only');
END;
CREATE TRIGGER result_events_no_delete
BEFORE DELETE ON result_events
BEGIN
  SELECT RAISE(ABORT, 'result_events are append-only');
END;

INSERT OR IGNORE INTO schema_migrations (version) VALUES ('0002_assessments_and_results');
