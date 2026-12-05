# ClassBridge — Feature Catalogue

Priority: **P0** required for safe pilot; **P1** useful next; **Later** deferred.

## Authentication and access
- **P0:** sign-in/out, secure account recovery, school memberships, server-side role checks, staff/parent invitations, verified parent-child links.
- **P1:** session revocation, privileged-role MFA, access review tools.
- **Later:** enterprise SSO.

## School and academic setup
- **P0:** school profile, sessions, configurable terms, nursery/primary/JSS/SSS levels, classes, arms, subjects, grading schemes and assessment components.
- **P1:** academic calendar view, bulk setup/import tools.

## Student and staff records
- **P0:** student profiles, unique admission numbers per school, session enrolment history, staff profiles, teacher assignments, parent account links, multi-child parent view.
- **P1:** validated bulk student import, transfer/withdrawal workflows.

## Assessment and results
- **P0:** score grid, draft saving, component maximums, missing/absent/exempt states, server validation, spreadsheet template and preview, transactional import, automatic totals/grades/remarks, result submission, review, approval, publication, immutable published versions and controlled corrections.
- **P1:** averages, optional class position, performance summaries, report verification code.

## Portals and communication
- **P0:** administrator, school leader, teacher, parent and student dashboards; PDF report cards from published snapshots; announcements; in-app notifications.
- **P1:** class circulars, email notifications, notification preferences.
- **Later:** SMS/WhatsApp integration subject to consent, provider and cost review.

## Governance and operations
- **P0:** audit trail for score changes, imports, roles, parent links, approvals and publication; backups and tested restoration; school data export process.
- **P1:** activity dashboard, basic attendance, operational reporting.
- **Later:** multi-school self-service onboarding, subscription billing, fees/payments, payroll, timetable, transport, library, native apps and advanced analytics.

## Dashboard expectations
- **Administrator:** session/term, student/staff counts, setup completeness, assignment gaps, result status overview and recent audit events.
- **Principal/head teacher:** review queue, overdue submissions, returned sheets, approved/unpublished sheets and publication history.
- **Teacher:** assigned classes/subjects, score sheets, drafts, returned work, missing-score indicators and deadlines.
- **Parent:** linked children, class details, announcements, published results, report downloads and notifications.
- **Student:** own profile, published results, report downloads and announcements.

## UX requirements
Mobile-first; usable on Android phones, tablets and desktops. Show score maximums beside fields. Distinguish draft/submitted/approved/published states. Provide clear loading, empty, success and error states. Do not use colour alone to communicate status. Tables need a practical narrow-screen alternative. Require explicit confirmation for high-impact actions. Unpublished results must never appear in parent/student views.
