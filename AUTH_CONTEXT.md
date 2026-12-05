# ClassBridge — Authenticated School Context

Status: dependency-free request-context adapter implemented and tested; not connected to the deployed Worker.

## Purpose

The auth-context module establishes the trust boundary between a Better Auth session and ClassBridge's existing school authorization model. It does not implement authentication itself and does not import Better Auth, so the repository can test the boundary before npm registry access is restored.

## Request flow

1. The Worker creates a Better Auth instance using the current request's environment, D1 binding and authentication secret.
2. The caller passes that instance, the original Request, the D1 binding, and the school ID resolved from the route/resource.
3. The helper asks Better Auth to validate the request headers and resolve the session.
4. It takes the identity only from the authenticated user object. It ignores client-supplied profile, role and membership claims.
5. It loads the matching school membership and school status from D1.
6. It rejects missing, inactive, suspended, cross-school or unknown-role memberships.
7. It returns the existing school access object for downstream permission and resource-scope checks.

## Security properties

- No cookie parsing or session-token decoding is implemented in application code; Better Auth owns session validation.
- No school role, profile ID or membership ID is accepted from request JSON.
- The selected school is only a lookup constraint; a matching active D1 membership is still mandatory.
- Suspended schools and inactive memberships fail closed.
- Authentication errors return 401; authorization-store failures return 503 rather than silently granting access.
- This helper is not a substitute for permission checks or resource-level teacher/parent/student scope checks.

## Not yet enabled

- No Better Auth package import or generated auth schema is present.
- No Worker route calls this helper.
- No sign-in, sign-up, verification or password-reset endpoint is active.
- No migration has been applied and no Worker deployment has occurred.
- The helper must be exercised against the exact Better Auth version and isolated D1 after a real package-managed build is available.
