# ClassBridge — School Onboarding Contract

Status: service implemented and tested against isolated local D1; not exposed by the production Worker.

## Initial school creation

The onboarding service accepts only:
- `name` — required, 2–160 characters.
- `slug` — required, 3–64 lowercase URL-safe characters separated by single hyphens.
- `address` — optional, up to 300 characters.
- `contactEmail` — optional, valid email up to 254 characters; defaults to the verified account email.
- `contactPhone` — optional, 7–32 characters from a restricted phone-number character set.

The authenticated identity must come from Better Auth's server-side `auth.api.getSession()` result. The user must have a non-empty ID, valid email, display name, and `emailVerified === true`.

The browser cannot select the profile ID, membership ID, or initial role. The service assigns `school_admin` and `active` on the server.

## Atomic writes

One D1 batch creates:
1. An application profile and `auth_identity_links` row if the verified account is not already linked.
2. The school, using the `Africa/Lagos` timezone and active status.
3. The initial active `school_admin` membership.
4. A school-scoped `school.created` audit event.

If any statement fails, the D1 batch must roll back. Unique conflicts return a generic 409 response; database details are not returned.

## Current release boundary

- The service is covered by unit tests and the isolated Worker-bound D1 integration suite.
- The test-only endpoints exist only in `auth-d1-test-worker.mjs`; they are not part of `worker.js`.
- The production Worker does not expose school onboarding or protected school APIs.
- The production authentication and email-delivery switches remain fail-closed.
- Before production Worker wiring, add request-body size enforcement, route-level authentication, school-context resolution, permission checks, tenant-scoped reads/writes, and tests for cross-school and inactive-membership denial.
- No production deployment, remote D1 migration/write, secret change, or feature-flag change is part of this milestone.


## Protected school API

These endpoints are implemented in the Worker but remain unreachable until the existing authentication and email-delivery release switches are explicitly enabled and configured.

- `POST /api/schools` — creates a school and its first active `school_admin` membership from the verified server-side Better Auth session. It rejects browser-supplied identity/role fields and requires an allowed HTTPS Origin.
- `GET /api/schools/:schoolId/context` — returns the caller's server-resolved membership role and permissions for that school.
- `GET /api/schools/:schoolId` — reads the selected active school; requires `school:read`.
- `GET /api/schools/:schoolId/memberships` — returns up to 100 school memberships with basic profile details; requires `memberships:read`.
- `PATCH /api/schools/:schoolId` — updates only school name, address, contact email or contact phone; requires `school:manage` and an allowed HTTPS Origin. Only `school_admin` currently has this permission.

Every endpoint resolves the Better Auth cookie session to an application profile through `auth_identity_links` and checks an active membership for the exact school. The URL school ID is a selector, not proof of authorization.

Updates reject unknown fields, cap JSON request bodies at 16 KiB, and write a school-scoped audit record in the same D1 batch as the change. The API does not accept client-provided profile IDs, membership IDs or roles. School status and slug cannot be changed through the settings route.

These are the first tenant-scoped API routes, not the complete school-management backend. Student, staff, attendance, academics, assessment and results endpoints remain separate future implementation milestones and must use their own resource-level authorization checks.


## Student management API (implementation in review)

Routes are mounted below `/api/schools/:schoolId/students` and remain unreachable until the existing independent auth and email-delivery gates are enabled and configured.

- `GET /api/schools/:schoolId/students` — paginated roster (maximum 100), optional status/search and session/class/arm filters. Teachers must provide a class and session covered by an active D1 teacher assignment.
- `GET /api/schools/:schoolId/students/:studentId` — reads one student; teachers are checked against the student's current enrolment and assignment.
- `POST /api/schools/:schoolId/students` — creates a student and optionally enrols them in an active/planned same-school session and class. The admission number is unique per school.
- `PATCH /api/schools/:schoolId/students/:studentId` — updates name, date of birth or lifecycle status. Admission number and school ownership are immutable through this route. No hard-delete endpoint is provided.

School admin and principal roles can manage student records. School admin, principal and head teacher roles can read them. Teachers can read only assigned class rosters; parent/student roles cannot use the general directory. Parent access must use the separately verified parent-student link workflow. Every mutation batches its audit event with the data write; audit metadata contains field names only. Requests are capped at 16 KiB. This milestone has unit tests and isolated Worker-bound D1 integration coverage for create, roster/detail reads, forged-authority rejection, update and audit persistence. CI run #365 passed the pinned Worker dry-run build, full unit/security suite and isolated D1 integration suite.
