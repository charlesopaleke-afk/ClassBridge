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

`*` Teacher score entry and submission are further limited to assigned classes, subjects, academic sessions and editable result-sheet states.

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
- `school-onboarding.mjs` now implements the isolated first-school creation service: it requires a server-derived Better Auth user with `emailVerified === true`, rejects browser-supplied authority fields, and batches profile/identity-link creation (when needed), school, active `school_admin` membership and `school.created` audit event. The isolated D1 integration suite covers successful creation, duplicate slug, forged authority fields and rollback on an injected audit failure. The service is exposed through `POST /api/schools` only behind the existing independent authentication and email-delivery gates; the route also requires an allowed HTTPS Origin and enforces a 16 KiB streamed request-body limit.
- `resource-authorization.mjs` adds D1-row-backed teacher assignment and parent-child published-result scope guards. Its tests cover cross-school/session/class/arm/subject access, inactive/unverified links and unpublished results. The Worker must load the assignment/link from D1 before calling these helpers; never accept these rows from the browser.
- `authorization.test.mjs` covers active membership matching, cross-school denial, inactive membership denial, unknown roles and core role separation.
- The school-context, school-read, membership-read and school-update primitives are wired into the Worker behind the same fail-closed authentication and email-delivery gates. Resource-specific student, staff, academic and results routes are not yet wired.
- `auth-context.mjs` now passes a real local D1 integration test with Better Auth 1.7.29: the session identity is resolved, mapped through `auth_identity_links`, and checked against the selected school's membership and school status. CI run #320 applies application migrations 0001–0008 and Better Auth's generated schema to one isolated local D1 database; it verifies active membership, cross-school denial, suspended-school denial, invited-membership denial and missing-session rejection.
- `result-workflow.mjs` loads active memberships from D1 for the authenticated profile, checks score-entry permission and teacher assignment scope, validates enrolled learners and template components, and commits a bounded score batch with result-event and audit-log records in one D1 batch.
- The school API is wired in `worker.js` but remains unreachable while the release switches are off. Protected API route coverage includes unit tests and is being exercised against isolated Worker-bound D1. Student/staff/academic/result resource-scope integration, pilot policy approval and the third independently verified backup remain separate release gates.
- Teacher assignment and parent/student data-scope helpers have dependency-free unit coverage, but must be loaded from D1 and exercised end-to-end before protected routes are enabled.


## School API route milestone

- `school-api.mjs` now implements authenticated school context, school read, membership directory read, and school settings update handlers.
- Every route resolves the Better Auth session to an application profile through `auth_identity_links`, then loads an active membership for the exact school ID from D1.
- School updates require the new `school:manage` permission, assigned only to `school_admin`; membership directory reads require `memberships:read`.
- School settings updates accept only name, address, contact email and contact phone. The route rejects authority fields, status/slug changes, untrusted origins, non-JSON bodies, malformed values and bodies over 16 KiB.
- Update and audit statements are submitted as one D1 batch; audit metadata records changed field names, not submitted values.
- Production Worker routing remains fail-closed behind the existing independent auth and email-delivery switches. Those switches remain off until an explicit release decision and environment review.
- This milestone does not enable student, staff, academic, attendance, score or result APIs. Those require their own resource-specific authorization and tenant-isolation tests.


## Student API implementation status

Student API milestone: the authenticated Worker exposes school-scoped student roster and record routes behind the same fail-closed authentication/email gates. School admins and principals can create/update students; school admins, principals and head teachers can read records; teachers must supply a session/class roster filter backed by a D1-loaded teacher assignment. Parent/student roles are denied the general student directory; parent-child access remains a separate verified-link workflow. Student create/update and optional enrolment writes include field-name-only audit metadata in the same D1 batch. The student API has unit coverage and isolated Worker-bound D1 integration coverage for creation, roster/detail reads, forged-authority rejection, updates and audit persistence. CI run #365 passed the pinned Worker dry-run build, full unit/security suite and isolated D1 integration suite.
