# ClassBridge — School Authorization Policy

Status: Initial application policy; confirm with the pilot school before enabling production routes.

## Trust boundary

Authentication identifies a global user. It does not grant access to a school.

For each protected request, the Worker must:
1. Validate the server-managed session and derive the authenticated profile ID.
2. Read the selected school ID from a validated route/context, not from a trusted client role claim.
3. Query D1 for that profile's membership in that school.
4. Require membership status `active`.
5. Resolve permissions from the server-owned role policy in `authorization.mjs`.
6. Apply resource-level checks before returning student, class, score or result data.
7. Record sensitive changes in the school-scoped audit log.

Never accept `profile_id`, `membership_id`, `role` or permission arrays from the browser as proof of authorization. The membership rows passed to `resolveSchoolAccess` must come from a server-side D1 query constrained by the authenticated profile and requested school.

## Initial permission matrix

| Capability | School admin | Principal | Head teacher | Teacher | Parent | Student | Limited support |
|---|---:|---:|---:|---:|---:|---:|---:|
| Read school basics | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Manage memberships | Yes | No | No | No | No | No | No |
| Manage academic setup | Yes | Yes | No | No | No | No | No |
| Manage students | Yes | Yes | No | No | No | No | No |
| Manage staff | Yes | No | No | No | No | No | No |
| Enter scores | Yes | No | No | Yes* | No | No | No |
| Submit results | Yes | No | No | Yes* | No | No | No |
| Review results | Yes | Yes | Yes | No | No | No | No |
| Approve results | Yes | Yes | No | No | No | No | No |
| Publish results | Yes | No | No | No | No | No | No |
| Read audit history | Yes | Yes | No | No | No | No | No |
| Manage parent links | Yes | Yes | No | No | No | No | No |

`* ` Teacher score entry and submission are further limited to assigned classes, subjects, academic sessions and editable result-sheet states.

## Resource-level restrictions

The role matrix is necessary but not sufficient:
- Teachers may only access assigned class/subject/session records. A class-level assignment with a null arm covers all arms; an arm-specific assignment covers only that arm.
- Parents may only access students connected through a verified, active parent-student link, and may read published results only.
- Students may only access their own permitted records. Student self-access remains disabled until an explicit school-scoped profile-to-student identity link is modeled, verified and enforced; a student role membership alone is not enough.
- Parent/student result access is limited to published versions unless the school explicitly approves another disclosure workflow.
- A school ID in a URL or request body never overrides the membership check.
- Support access is not a platform superuser role. Any exceptional support process must be separately authenticated, time-limited, approved, audited and scoped.

## Separation of duties

The initial defaults separate teacher entry, leadership review/approval and administrator publication. The school administrator retains the ability to complete the workflow for operational continuity. The pilot school must approve this arrangement; later configuration may require a different approver/publisher separation.

## Implementation status

- `authorization.mjs` contains dependency-free, fail-closed permission primitives.
- `school-onboarding.mjs` implements first-school creation from a server-derived Better Auth user with `emailVerified === true`. It rejects browser-supplied authority fields and batches profile/identity-link creation (when needed), school, active `school_admin` membership and `school.created` audit event.
- `resource-authorization.mjs` adds D1-row-backed teacher assignment and parent-child published-result scope guards. The Worker must load assignment/link rows from D1 before calling these helpers; never accept them from the browser.
- `auth-context.mjs` resolves Better Auth sessions to application profiles through `auth_identity_links`, then checks the selected school's active membership and school status.
- `result-workflow.mjs` loads active memberships from D1, checks score-entry permission and teacher assignment scope, validates enrolled learners and template components, and commits bounded score batches with result-event and audit-log records in one D1 batch.
- The school-context, school-read, membership-read and school-update handlers are wired into `worker.js`. They resolve the server session, enforce exact-school active membership and role permissions, validate requests and audit updates.
- Student roster and record routes are now wired behind the existing fail-closed authentication and email-delivery gates, with school-scoped authorization and isolated Worker-bound D1 integration coverage. Staff, academic, attendance and results resource routes remain separate milestones.

## School API release gates

The school routes remain fail-closed and unreachable to production callers until the independent authentication and email-delivery switches are explicitly enabled and correctly configured. Those switches remain off.

The school API has unit and isolated Worker-bound D1 integration coverage for onboarding, school context/read, membership permissions, cross-school and suspended-school denial, missing-session rejection, settings updates and persisted audit logging.

The following remain separate release gates:
- Independent review and pilot-school approval of the authorization policy.
- Staff, academic, attendance, assessment and result route implementation and tenant-isolation testing.
- The third independently verified backup.
- A separately approved production release, including environment review and deployment planning.

No production deployment, remote/production D1 migration or write, secret change, or auth/email feature-flag change is part of this implementation milestone.


## Student API implementation status

- `student-api.mjs` implements school-scoped student roster and individual-record routes: bounded pagination, search/status/enrolment filters, create, and update.
- Every request resolves the authenticated Better Auth session to an active membership in the exact school. Permissions are server-derived; browser-supplied roles, profile IDs, membership IDs and school ownership are rejected.
- Teachers can read only assigned class/session rosters and currently enrolled students; parent/student roles cannot use the general directory. Parent access remains a separate verified-link workflow.
- Student creation can include a same-school enrolment in an active/planned session and active class/arm. Admission number and school ownership are immutable on update; there is no hard-delete route.
- Mutations require an approved HTTPS Origin, enforce a 16 KiB streamed JSON body limit, and batch field-name-only audit records with data writes.
- Unit tests and isolated Worker-bound D1 integration cover create, roster/detail reads, forged-authority rejection, update and persisted audit evidence. Production auth/email gates remain off.


## Authenticated school discovery

- `GET /api/me/schools` derives the caller from Better Auth's server-managed session, joins through `auth_identity_links`, and returns only active school memberships for active schools.
- Roles and school IDs are loaded from D1, never supplied by the browser. Results are paginated with a maximum page size of 100.
- The endpoint is routed behind the same independent authentication and email-delivery release switches as the school and student APIs. Both remain off pending separate release approval.
