# ClassBridge — Authenticated School Context

Status: real Better Auth session + D1 identity/membership integration passes in the isolated local CI harness. The helper is not connected to the deployed Worker.

## Identity model

Better Auth owns the global login identity. ClassBridge owns the application profile and school memberships. These IDs are not assumed to be equal.

Migration `0006_auth_identity_links.sql` introduces a one-to-one mapping from Better Auth's user ID to `profiles.id`. The link must be created only by a trusted invitation acceptance or administrator-controlled account-linking workflow after the identity has been authenticated and verified. Never accept an arbitrary profile ID from browser input, email-only matching, or user-editable metadata.

## Request flow

1. The Worker creates a Better Auth instance using the current request's environment, D1 binding and authentication secret.
2. The helper asks Better Auth to validate the request headers and resolve the session.
3. It takes the identity only from the authenticated user object.
4. It joins `auth_identity_links` to the selected school's membership and school record.
5. It rejects unlinked identities, missing/inactive memberships, suspended schools and unknown roles.
6. It returns the existing school access object for downstream permission and resource-scope checks.

## Security properties

- No cookie parsing or session-token decoding is implemented in application code.
- No school role, profile ID or membership ID is accepted from request JSON.
- A selected school ID is only a lookup constraint; an active D1 membership is mandatory.
- Authentication errors return 401; authorization-store failures return 503.
- The helper is not a substitute for permission checks or resource-level teacher/parent/student scope checks.

## Local integration evidence

CI run #320 applies application migrations 0001–0008 through Wrangler's local D1 migration runner, then creates the Better Auth 1.7.29 schema in the same temporary local database. It exercises the real Better Auth session API and the D1 identity-link/membership join. Assertions cover an active teacher membership, a school outside the user's membership set, a suspended school, an invited membership, and a request with no session. No production D1 migration is performed.

## Not yet enabled

- Better Auth 1.7.29 and its generated auth schema are exercised in the isolated local D1 harness.
- Migration 0006 is applied only to the isolated local D1 test database; it has not been applied to production D1.
- No Worker route calls this helper.
- No sign-in, sign-up, verification or password-reset endpoint is active.
- No Worker deployment has occurred.
- The local integration suite now applies application migrations 0001–0008 and Better Auth's generated schema to one isolated D1 database, then tests session-to-profile-to-membership resolution. This is not a production migration or deployment.
