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
- `resource-authorization.mjs` adds D1-row-backed teacher assignment and parent-child published-result scope guards. Its tests cover cross-school/session/class/arm/subject access, inactive/unverified links and unpublished results. The Worker must load the assignment/link from D1 before calling these helpers; never accept these rows from the browser.
- `authorization.test.mjs` covers active membership matching, cross-school denial, inactive membership denial, unknown roles and core role separation.
- These primitives are not yet wired into Worker routes.
- `result-workflow.mjs` loads active memberships from D1 for the authenticated profile, checks score-entry permission and teacher assignment scope, validates enrolled learners and template components, and commits a bounded score batch with result-event and audit-log records in one D1 batch.
- The service is deliberately not exposed by `worker.js`: Better Auth session validation, resource-scope integration tests, pilot policy approval and the verified backup/restore gate are still required.
- Better Auth integration, D1 membership query, session validation, resource-level scopes, audit writes and end-to-end request tests remain required before protected routes are enabled.
