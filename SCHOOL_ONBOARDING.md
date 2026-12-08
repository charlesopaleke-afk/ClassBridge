# ClassBridge — School Onboarding Contract

Status: implemented and tested against isolated local D1. Protected school routes are wired in the Worker but remain unreachable while the authentication and email-delivery release switches are off.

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

## Implemented protected school API

The following routes are wired into `worker.js`:
- `POST /api/schools` — creates a school and its first active `school_admin` membership from the verified server-side Better Auth session.
- `GET /api/schools/:schoolId/context` — returns the caller's server-resolved membership role and permissions.
- `GET /api/schools/:schoolId` — reads the selected active school; requires `school:read`.
- `GET /api/schools/:schoolId/memberships` — returns up to 100 school memberships with basic profile details; requires `memberships:read`.
- `PATCH /api/schools/:schoolId` — updates only school name, address, contact email or contact phone; requires `school:manage`. Only `school_admin` currently has this permission.

Every endpoint resolves the Better Auth cookie session to an application profile through `auth_identity_links` and checks an active membership for the exact school. The URL school ID is a selector, not proof of authorization.

Mutations require an allowed HTTPS Origin, reject unknown/authority fields, cap JSON request bodies at 16 KiB, and write a school-scoped audit record in the same D1 batch as the change. Audit metadata records changed field names, not submitted values. School status and slug cannot be changed through the settings route.

## Release boundary — not production-enabled

- The authentication route requires `CLASSBRIDGE_AUTH_ENABLED=true`.
- Protected school APIs additionally require `CLASSBRIDGE_EMAIL_DELIVERY_ENABLED=true` and valid Resend configuration.
- These switches remain off; the routes therefore fail closed and are not usable by production callers.
- Unit tests and isolated Worker-bound D1 integration tests cover onboarding, school API authorization, cross-school denial, inactive/suspended membership denial, settings updates and persisted audit evidence.
- Test-only endpoints exist only in `auth-d1-test-worker.mjs`; they are not part of `worker.js`.
- No production deployment, remote/production D1 migration or write, secret change, or feature-flag change is part of this milestone.

Staff, attendance, academics, assessment and results APIs remain separate future implementation milestones. Each needs its own resource-level authorization and tenant-isolation tests before release.


## Student management API (implemented; release-gated)

The Worker now routes these school-scoped endpoints through `student-api.mjs`:
- `GET /api/schools/:schoolId/students` — paginated roster (maximum 100), with optional status/search and session/class/arm filters.
- `GET /api/schools/:schoolId/students/:studentId` — reads one student; teacher access is checked against the student's current enrolment and assignment.
- `POST /api/schools/:schoolId/students` — creates a student and can optionally enrol them in an active/planned same-school session and active class/arm.
- `PATCH /api/schools/:schoolId/students/:studentId` — updates permitted personal fields and lifecycle status. Admission number and school ownership are immutable; no hard-delete route exists.

School admin/principal roles can manage student records; school admin, principal and head teacher roles can read them. Teachers are limited to assigned class/session rosters. Parent/student roles are denied the general directory. Mutations require an approved HTTPS Origin, cap JSON bodies at 16 KiB, and write field-name-only audit metadata in the same D1 batch as the change.

These routes remain unreachable until the independent authentication and email-delivery release switches and valid Resend configuration are explicitly enabled. No production deployment or remote D1 change is part of this implementation.


## Authenticated school discovery (implemented; release-gated)

- `GET /api/me/schools` lists the authenticated user's active school memberships.
- The user identity is taken only from the Better Auth server-side session; profile IDs, school IDs and roles are never accepted from the browser for this lookup.
- Results include only active memberships in active schools and expose the role resolved from D1.
- Pagination defaults to 50 records, caps at 100, and reports whether another page exists.
- The route shares the existing authentication and email-delivery release gates. It remains unavailable while either gate is off.
- Unit tests cover session rejection, D1 failure handling, tenant identity derivation, pagination bounds and the release-gate behavior.
