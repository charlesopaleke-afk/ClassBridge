# ClassBridge — Better Auth Compatibility Spike

Status: package-managed Worker build and dependency lock are established; Better Auth **1.7.29** is pinned as a runtime dependency. Local Worker/D1 account, session and captured-email token lifecycle integration is under CI validation. No authentication code or routes are enabled in the deployed Worker.

Dependency baseline: Better Auth **1.7.29**, verified as the latest stable npm release on 2026-12-07. Keep the exact version pinned and do not use the 1.8 beta channel for this compatibility spike. Re-check release notes and security advisories before upgrading.

## Latest execution checkpoint — 2026-12-07

- PR #8 merged the package-managed Worker build: Wrangler **4.171.0** is pinned, its genuine npm lockfile is committed, and CI uses the local binary for a non-deploying dry-run build.
- Better Auth **1.7.29** is now pinned in `dependencies`; its genuine npm lockfile was generated in GitHub Actions. The lock contains 155 packages including Wrangler and Better Auth.
- `wrangler.toml` explicitly enables `nodejs_compat` for the Better Auth Worker runtime.
- The dependency-bootstrap CI run passed `npm ci`, the Worker dry-run build, all 186 tests and the secret scan. The temporary lockfile-generation workflow is being removed; a final clean-lock CI run is the acceptance gate.
- The invitation acceptance suite now exercises a real SQLite-backed D1-compatible adapter for commit, forced rollback and competing requests. A live isolated Cloudflare D1 API batch test also confirms rollback and one-winner concurrency; the exact Worker env.DB.batch/session integration remains a release gate.
- Backup tooling is now committed in `backup.mjs`: AES-256-GCM encryption, timestamped R2 archive and manifest upload, read-back verification, decryption/checksum checks, and guarded restore into an empty isolated D1 database.
- The production D1 database still has only migrations 0001–0003 applied. Migrations 0004–0008 remain unapplied.
- Backup status reconciled against the runbook and GitHub Actions logs: the private R2 bucket contains two encrypted archive/manifest pairs; archive `20261207T090456Z` was restored successfully into isolated D1 by run `47856537932` (`restore-verified`). A subsequent isolated release-gate run `47861093490` applied migrations 0004–0008 to the restore database and passed the repository/security suite, live invitation rollback/concurrency checks, schema verification and foreign-key check (30 tables, zero FK violations). These results do not mean migrations 0004–0008 were applied to production: production remains at 0001–0003. The runbook requires a third independently verified archive before any production migration.
- `auth.mjs` now contains a request-scoped Better Auth factory that receives the current Worker environment, binds directly to `env.DB`, requires a 32-byte secret and explicit HTTPS base/trusted origins, and configures secure HttpOnly/SameSite=Lax cookies plus `CF-Connecting-IP`. Email/password is explicitly disabled.
- `auth.test.mjs` covers invalid environment configuration, no D1 access during construction and independent auth instances. CI run #272 passed 192 tests, the Worker dry-run build and the secret scan.
- The factory is deliberately not imported by `worker.js`; there are still no authentication routes or active login flows.
- PR #11 merged the local D1 Worker harness. CI run #279 passed the non-deploying Worker build, 193 unit tests, real local D1 account/session lifecycle checks and the repository secret scan.
- PR #12 merged captured-email lifecycle coverage. CI run #282 passed the non-deploying Worker build, 194 unit tests, local D1 registration/session checks, expired verification-token rejection, one-time password-reset consumption, reset-token replay rejection, expired reset-token rejection and the repository secret scan.
- PR #14 adds local schema introspection and schema-contract assertions against the exact Better Auth 1.7.29 migration output. It checks required columns, unique user-email/session-token indexes, and account provider identifiers using D1 PRAGMA metadata; the generated 1.7.29 account schema does not expose the assumed provider/account composite unique index, so the test does not invent that constraint. this remains local-only and does not apply a remote migration. CI must pass before this checkpoint is accepted.\n- PR #15 adds a local-only failure probe that submits a real D1 batch containing a valid write followed by an invalid statement, then verifies the valid write was rolled back. This proves the local Worker binding's batch atomicity; it does not claim Better Auth registration itself uses `batch()`. Keep live email, remote migrations and deployment disabled until those release gates pass.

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

1. Add a root-level `package.json` and committed lockfile; pin Better Auth 1.7.29 and Wrangler 4.171.0 for the initial reproducible build. Wrangler 4.171.0 is the stable npm `latest` observed on 2026-12-05; confirm package installation and lockfile integrity from the npm registry before committing the dependency. Do not install `latest` in repeatable builds.

Wrangler version reference: https://www.npmjs.com/package/wrangler?activeTab=versions
Cloudflare installation guidance: https://developers.cloudflare.com/workers/wrangler/install-and-update/
2. Adopt Wrangler as the package-aware build/deploy path. The current Worker has no package manifest or lockfile and is a plain JavaScript entry point; its existing direct-upload deployment path does not prove npm dependencies are bundled. Do not add a Better Auth import to `worker.js` until this packaging path builds successfully.
3. Preserve the existing root-level `worker.js` and `wrangler.toml` convention. No `src/`, `lib/`, `functions/` or other source subfolders.
4. Construct the Better Auth instance inside the Worker request handler using that request's `env.DB` binding and `env.BETTER_AUTH_SECRET`; do not keep a D1-bound auth instance at module scope.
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
| Recovery | Captured reset token expires, is consumed once and cannot be replayed |
| Verification | Captured verification token expires and is rejected; token binding/replay semantics are characterized separately |
| D1 failures | Injected failures do not leave unsafe partial account/session state |
| Origin/CSRF | Untrusted origins and invalid state-changing requests are rejected |
| Rate limits | Sign-in, registration, reset and verification are throttled |
| Tenant boundary | Authenticated identity alone grants no school access; membership must be checked server-side |

## Production gate

Do not deploy active authentication or apply auth schema to the shared production D1 database until the spike has a reproducible build, passing tests, reviewed schema migration, configured Worker secrets, a selected transactional email provider and a verified sending domain.

No live email is sent during this spike. Google/Microsoft login, public school registration and custom seed-phrase authentication remain deferred.


## Local Worker/D1 integration harness

The isolated auth integration suite runs a separate Worker entry point (`auth-d1-test-worker.mjs`) with `wrangler.auth-test.toml`. It uses Wrangler's **local** D1 emulator and a fake database ID; it has no production database binding, route, or deploy target. The only migration control endpoint exists in this test Worker and requires a local-only control token.

Run with:

```sh
npm ci
npm run test:auth:d1
```

The suite asks Better Auth's pinned programmatic migrator to create its schema through the Worker-bound `env.DB`, then exercises email/password registration, session lookup, secure cookie attributes, expiry rejection and logout revocation. It captures verification and reset callbacks in a local D1-only outbox to test a successful verification-link round-trip, deterministic expired verification-link rejection, reset-token single use/replay rejection and reset-token expiry. The auth factory continues to disable password authentication by default; the integration Worker opts in explicitly. No email provider is configured and no email is sent. The local D1 batch-rollback probe is separate from Better Auth account/session/token operations. PR #16's real local-D1 fault-injection run demonstrated that Better Auth 1.7.29 can leave partial identity rows after a failed account/session insert: an account-insert failure left one user and no account/session; a session-insert failure left one user and one account but no session. A retry was rejected as a duplicate (HTTP 422). PR #17 implements a request-scoped handler wrapper that captures the generated user ID for the current email-signup request and, if that request returns an error, deletes only that exact user so cascading foreign keys remove partial account/session rows. Its first passing local D1 CI run (48011710296) verified account-insert and session-insert failures both leave zero partial identity rows and a subsequent retry creates exactly one complete user/account/session set. A same-email concurrent-signup assertion also passes: one request succeeds, one receives HTTP 422, and exactly one complete identity remains. This does not make D1 interactive transactions available; the cleanup path itself must remain covered by integration tests and failure logging.

Important dependency finding: Better Auth's early 1.7 migration introspection used SQLite table-valued PRAGMA functions that the Cloudflare D1 Worker binding rejected. Upstream fixed this in Better Auth 1.7.2 by adding D1-specific portable index introspection (upstream PR #10875). Our pinned 1.7.29 includes the later fix; this is why the migration test must run through a Worker binding, not just a local SQLite CLI query.

This harness is a local compatibility gate only. It does not prove remote Cloudflare D1 behavior, and it does not authorize applying auth schema to the shared production database. The local harness now captures verification and password-reset emails in a D1-backed test-only outbox. It tests expired verification-token rejection, password-reset token consumption/replay rejection, and expired reset-token rejection. The outbox and its token-retrieval endpoint exist only in the isolated test Worker.


## Rate limiting

Better Auth rate limiting is explicitly enabled and uses D1-backed persistent storage rather than per-isolate memory. The generated local schema includes the `rateLimit` table with a unique `key`. Current endpoint rules allow up to 10 email signups and 5 sign-in attempts per client IP per minute, and 3 password-reset or verification-resend requests per client IP per hour. The local integration suite verifies the generated schema and confirms the sixth sign-in attempt is rejected after five allowed attempts. These settings still require product/abuse review before active production auth routes are enabled.

## Captured-email token lifecycle tests

The isolated Worker injects test-only `sendVerificationEmail` and `sendResetPassword` callbacks. They write the email type, recipient, URL and token into a local D1 outbox table; a guarded test-only endpoint retrieves those records for assertions. This is not an email provider and cannot send external mail.

The suite follows a real captured verification URL through the local Worker and confirms the subsequent Better Auth session reports emailVerified=true. A separate fixture receives a one-second verification TTL and is checked after expiry; normal verification fixtures use a 120-second TTL to avoid making the success path race a short timer. A reset token succeeds once and cannot be replayed, and an expired reset token is rejected. Better Auth verification links are signed and account-bound; this test does not claim they are one-use. No email callbacks are passed by the production factory unless explicitly supplied, and password auth remains disabled by default.


## Email verification link round-trip — 2026-12-08

The local D1 integration test now proves the positive email-verification path, not only expired-token rejection:

- A fresh synthetic user signs up through the local Worker and Better Auth captures the actual verification URL in the local-only outbox.
- The test follows that URL through the Worker's `/api/auth/verify-email` handler with redirects disabled for inspection.
- The response redirects to the configured callback origin, and a subsequent `/api/auth/get-session` request confirms the same session's user has `emailVerified: true`.
- A separate synthetic address prefixed `expired-verification-` receives a one-second token lifetime. The test waits beyond that lifetime and confirms the actual verification URL redirects with an invalid/expired-token error.
- Ordinary verification fixtures use a 120-second lifetime, separating the success case from the deliberately short expiry case and avoiding a race between registration and link-following.

All email messages remain captured in the isolated local D1 outbox. No external email is sent. The local-only test Worker is not imported by production `worker.js`; no production auth route, secret, migration, database or deployment is changed by this test.


## Resend provider adapter — domain-independent development

- Added `email-provider.mjs`, a Cloudflare Worker-compatible Resend REST adapter for Better Auth email verification, password reset, and school invitations.
- Added mocked-fetch tests covering request authentication/payload, HTML escaping, HTTPS-only action links, provider/network failures, and malformed responses. Tests never call Resend or send email.
- Added `EMAIL_PROVIDER.md` with the intended runtime wiring and later setup requirements.
- `RESEND_API_KEY` and `RESEND_FROM_EMAIL` are read only when a message is sent. No API key, sender address, domain, Worker secret, or production route is configured by this change.
- The connected Resend account currently has no sending domains. This does not block adapter implementation or automated tests. Real delivery remains disabled until a sender domain is verified and release gates are approved.


## Release-gate reconciliation — 2026-12-08

- The newest encrypted backup archive (`20261207T161915Z`) passed independent isolated restore in GitHub Actions run `48053513494`.
- The restore was performed in a newly created empty D1 database, not production. It restored 26 tables and migrations 0001–0003; an independent query confirmed zero foreign-key violations.
- Three encrypted archive/manifest pairs are retained in the private R2 bucket. The third-archive/restore prerequisite is now satisfied.
- Production D1 remains at migrations 0001–0003. Migrations 0004–0008 remain unapplied to production.
- PR #24's Resend adapter is merged and CI passes, but the connected Resend account has no verified sending domain. No Resend runtime secret or sender address is configured; real email remains disabled.
- `worker.js` still exposes only the minimal root and health endpoints. It does not import Better Auth or expose authentication routes. No auth secret is configured for production.
- The latest main CI run (#334, commit `6fae2321e4dcb796703c7c5403798e348c9ff3e4`) passed dependency installation, non-deploying Worker build, tests and security checks.
- This checkpoint records evidence only. It does not authorize production migrations, Worker deployment, live email or authentication activation. Remaining work includes a reviewed production migration execution plan, verified sender domain and secure runtime configuration, protected-route wiring and end-to-end authorization/resource-scope validation.
