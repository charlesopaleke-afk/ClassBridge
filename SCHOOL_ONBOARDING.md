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
