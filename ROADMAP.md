# ClassBridge — Delivery Roadmap

This roadmap is outcome-based. Set dates after confirming the pilot school, data volume and operational constraints.

## Phase 0 — Discovery and pilot agreement
- Select one pilot school and decision-maker.
- Confirm school levels, class/arm naming and term structure.
- Obtain actual assessment components, grade boundaries and sample report-card layout.
- Map current score entry, checking, approval and publication process.
- Identify roles and parent/student verification process.
- Agree privacy, consent, retention, support and data migration arrangements.
**Exit:** school-approved workflow, grading examples and pilot acceptance criteria.

## Phase 1 — Secure foundation
- [x] Create dedicated Cloudflare D1 database `classbridge-db`.
- [x] Apply initial multi-tenant school, identity, academic structure, enrolment, staff, parent-link and audit schema.
- [x] Create dedicated R2 bucket `classbridge-backups`.
- [x] Bind the dedicated D1 database and R2 bucket to `classbridge-api`.
- [ ] Verify the deployed `/health` endpoint from an external client.
- [x] Commit initial responsive portal shell with dashboard, mobile navigation, MVP module previews, PWA manifest and service-worker cache (dependency-free foundation; not yet the production React/TypeScript app).
- [x] Implement student register preview with synthetic records, name/admission/class search, class and status filters, responsive table, accessible registration dialog, required-field checks and duplicate admission-number validation. New records remain in-memory only; no D1 writes.
- [x] Implement Classes & Subjects preview: Nursery/Primary/JSS/SSS levels, class/arm directory, capacity fields, subject catalogue with codes and level applicability, and class-subject assignments scoped to academic session. Changes remain in-memory only; no D1 writes.
- [ ] Migrate the validated shell, student register and academic structure screens into React + TypeScript once npm registry access permits a genuine dependency lockfile; add component, routing and build checks.
- [ ] Connect student list and registration to authenticated, school-scoped Worker endpoints after Better Auth and resource-level authorization are integrated.
- [x] Record authentication architecture decision: Better Auth with native D1 integration is the selected implementation candidate.
- [x] Document the Better Auth/D1 compatibility spike, migration boundary and security test matrix in `AUTH_SPIKE.md`.
- [x] Add a minimal root package manifest and lockfile for dependency-free security checks.
- [x] Add a dependency-free secret scanner with self-tests and fail-closed explicit scan targets.
- [x] Add Node built-in Worker route/security smoke tests and frontend shell smoke tests for health, method rejection, unknown routes, error redaction, bodyless `HEAD` responses, security headers, accessible shell navigation, module coverage and PWA shell configuration (full hosted CI suite; latest backup-safety and integration-runner CI run passed on 2026-12-05 (141 tests, 0 failures)).
- [x] Add GitHub Actions CI for pushes and pull requests: Node 22, locked dependency install, full test suite and secret scan. Hosted CI is active; latest staff-assignment and resource-scope run passed on 2026-12-05 (141 tests, 0 failures).
- [x] Identify Wrangler 4.171.0 as the stable npm release observed on 2026-12-05; registry installation and lockfile generation remain blocked by npm DNS resolution (`EAI_AGAIN`).
- [x] Add a database migration test suite using Node's built-in SQLite module; the complete eight-migration chain, migration markers, foreign-key integrity, publication triggers, score edit-stage triggers and invitation claim constraints are covered in CI.
- [x] Add migrations 0004–0008 for publication-version integrity, score edit-stage guards, auth identity mapping, school invitations and guarded one-time invitation acceptance.
- [x] Add migration `0005_score_edit_stage_guard.sql` to permit score insert/update/delete only in draft, changes-requested and reopened stages; regression tests cover all editable and locked stages.
- [ ] Review and apply pending migrations 0004–0008 to the dedicated D1 database only after the durable backup, isolated restore and relevant integration-test gates pass.
- [ ] Add a package-managed Wrangler build/deploy pipeline with a verified lockfile; current Worker has no Wrangler package and must not import Better Auth until bundling is verified.
- [ ] Implement and run Better Auth + Worker + D1 compatibility spike, including batch rollback, timeout/retry and failure behavior.
- [ ] Select transactional email provider and verify sending domain before live verification/reset emails.
- [x] Add dependency-free server-side authorization primitives: resolve active school membership from authenticated profile + selected school, then enforce role permissions; deny unknown roles and inactive/cross-school memberships.
- [x] Add regression tests for tenant isolation and role separation (teacher entry/submission, principal review/approval, school-admin publication, parent/student restrictions).
- [x] Add a dependency-free authenticated school-context adapter that validates the Better Auth session, resolves Better Auth user IDs through an explicit application-profile identity link, then checks active school membership; tests cover unlinked identities, cross-school access and fail-closed errors. Not wired to Worker routes.
- [x] Add migration 0006 for a unique one-to-one Better Auth user-to-profile link, and extend the SQLite migration-chain tests to verify uniqueness and profile foreign-key integrity. Migration is committed but not applied remotely.
- [x] Add migration 0007 for hashed, one-time school invitations, membership/school scope constraints, immutable invitation identity fields, non-deletion and one-pending-invitation-per-membership enforcement. Migration is committed but not applied remotely.
- [x] Add migration 0008 with a unique per-invitation acceptance claim and CHECK-backed rollback sentinel. Migration is committed but not applied remotely.
- [x] Implement an isolated invitation acceptance service that requires a verified session email, validates the token and school/membership state, claims each invitation exactly once, rejects existing identity mappings, and batches identity link, membership activation and audit write. SQLite-backed tests cover commit and forced rollback; live isolated Cloudflare D1 API batch tests confirm rollback and one-winner concurrency. Worker-binding integration remains outstanding.
- [x] Add isolated D1 invitation creation/revocation services with permission checks, existing invited-membership checks, profile-email matching, hash-only persistence and audit writes. Mock-adapter tests cover the service; no Worker routes, email delivery or acceptance flow are enabled.
- [ ] Integrate authorization primitives with the authenticated Worker request context after Better Auth packaging and session validation are complete.
- [x] Verify the invitation acceptance SQL batch against a real isolated Cloudflare D1 database: forced CHECK failure rolls back prior writes; two concurrent acceptances produce one winner and one claim/identity/audit record. Evidence: `D1_INTEGRATION_RESULTS.md`.
- [ ] Repeat the transaction/concurrency test through the exact Worker `env.DB.batch()` binding and request/session runtime after the package-managed Worker build is available; only then expose authenticated Worker routes.
- [x] Add fail-closed resource-scope helpers and tests for teacher assignments (school/session/class/arm/subject) and verified parent-child published-result access.
- [ ] Wire resource-scope helpers into authenticated Worker routes after Better Auth/session validation; each assignment and parent link must be loaded from D1 on the server.
- [ ] Model a verified, school-scoped profile-to-student identity link before enabling student self-service records.
- Implement authentication, profiles, school and membership model.
- Add migrations, synthetic seed data, automated tests and audit infrastructure.
- [x] Document the D1 backup/restore runbook and verify the dedicated R2 bucket is currently empty; the completed export could not be retrieved from this restricted execution environment.
- [x] Implement dependency-free AES-256-GCM D1 backup tooling with R2 upload, read-back checksum/decryption verification, manifest and isolated restore safeguards.
- [x] Add a manual GitHub Actions encrypted-backup workflow using exact Wrangler 4.171.0, with secrets supplied only through GitHub Actions repository secrets; workflow intentionally remains manual until the first restore is proven.
- [ ] Add the backup key and least-privilege Cloudflare token as GitHub Actions secrets, run the manual backup, verify both R2 objects and pass an isolated restore test.
- [ ] Prove the invitation acceptance service through the exact Worker D1 binding, authenticated session and request route; the API-level D1 batch test is already complete.
- [ ] Configure production secrets, backups and restoration process.
- [ ] Run secret scans against the actual production frontend bundle and source maps after frontend implementation.
**Exit:** test users can sign in and only access authorized school-scoped data.

## Phase 2 — Academic setup and records
- School profile, sessions and terms.
- [x] Build a synthetic frontend preview for levels, classes, arms, subjects and session-scoped class-subject mappings (not persisted).
- [x] Build a synthetic student register preview with search, filters and registration validation (not persisted).
- [x] Build a synthetic staff directory preview with teaching/non-teaching roles, profile fields, search/filters, and class/subject assignment controls (not persisted).
- [x] Build a synthetic daily attendance register preview with class/date selection, Present/Absent/Late/Excused statuses, completeness validation, summary counts and duplicate-safe per-learner/date upserts (not persisted).
- [x] Build a synthetic Assessment Management preview with session/term/class/subject scoping, configurable component types and maximum scores, duplicate-name validation, 100-mark aggregate guard and responsive summary (not persisted; grading policy remains school-approved configuration).
- [ ] Implement authenticated D1-backed class, subject and assignment endpoints.
- [ ] Implement authenticated D1-backed student profiles and session enrolments.
- [ ] Implement authenticated D1-backed staff profiles and teacher assignments.
- [ ] Implement authenticated D1-backed attendance records, audit events and reporting.
- Parent invitations and verified parent-child links.
**Exit:** sample school structure and synthetic learners are configured safely.

## Phase 3 — Assessment and result engine
- [x] Create D1 tables for grading schemes, grade bands, assessment templates/components, result sheets, scores, summaries, immutable publication versions and append-only result events.
- [ ] Obtain pilot-school-approved grading bands, pass marks, component weights and calculation examples; the current UI preview uses illustrative components only.
- [x] Add database guards for class/session/template scope, score maximums, student enrolment, result status transitions, append-only events and immutable published snapshots.
- [x] Require a matching immutable publication version before a result sheet can enter the published state (migration 0004; local SQLite tests pass).
- [x] Lock score writes after submission and approval; score insert/update/delete are allowed only in draft, changes_requested or reopened states (migration 0005; regression tests added).
- [x] Build a synthetic Results & Score Entry preview with session/term/class/subject scope, assessment-driven score grid, Missing/Scored/Absent/Exempt states, component maximum validation and scope-keyed in-memory drafts (not persisted; no submission or approval).
- [x] Build an isolated D1 score-write service with server-loaded membership, role permission, teacher assignment, enrolment/component validation, editable-stage enforcement and atomic score + audit writes (not connected to Worker routes until auth is integrated).
- [ ] Wire score writes to authenticated Worker routes after Better Auth/session validation and backup restore gates pass.
- [ ] Add spreadsheet template, validation preview and transactional import.
- [x] Build a dependency-free deterministic calculation engine with editable illustrative grade bands, explicit absent/exempt treatment, completeness guards and unit/boundary tests (preview only).
- [ ] Validate calculations against pilot-school-approved golden examples and implement the authoritative server-side calculation service.
- [ ] Implement teacher submission workflow and reviewer queue.
**Exit:** calculations match pilot-approved golden test cases.

## Phase 4 — Review, publication and reports
- Review queue and request-changes workflow.
- Separate approval and publication permissions.
- Immutable published snapshots and controlled correction/versioning.
- PDF report-card generation.
- Parent and student portals.
- Complete audit history for lifecycle transitions.
**Exit:** end-to-end role-based test from teacher entry to parent PDF download passes.

## Phase 5 — Controlled pilot
- Import pilot data through a reviewed process.
- Train administrators, teachers and approvers.
- Run in parallel with existing school process for at least one reporting cycle.
- Reconcile marks, calculations and report cards.
- Monitor errors, support requests and performance.
- Test backup restoration and review privacy/security controls.
**Exit:** school signs off accuracy, usability, access controls and operational readiness.

## Phase 6 — Multi-school SaaS readiness
- Independent tenant isolation review and automated tests.
- School onboarding, configuration and offboarding.
- Tenant-level export and support tooling with least privilege.
- Per-school branding and usage monitoring.
- Subscription/billing design only if commercially required.
**Exit:** second-school onboarding test and tenant security review pass.

## Later extensions
Attendance, timetable, fees and payment reconciliation, parent-teacher messaging, SMS/WhatsApp notifications, performance analytics, QR report verification and native mobile apps only where PWA limitations justify them.

## Release gates
Do not launch the pilot until role/tenant isolation, parent-child access, score boundary/missing-value tests, spreadsheet transaction safety, approval/publication separation, published-result immutability, PDF accuracy, backup restoration and school privacy arrangements are verified.


## Frontend implementation notes
The current vanilla JavaScript shell is an interim preview, not the final React + TypeScript application. Student, academic-structure, staff, attendance, assessment and results workflows use synthetic in-memory records only. Do not treat the preview as production data entry. React + TypeScript migration, authenticated API integration, school-scoped authorization, persistence and browser-level QA remain open.


### Report-card calculation preview
- [x] Add a Reports workspace that reads saved score drafts by session, term, class and subject and calculates subject totals, percentages, grades and remarks.
- [x] Make grade bands editable and require explicit absent/exempt exclusion policy; missing scores always block calculation.
- [x] Add term summaries only when every included subject is complete; no positions or promotion decisions are assigned.
- [x] Add browser print preview; official PDF generation and publication remain outstanding.
- [ ] Obtain pilot-school-approved grade bands, remarks, absence/exemption treatment and golden examples.
