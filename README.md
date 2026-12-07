# ClassBridge

**School management and academic reporting for Nigerian schools.**

ClassBridge is a responsive, role-based school portal connecting administrators, school leaders, teachers, parents/guardians and students through one secure academic information system.

## Product direction
- **Audience:** Nursery, primary, junior secondary and senior secondary schools.
- **Launch:** One pilot school first; architected for multi-school SaaS later.
- **Core experience:** Responsive Progressive Web App (PWA).
- **Working name:** ClassBridge.
- **Repository rule:** Keep all tracked project files in this root. **No subfolders.**

## Core workflow
1. Admin configures school, session, terms, classes, arms, subjects, assessment components and grading rules.
2. Admin registers students and staff, links parent accounts and assigns teachers.
3. Teachers enter scores manually or import a validated spreadsheet.
4. ClassBridge validates scores and calculates totals, grades and remarks using the school's configuration.
5. Teachers submit result sheets; authorized school leaders review and approve them.
6. Approved results are published as immutable versions.
7. Parents and students view only their permitted published records and download PDF report cards.
8. Important changes and workflow transitions are recorded in an audit trail.

## Roles
- **School administrator:** configuration, enrolment, staff, assignments and access management.
- **Principal/head teacher:** review, approval and publication authority as granted.
- **Teacher:** assigned class/subject score entry and submission.
- **Parent/guardian:** access to verified linked children; one account can link multiple children.
- **Student:** access to own permitted records.
- **Limited platform support:** operational support under least privilege; no automatic unrestricted academic access.

## MVP modules
Authentication and role-based access; school/academic setup; student and staff profiles; class/arm/subject management; teacher assignments; configurable assessment and grading; manual and spreadsheet score entry; result calculation and approval; PDF report cards; parent and student portals; announcements and notifications; historical records; audit logs. Attendance-ready data structures are planned.

## Implemented infrastructure foundation
- **API:** Cloudflare Worker `classbridge-api`.
- **Pilot database:** dedicated Cloudflare D1 database `classbridge-db` (SQLite).
- **Private backup storage:** dedicated Cloudflare R2 bucket `classbridge-backups`.
- **Frontend:** Initial responsive PWA shell is committed. The student register now has synthetic records, search, class/status filters and a validated registration dialog. The Classes & Subjects workspace includes Nursery/Primary/JSS/SSS class-arm setup, a subject catalogue, and academic-session-specific class-subject assignments. These are in-memory demo data only. This remains an interim UI foundation, not the production React + TypeScript application; frontend framework migration follows the authenticated API foundation.
- **Authentication:** Better Auth 1.7.29 is pinned as a runtime dependency with a committed lockfile. Wrangler 4.171.0 and the package-managed Worker dry-run build are also pinned. The D1 compatibility spike is in progress; no Better Auth import, login route, active session flow or live email is enabled yet.
- **Google Drive:** deferred. R2 is the first backup destination. Encrypted backup and isolated restore tooling is committed; a durable archive and successful restore still need to be completed.

D1 is the initial pilot database, not an unconditional forever choice. Review its single-writer/concurrency and per-database storage limits against pilot usage; preserve portability so a move to managed PostgreSQL remains possible.

## Non-negotiable integrity rules
- No score below zero or above its configured maximum.
- Missing, absent, exempt and zero are distinct states; missing is never silently treated as zero.
- Calculation rules are school-configurable and versioned/snapshotted.
- Submission, approval and publication are separate actions.
- Published results cannot be silently edited; corrections require authorization, reason, versioning and audit.
- Every request is authorized server-side and scoped to the correct school. The authorization primitives fail closed unless the authenticated profile has an active membership in the selected school.
- Parent-child relationships are verified, never inferred from a name alone.

## Root-level project documents
- [Product requirements](PRODUCT_SPEC.md)
- [Logical database schema](DATABASE_SCHEMA.md)
- [Feature catalogue](FEATURES.md)
- [Delivery roadmap](ROADMAP.md)
- [Security and privacy baseline](SECURITY.md)
- [Authentication decision](AUTH_DECISION.md)
- [Authentication compatibility spike](AUTH_SPIKE.md)
- [Request-scoped Better Auth D1 factory](auth.mjs)
- [Better Auth factory configuration tests](auth.test.mjs)
- [School authorization policy](AUTHORIZATION_POLICY.md)
- [Initial D1 migration](0001_initial.sql)
- [Assessment and results migration](0002_assessments_and_results.sql)
- [Result integrity guards migration](0003_result_integrity_guards.sql)
- [Published-result version guard migration](0004_publication_version_guard.sql)
- [Score edit-stage guard migration](0005_score_edit_stage_guard.sql)
- [Auth identity link migration](0006_auth_identity_links.sql)
- [School invitations migration](0007_school_invitations.sql)
- [Invitation acceptance claim/rollback migration](0008_invitation_acceptance_guard.sql)
- [Worker entry point](worker.js)
- [Wrangler configuration](wrangler.toml)
- [Architecture decisions](ARCHITECTURE.md)
- [Deployment and database operations](OPERATIONS.md)
- [D1 backup and restore runbook](BACKUP_RUNBOOK.md)
- [Encrypted D1 backup and isolated restore CLI](backup.mjs)
- [Backup cryptography and restore-safety tests](backup.test.mjs)
- [GitHub Actions CI workflow](.github/workflows/ci.yml) — runs the locked install, complete tests and secret scan on pushes and pull requests.
- [Dependency-free secret scanner](secret-scan.mjs)
- [Worker security smoke tests](worker.test.mjs)
- [Publication guard tests](publication-guard.test.mjs)
- [Full migration-chain tests](migration-chain.test.mjs)
- [Score edit-stage regression tests](score-edit-stage.test.mjs)
- [Student management UI regression tests](student-management.test.mjs)
- [Classes and subjects UI regression tests](classes-subjects.test.mjs)
- [Frontend shell smoke tests](frontend.test.mjs)
- [Server-side school authorization primitives](authorization.mjs)
- [School authorization regression tests](authorization.test.mjs)
- [Teacher and parent resource authorization guards](resource-authorization.mjs)
- [Teacher and parent resource authorization tests](resource-authorization.test.mjs)

## Definition of pilot success
A pilot school can configure its academic structure, register learners, assign teachers, enter and validate marks, review and publish results, and give parents/students accurate downloadable report cards—with no unauthorized access or unexplained score changes.

## Current non-goals
Fees/payments, payroll, transport, library, timetable optimization, biometric attendance, video learning and native mobile apps are deferred until the core academic workflow is proven.

## Repository conventions
- Keep files at the repository root; do not create `src/`, `docs/`, `public/`, `database/` or other subfolders.
- Keep secrets, credentials, real student data and production exports out of Git. GitHub Actions runs `npm run test:all` on pushes and pull requests; run it locally before each release; scan the generated frontend build separately with `npm run security:scan -- dist`.
- Use synthetic data for development and demos.
- Update the relevant root-level specification before changing grading, result workflow, access or tenancy behavior.

## Frontend preview progress
The dependency-free responsive shell now includes a synthetic student register, a Classes & Subjects workspace (Nursery/Primary/JSS/SSS levels, class arms, subject catalogue and session-scoped assignments), and a Staff Management workspace. Staff profiles distinguish teaching and non-teaching roles; teaching profiles can be assigned a class and subject. The preview supports search and filters and validates duplicate employee numbers and email addresses. **All preview records are in-memory only and are not persisted to D1 or a live school account.**
- [Student management UI regression tests](student-management.test.mjs)
- [Classes and subjects UI regression tests](classes-subjects.test.mjs)
- [Staff management UI regression tests](staff-management.test.mjs)


### Attendance Management preview
The Attendance workspace provides a daily class register, class/date selection, Present/Absent/Late/Excused statuses, a mark-all-present shortcut, attendance totals, and per-learner/date upsert behavior to avoid duplicate entries. It requires every active learner in the selected class to be marked before saving. The current preview stores records in memory only; it does not write to D1 or a live school account.
- [Attendance management UI regression tests](attendance-management.test.mjs)


### Assessment Management preview
The Assessment workspace configures components within an academic session, term, class and subject. It supports continuous assessments, tests, projects, practicals and examinations; validates whole-number maximum scores, duplicate component names within a scope and a 100-mark aggregate ceiling; and displays configured and unallocated marks. Sample configurations are illustrative, not school-approved grading policy. The preview is in-memory only and does not persist to D1 or a live school account. Grading bands and calculation policies still require explicit approval from the pilot school.
- [Assessment management UI regression tests](assessment-management.test.mjs)


### Results & Score Entry preview
The Results workspace builds a draft score sheet from the selected session, term, class and subject assessment components. Each learner/component cell distinguishes Missing, Scored, Absent and Exempt; numeric scores must be between zero and the component maximum. Incomplete drafts can be saved but are clearly flagged and cannot be treated as ready for submission. Drafts are keyed by scope and held in browser memory only. There is no D1 write, score submission, approval or publication in this preview.
- [Results and score-entry UI regression tests](results-score-entry.test.mjs)


### Report-card calculation preview
The Reports workspace calculates subject totals, percentages, grade bands and remarks from saved score drafts. Grade boundaries are editable in the current browser session and are illustrative, not school-approved. Missing scores always block calculation. Absent and exempt components remain incomplete unless an explicit exclusion policy is selected, in which case those components are removed from the denominator. Term totals appear only when all included subjects are complete. Positions, promotion decisions, official publication and PDF generation are not implemented. The preview is in-memory only and uses the browser print dialog.
- [Report-card calculation engine tests](report-card-engine.test.mjs)
