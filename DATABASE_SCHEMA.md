# ClassBridge — Logical Database Schema

This is a logical PostgreSQL blueprint, not an executable migration. Refine constraints, indexes, RLS policies and transactional functions before production. Use UUID primary keys.

## 1. Tenancy rule
Every school-owned row carries `school_id` or is reachable through a parent row with enforced school ownership. The first pilot has one school, but the schema must support multiple independent tenants. Use composite constraints or trusted database functions to prevent cross-school references. Never trust a client-supplied school ID.

## 2. Identity and school
- **schools:** id, name, slug, logo_url, address, contact_email, contact_phone, timezone, status, created_at, updated_at.
- **profiles:** id (maps to auth identity), display_name, email, phone, avatar_url, timestamps.
- **school_memberships:** id, school_id, profile_id, role, status, timestamps. Roles include school_admin, principal, head_teacher, teacher, parent, student and limited_support. Enforce appropriate uniqueness and membership status.

## 3. Academic structure
- **academic_sessions:** id, school_id, name, starts_on, ends_on, status. Unique (school_id, name).
- **academic_terms:** id, school_id, session_id, name, sequence_number, dates, status. Unique (session_id, sequence_number).
- **school_levels:** id, school_id, name, display_name, sort_order, is_active. Initial names: nursery, primary, junior_secondary, senior_secondary; allow custom.
- **classes:** id, school_id, level_id, name, sort_order, is_active.
- **class_arms:** id, school_id, class_id, name, is_active. Unique (class_id, name).
- **subjects:** id, school_id, code, name, level_id, is_active.
- **class_subjects:** id, school_id, class_id, subject_id, academic_session_id, is_required.
- **students:** id, school_id, admission_number, first_name, middle_name, last_name, date_of_birth (only if required), status, timestamps. Unique (school_id, admission_number).
- **student_enrolments:** id, school_id, student_id, academic_session_id, class_id, class_arm_id, admission_status, enrolled_on, exited_on. Preserve history; normally unique (student_id, academic_session_id).
- **staff:** id, school_id, profile_id, staff_number, names, employment_status, timestamps.
- **teacher_assignments:** id, school_id, teacher_membership_id, academic_session_id, class_id, class_arm_id, subject_id, created_at.
- **parent_student_links:** id, school_id, parent_profile_id, student_id, relationship_label, verification_status, verified_by, verified_at, timestamps. Enforce same-school relationship and verification state.

## 4. Assessment and results
- **grading_schemes:** id, school_id, name, version, status, rounding_policy, created_at, activated_at.
- **grade_bands:** id, school_id, grading_scheme_id, min_score, max_score, grade_label, remark, sort_order. Validate bounds and non-overlapping ranges.
- **assessment_templates:** id, school_id, name, academic_session_id, class_id, subject_id, status.
- **assessment_components:** id, school_id, assessment_template_id, name, max_score, weight, is_required, sequence_number. Validate positive maximum and coherent aggregation.
- **result_sheets:** id, school_id, academic_session_id, academic_term_id, class_id, class_arm_id, subject_id, assessment_template_id, grading_scheme_id, status, created_by, submitted_by, reviewed_by, approved_by, published_by, lifecycle timestamps, version_number.
- **student_scores:** id, school_id, result_sheet_id, student_id, assessment_component_id, score_value (nullable numeric), score_status (scored, missing, absent, exempt), teacher_remark, updated_by, updated_at. Unique (result_sheet_id, student_id, assessment_component_id). Check non-negative score; enforce component maximum in a trusted transaction.
- **result_summaries:** id, school_id, result_sheet_id, student_id, total_score, grade_label, overall_remark, average, position, calculation_snapshot JSONB, calculated_at. Persist the exact calculation inputs and outputs.
- **result_events:** id, school_id, result_sheet_id, actor_profile_id, event_type, from_status, to_status, reason, minimized metadata JSONB, created_at. Append-only for ordinary roles.
- **published_result_versions:** id, school_id, result_sheet_id, version_number, published_by, published_at, immutable snapshot/reference, correction_reason, supersedes_version_id. Unique (result_sheet_id, version_number).

## 5. Communication and audit
- **announcements:** id, school_id, title, body, audience_type, class_id, status, created_by, published_at, timestamps.
- **notifications:** id, school_id, recipient_profile_id, type, title, minimized body, channel, status, related entity, timestamps.
- **audit_logs:** id, school_id, actor_profile_id, action, entity_type, entity_id, minimized before_data/after_data JSONB, request_id, created_at. Ordinary application roles cannot update/delete audit rows. Never log passwords, tokens or unnecessary child data.

## 6. Attendance-ready (later)
- **attendance_sessions:** id, school_id, session_id, term_id, class_id, class_arm_id, attendance_date, taken_by, status.
- **attendance_records:** id, school_id, attendance_session_id, student_id, status (present, absent, late, excused), note. Unique (attendance_session_id, student_id).

## 7. Integrity and indexing
Use foreign keys and indexes for joins and common filters. Consider indexes on (school_id, status), (school_id, admission_number), (student_id, academic_session_id), (school_id, academic_session_id, academic_term_id, class_id), (result_sheet_id, student_id), and (recipient_profile_id, status, created_at). Enforce same-school ownership across linked rows. Use transactions for imports, calculation, approval and publication. Snapshot assessment/grading configuration used for every published result. Never coerce missing/absent/exempt to zero.

## 8. Migration order
1. Schools, profiles, memberships and authorization helpers.
2. Sessions, terms, levels, classes, arms and subjects.
3. Students, enrolments, staff and assignments.
4. Grading schemes, assessment templates and components.
5. Result sheets, scores, calculations and workflow events.
6. Parent-child links and scoped portals.
7. Announcements, notifications, audit and report snapshots.
8. Attendance entities when core reporting is stable.
