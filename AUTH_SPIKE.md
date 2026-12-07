# ClassBridge — Better Auth Compatibility Spike

Status: compatibility design reviewed; executable integration remains gated on a reproducible package-managed Worker build and exact-version lockfile. No authentication code is enabled in the deployed Worker.

Dependency baseline for this spike: Better Auth **1.7.30** (latest stable observed on 2026-12-07). Pin the exact version and its transitive dependency graph; do not use the 1.8 beta channel. Re-check release notes and security advisories at install time. Version source: https://www.npmjs.com/package/better-auth?activeTab=versions

## Latest execution checkpoint — 2026-12-07

- Production Worker public root and `/health` routes have been smoke-tested by the owner; `/health` returned `{"service":"ClassBridge API","status":"ok"}`.
- The latest verified migration-gate run passed repository/security tests (186/186), isolated migrations 0001–0008 (30 tables, zero foreign-key violations), and D1 invitation rollback/concurrency tests.
- Three encrypted backup archive/manifest pairs are retained in R2; two archives have independent isolated-restore verification. Weekly backup scheduling is configured; a scheduled run still needs to be observed.
- The deployed Worker remains a minimal public health/root API. Better Auth is not installed or wired, email delivery is not configured, and no authentication routes are active.
- The repository still has no package lockfile or package-managed Worker build. Do not fabricate a lockfile or add an unverified Better Auth import. The next implementation gate is to produce the exact pinned install/lockfile and a successful Wrangler bundle in CI, then run auth against an isolated D1 database.
- Production D1 has no auth schema applied. Do not apply any auth schema or deploy active authentication during this compatibility spike.

## Verified integration direction

The current Better Auth documentation supports Cloudflare D1 as a native database binding. The compatibility spike should use Better Auth's built-in D1/Kysely integration rather than adding Drizzle or a community Cloudflare adapter without a concrete need.

The Worker must obtain the D1 binding from the incoming request's `env` and construct or retrieve an auth instance that is bound to that request's environment. Do not initialize a module-global auth instance with an unavailable global D1 binding.

Reference: https://better-auth.com/docs/concepts/database
Reference: https://better-auth.com/blog/1-5
Reference: https://better-auth.com/docs/installation
Reference: https://developers.cloudflare.com/d1/worker-api/d1-database/
Reference: https://developers.cloudflare.com/d1/best-practices/retry-queries/
Reference: https://developers.cloudflare.com/workers/runtime-apis/nodejs/

## D1 transaction and retry behavior

Cloudflare D1 does not expose interactive `BEGIN`/`COMMIT` transactions through the Worker binding. It does provide `DB.batch([...])`, which executes the supplied statements in order inside one SQLite transaction and rolls the batch back if a statement fails. Better Auth's native D1 dialect uses D1 batch operations where supported. Do not describe D1 as lacking transactions altogether: the limitation is the absence of interactive, application-controlled transaction scopes and branching between statements inside one transaction.

D1 also documents that a write can commit even when the caller times out or loses the response. Any retry-sensitive account operation must therefore be tested for duplicate or partially observed outcomes, not only explicit SQL failures. Determine whether Better Auth's own operations are safely idempotent under these conditions; do not add ad-hoc retry loops around authentication writes.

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

1. Add a root-level package-managed Worker build and committed lockfile; pin Better Auth 1.7.30 and a reviewed Wrangler version. Confirm package installation, integrity and a clean reproducible build in CI before adding runtime imports. Do not install `latest` in repeatable builds.

Wrangler version reference: https://www.npmjs.com/package/wrangler?activeTab=versions
Cloudflare installation guidance: https://developers.cloudflare.com/workers/wrangler/install-and-update/
2. Adopt Wrangler as the package-aware build/deploy path. The current Worker has no package manifest or lockfile and is a plain JavaScript entry point; its existing direct-upload deployment path does not prove npm dependencies are bundled. Do not add a Better Auth import to `worker.js` until this packaging path builds successfully.
3. Preserve the existing root-level `worker.js` and `wrangler.toml` convention. No `src/`, `lib/`, `functions/` or other source subfolders.
4. The current Worker compatibility date (2026-12-05) is later than Better Auth's documented `nodejs_compat` default-on date (2026-08-04). Confirm Node.js compatibility in the actual bundle/runtime; do not add compatibility flags without checking the deployed config. Construct the Better Auth instance inside the Worker request handler using that request's `env.DB` binding and `env.BETTER_AUTH_SECRET`; do not keep a D1-bound auth instance at module scope.
5. Configure the fixed public base URL/trusted origin, `CF-Connecting-IP` as the trusted client-IP header, and HTTPS-only secure cookies in production.
6. Route only `/api/auth/*` to `auth.handler(request)`; retain the current health/root routes. Keep auth disabled unless an explicit environment flag and required secrets are present; fail closed if configuration is incomplete.
7. Keep email delivery disabled in the spike. Use a test-only capture callback locally; never send real verification/reset email or deploy active auth until a transactional email provider and verified sending domain are configured.
8. Verify cookies are Secure, HttpOnly and SameSite-appropriate over HTTPS, with no permissive wildcard CORS.
9. Confirm all non-auth application routes remain unavailable until authentication and school-membership authorization middleware are implemented.
10. Run build and runtime checks against an isolated local D1 database before considering any remote migration or deployment.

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
