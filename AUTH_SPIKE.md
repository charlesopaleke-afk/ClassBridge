# ClassBridge — Better Auth Compatibility Spike

Status: design and test plan only. No authentication code is enabled in the deployed Worker.

Initial dependency baseline: Better Auth **1.7.29** (latest stable observed on 2026-12-05). Pin the exact version in the package manifest and lockfile for the spike; do not use the 1.8 beta channel for this first compatibility test. Re-check release notes and security advisories before installing.

## Verified integration direction

The current Better Auth documentation supports Cloudflare D1 as a native database binding. The compatibility spike should use Better Auth's built-in D1/Kysely integration rather than adding Drizzle or a community Cloudflare adapter without a concrete need.

The Worker must obtain the D1 binding from the incoming request's `env` and construct or retrieve an auth instance that is bound to that request's environment. Do not initialize a module-global auth instance with an unavailable global D1 binding.

Reference: https://better-auth.com/docs/concepts/database
Reference: https://better-auth.com/blog/1-5

## D1 transaction limitation

Cloudflare D1 does not expose interactive transactions. Better Auth's D1 dialect uses D1 batch operations where supported; this must not be treated as proof that every multi-step account lifecycle operation has the atomicity or failure semantics of a traditional interactive transaction.

The spike must explicitly test partial-failure and retry behavior for:
- account creation and credential persistence;
- session creation and session revocation;
- password-reset token creation, consumption and reuse;
- email-verification token creation and consumption;
- cleanup of expired verification records.

If any security-critical operation can leave a valid credential, session or reusable token after a failed operation, stop and reassess the adapter/provider before production use.

## Schema and migration boundary

- Preserve the existing root-level application migrations `0001`–`0003`; never rewrite an applied migration.
- Generate the Better Auth schema from the exact pinned package version used by the spike.
- Review generated SQL before applying it to the shared D1 database.
- Use a new root-level numbered migration for any approved schema change; do not expose a public migration endpoint.
- Keep authentication tables distinct from ClassBridge's school profile and membership tables. The auth user is the global identity; school membership and roles remain application-owned authorization data.
- Do not let Better Auth or client-provided metadata grant school membership or school roles.

## Worker integration checks

1. Pin Better Auth and Wrangler versions in a reproducible package manifest and lockfile.
2. Build the existing plain JavaScript Worker with the auth package bundled.
3. Verify the request-scoped D1 binding is used correctly in local Workers runtime.
4. Route only `/api/auth/*` to Better Auth; retain the existing health and root endpoints.
5. Verify cookies are Secure, HttpOnly and SameSite-appropriate over HTTPS, with a fixed trusted origin and no permissive wildcard CORS.
6. Confirm non-auth API routes remain unavailable until authentication and authorization middleware are implemented.
7. Verify missing secrets fail closed; never add development secrets to Git.
8. Run all checks against an isolated local D1 database before considering any remote migration or deployment.

## Required test matrix

| Area | Required evidence |
|---|---|
| Build | Reproducible dependency install and successful Worker bundle |
| Registration | Valid request succeeds; invalid and duplicate requests are handled safely |
| Passwords | Passwords are never stored or logged in plaintext |
| Sessions | Cookie issuance, lookup, expiry, logout and revocation work |
| Recovery | Reset token expires, is single-use and cannot be replayed |
| Verification | Verification token expires and cannot be reused |
| D1 failures | Injected failures do not leave unsafe partial account/session state |
| Origin/CSRF | Untrusted origins and invalid state-changing requests are rejected |
| Rate limits | Sign-in, registration, reset and verification are throttled |
| Tenant boundary | Authenticated identity alone grants no school access; membership must be checked server-side |

## Production gate

Do not deploy active authentication or apply auth schema to the shared production D1 database until the spike has a reproducible build, passing tests, reviewed schema migration, configured Worker secrets, a selected transactional email provider and a verified sending domain.

No live email is sent during this spike. Google/Microsoft login, public school registration and custom seed-phrase authentication remain deferred.
