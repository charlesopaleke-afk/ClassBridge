# ClassBridge — Product Requirements Specification

**Version:** 0.1 | **Status:** Initial blueprint | **Launch:** One-school pilot, SaaS-ready design

## 1. Problem and outcome
Schools often coordinate student records, marks, report cards and parent communication through disconnected paper records, spreadsheets and messaging. This creates duplicated work, calculation errors, delayed reporting and weak traceability. ClassBridge centralizes the academic workflow and gives each authorized user a clear view of the information they need.

## 2. Audience and school structure
Support nursery, primary, junior secondary and senior secondary. A school can activate the levels it uses. Classes, arms/streams, subjects, sessions and terms are configurable per school. Do not hard-code a universal number of terms.

## 3. Roles and responsibilities
- **Administrator:** school configuration, sessions/terms, classes/arms, subjects, student/staff records, parent invitations, teacher assignments and user access.
- **Principal/head teacher/approver:** review submitted marks, return for correction, approve and authorize publication.
- **Teacher:** access assigned classes/subjects, enter/import marks, save drafts and submit for review.
- **Parent/guardian:** access only verified linked children; switch between multiple children on one account.
- **Student:** access own permitted profile and published academic records only.
- **Platform support:** limited operational access; no blanket access to school records.

Permissions must be enforced on the server and database, not merely by hiding interface controls.

## 4. Core workflow
1. Admin configures school profile, session, terms, levels, classes, arms, subjects, assessment templates and grading scheme.
2. Admin registers students, creates enrolments, adds staff, assigns teachers and invites parents.
3. Teacher enters scores manually or imports a spreadsheet.
4. System validates all rows and calculates results from the active configuration snapshot.
5. Teacher submits a result sheet.
6. Authorized school leader reviews, approves or requests changes with a reason.
7. Authorized user publishes approved results.
8. Parent/student sees published results and downloads a PDF report card.
9. System records sensitive changes and state transitions in an audit trail.

## 5. Academic setup
School-level settings include:
- Academic sessions with start/end dates and status.
- Terms with school-defined names, sequence and dates.
- Levels, classes and arms.
- Subjects and subject-to-class associations.
- Staff and teacher assignments.
- Configurable assessment templates and grading schemes.

Student class history must be preserved through session-specific enrolments; never overwrite the learner's previous class.

## 6. Assessment and grading
Each school configures component names (e.g. assignments, tests, practicals, examination), maximum scores, required/optional status, weights or aggregation rules, grade boundaries, labels, remarks, rounding precision and optional class-position policy.

Rules:
- Reject negative scores and scores above the configured maximum.
- Distinguish a numeric zero from missing, absent and exempt.
- Missing values must not silently become zero.
- Define how incomplete sheets are handled before calculation/publication.
- Version grading and assessment configuration. Historical published results must not change when a school edits its current scheme.
- Class position/ranking is optional and must follow an explicit school policy.

## 7. Score entry and spreadsheet import
Teachers use a class/subject grid with visible maximums and clear validation messages. Drafts can be saved. Spreadsheet imports must use a documented template, validate student identifiers, class membership, teacher assignment, subject, component and score range, and provide a row-level preview before explicit commit. Unknown students, duplicate rows and invalid values must be reported. Commit imports transactionally; never silently partially import.

## 8. Result lifecycle
Recommended states: `draft → submitted → under_review → approved → published`; reviewers may return a sheet as `changes_requested`. State transitions must be explicit and tested.
- Submitted sheets are locked from ordinary editing during review.
- Teachers cannot approve or publish solely by virtue of score-entry access.
- Publication is separate from approval.
- Published versions are immutable to ordinary users.
- Corrections require an authorized reopen/correction workflow, reason, new version and audit record.

## 9. Report cards
Generate PDFs from the approved published snapshot, not from mutable current settings. Configurable content may include school identity, session/term, student/class/arm, subject components, totals, grades, remarks, attendance summary (when available), overall comment, authorized sign-off and verification code. PDFs should be readable on Android phones and printable on A4.

## 10. Parent/student access
Parent-child links must be verified through an authorized school process or secure invitation. A child's name alone is not proof of relationship. Parents see only linked children. Students see only their own permitted records. Unpublished results remain hidden. Account recovery must use verified channels.

## 11. Communication
MVP: school announcements, class/audience-scoped circulars, in-app notifications and configurable email notifications. Notification failure must not change academic data or publication state. Avoid exposing marks or sensitive child information in email subjects/previews.

## 12. Non-functional requirements
Mobile-first, accessible forms and tables; secure transport; server-side authorization; database constraints for critical invariants; tested backup/restore; safe error handling; operational monitoring; school data export/offboarding; minimal data collection; clear privacy notice and support process.

## 13. MVP acceptance criteria
- Admin configures school, session, terms, classes, arms, subjects and grading.
- Student enrolment history and teacher assignments are maintained.
- Teachers can enter only assigned classes/subjects.
- Invalid score bounds are rejected; missing is distinct from zero.
- Spreadsheet preview catches invalid rows before transactional commit.
- Calculations match school-approved test cases.
- Teachers submit; authorized leaders review and approve; authorized users publish.
- Parents see verified linked children only; students see themselves only.
- PDF report cards are generated from immutable published snapshots.
- Audit history records sensitive changes and workflow transitions.
- Published results cannot be silently edited.

## 14. Pilot non-goals
Fees/payment processing, payroll, inventory, transport, library, biometric attendance, timetable optimization, e-learning/video, native apps and advanced predictive analytics are deferred.
