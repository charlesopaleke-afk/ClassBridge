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

## Proposed technology
TypeScript + React/Next.js responsive PWA, Tailwind CSS, PostgreSQL, managed authentication/storage (Supabase is the initial candidate), and Cloudflare for delivery/deployment where appropriate. Validate costs, backups, access control and operational requirements before committing to production architecture.

## Non-negotiable integrity rules
- No score below zero or above its configured maximum.
- Missing, absent, exempt and zero are distinct states; missing is never silently treated as zero.
- Calculation rules are school-configurable and versioned/snapshotted.
- Submission, approval and publication are separate actions.
- Published results cannot be silently edited; corrections require authorization, reason, versioning and audit.
- Every request is authorized server-side and scoped to the correct school.
- Parent-child relationships are verified, never inferred from a name alone.

## Root-level project documents
- [Product requirements](PRODUCT_SPEC.md)
- [Logical database schema](DATABASE_SCHEMA.md)
- [Feature catalogue](FEATURES.md)
- [Delivery roadmap](ROADMAP.md)
- [Security and privacy baseline](SECURITY.md)

## Definition of pilot success
A pilot school can configure its academic structure, register learners, assign teachers, enter and validate marks, review and publish results, and give parents/students accurate downloadable report cards—with no unauthorized access or unexplained score changes.

## Current non-goals
Fees/payments, payroll, transport, library, timetable optimization, biometric attendance, video learning and native mobile apps are deferred until the core academic workflow is proven.

## Repository conventions
- Keep files at the repository root; do not create `src/`, `docs/`, `public/`, `database/` or other subfolders.
- Keep secrets, credentials, real student data and production exports out of Git.
- Use synthetic data for development and demos.
- Update the relevant root-level specification before changing grading, result workflow, access or tenancy behavior.
