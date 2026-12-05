# ClassBridge — Architecture Decisions

Last updated: 2026-12-05

## Current infrastructure

| Layer | Resource | Purpose | State |
|---|---|---|---|
| API | Cloudflare Worker `classbridge-api` | Server-side API and authorization boundary | Deployed foundation |
| Database | Cloudflare D1 `classbridge-db` | Relational school and academic records | Created; initial schema applied |
| Object storage | Cloudflare R2 `classbridge-backups` | Private backup archives | Created; no backup job yet |
| Frontend | React + TypeScript PWA | Admin, teacher, parent and student experiences | Not started |
| Authentication | Better Auth (recommended candidate) | Email/password, verification, recovery and sessions | Decision recorded; compatibility spike pending |
| Off-platform backup | Google Drive | Independent backup copy | Deferred |

The Worker has D1 binding `DB` and R2 binding `BACKUPS`. The `/health` endpoint checks the database connection and migration version. The D1 schema now contains the initial academic setup and assessment/results tables. Database triggers enforce key result scope and score rules, valid lifecycle transitions, append-only events and immutable published snapshots. The runtime health URL still needs an external request test.

## Secret boundary and API key policy

The browser is an untrusted public environment. **No private API key or privileged credential may be shipped in the ClassBridge frontend bundle.** This includes API secrets, service-role keys, database credentials, auth signing secrets, email-provider keys and R2 credentials. Build-time frontend environment variables are public once compiled; prefixes such as `VITE_`, `NEXT_PUBLIC_` and `REACT_APP_` do not make secrets safe.

The intended trust boundary is:

1. Browser sends requests to the ClassBridge Worker over HTTPS.
2. Worker validates the session, request origin, input and authorization.
3. Worker derives the active school from verified membership records; it does not trust a client-supplied school ID.
4. Worker accesses D1/R2 or calls third-party services using server-side bindings and secrets.
5. Worker returns only the minimum data the caller is authorized to receive.

Store credentials using Cloudflare Worker secrets, never in source files, frontend configuration, `wrangler.toml`, logs or API responses. A frontend may use a provider's publishable key only when the provider explicitly defines it as public and it has no privileged permissions. Do not expose a provider's admin API or service-role key.

Before every frontend release, scan source and production build output (including source maps) for secrets. Add automated secret scanning to the eventual build/release workflow. Rotate credentials immediately if exposure is suspected. See [SECURITY.md](SECURITY.md).

## Tenancy model

The pilot uses one D1 database with multiple schools represented by separate `schools` rows. Every school-owned record carries `school_id`. Composite foreign keys reinforce same-school relationships.

The active school must be derived from the authenticated user's active membership on the server. A request must never gain access merely by supplying a different `school_id`. Every school-scoped query must include the authorized school context.

D1 does not provide PostgreSQL Row Level Security. The Worker is the only intended database access path. Do not expose D1 credentials or create a direct browser-to-database path. Add automated cross-school denial tests before real school data is loaded.

## Why D1 for the pilot

D1 keeps the initial backend close to the Cloudflare Worker and is sufficient to build and validate the pilot's relational workflow. It is not an unconditional long-term database commitment.

Cloudflare documents a 500 MB maximum database size on Workers Free and 10 GB on Workers Paid. Each D1 database is single-threaded; throughput depends on query duration and concurrency. Time Travel retention is 7 days on Free and 30 days on Paid. Review the current limits and pricing before launch and monitor actual workload.

If the pilot's concurrency, reporting workload, operational needs or database size outgrow D1, preserve a migration path to managed PostgreSQL. Avoid relying on SQLite-only behavior in business logic beyond the database adapter.

References:
- https://developers.cloudflare.com/d1/platform/limits/
- https://developers.cloudflare.com/d1/platform/pricing/
- https://developers.cloudflare.com/d1/reference/faq/

## Data protection

- Use synthetic records only during development.
- Keep student information, passwords, access tokens and secrets out of Git.
- Keep report cards and backup archives private in R2.
- Authorize every file upload/download on the server.
- Encrypt backup archives before storing them; define key management before enabling automated backups.
- Test restoration into a non-production database before the pilot.
- Do not treat R2 bucket creation as proof that backups are running.

## Repository convention

All project files, SQL migrations, Worker source and configuration remain at the repository root. Do not introduce project subfolders.

## Authentication direction

See [AUTH_DECISION.md](AUTH_DECISION.md). Better Auth is the recommended candidate because it documents native D1 support and built-in email/password flows. It is not yet installed or deployed. A Worker/D1 compatibility spike must validate migrations, cookie handling, email callbacks, session revocation and D1 transaction limitations before production adoption. Email delivery requires a separate transactional provider.
