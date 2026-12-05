# ClassBridge — Deployment and Database Operations

## Deployed API

- Worker: `classbridge-api`
- Base URL: https://classbridge-api.charlesopaleke.workers.dev
- Health endpoint: https://classbridge-api.charlesopaleke.workers.dev/health
- Source entry point: `worker.js`
- Cloudflare configuration: `wrangler.toml`

The health endpoint reports database connectivity and the applied schema version. API responses include no-store caching, MIME-sniffing and framing protections, a restrictive API content security policy, referrer policy and permissions policy. Authentication and automated backups are not implemented yet.

## Secret management — mandatory

- Never commit API keys, passwords, auth secrets, signing keys, service-role tokens, database credentials or email-provider credentials.
- Never place secrets in frontend environment variables, client-side JavaScript, HTML, public config endpoints, `wrangler.toml` or build arguments that become part of the browser bundle.
- Configure Worker-only credentials with Cloudflare secrets. Example (run locally from an authorized terminal; do not paste the value into chat or Git):
  ```sh
  npx wrangler secret put BETTER_AUTH_SECRET
  npx wrangler secret put EMAIL_PROVIDER_API_KEY
  ```
- Only add a secret when the corresponding backend integration is implemented and ready. These names are examples; the current Worker does not yet require or consume them.
- Use separate secrets per environment. Do not reuse production credentials for local development.
- Never print secret values in deployment logs, health responses, errors or diagnostics.
- Rotate any credential suspected of exposure and remove the leaked value from active deployments. Removing it from the latest commit alone does not erase Git history.
- A provider publishable key may appear in the frontend only if the provider explicitly documents it as public and it cannot perform privileged actions.

## D1 resources

- Database: `classbridge-db`
- Database ID: `78ae0166-0939-442b-ae17-987d12c8a5fc`
- Worker binding: `DB`
- R2 bucket: `classbridge-backups`
- Worker binding: `BACKUPS`

These are dedicated ClassBridge resources. Do not use or modify SurveyDraft or Ballot 360 resources.

## Migration convention

Keep SQL migration files at the repository root:

- `0001_initial.sql`
- `0002_assessments_and_results.sql`
- `0003_result_integrity_guards.sql`
- `0004_publication_version_guard.sql`
- `0005_score_edit_stage_guard.sql`
- `0006_auth_identity_links.sql`
- `0007_school_invitations.sql`
- `0008_invitation_acceptance_guard.sql`
- Future migrations continue with the next unused numeric prefix.
Each migration must be reviewed, committed to GitHub before application, and record its version in `schema_migrations`. Never silently edit a migration already applied to a shared database; add a new migration instead.

Migrations `0001_initial.sql`, `0002_assessments_and_results.sql` and `0003_result_integrity_guards.sql` are applied to `classbridge-db` and recorded in `schema_migrations`. Migrations 0004–0008 are committed but NOT applied remotely. They add publication-version enforcement, score edit-stage guards, auth identity mapping, school invitations and guarded one-time invitation acceptance. Do not apply any pending migration until an encrypted backup has been retained in R2 and a separate D1 restore has passed.
For a fresh database, review the SQL and execute the migrations in numeric order with Wrangler from the repository root:

```sh
npx wrangler d1 execute classbridge-db --remote --file=0001_initial.sql
```

For later migrations, first verify the target database and take/confirm a recoverable backup, then execute the new root-level SQL file against the intended environment. Record the migration version in the same migration script.

Authentication schema changes are a separate pending migration. Follow `AUTH_SPIKE.md`; generate schema using the exact pinned Better Auth version, review it, and commit a new root-level migration before applying it. Do not add auth tables directly to the live database during the compatibility spike.

## Deploy Worker

The repository now has a minimal root `package.json` and lockfile for dependency-free security checks and Node test discovery. This is not yet the package-managed Worker build pipeline: Wrangler and Better Auth are not installed, and the deployed Worker remains plain JavaScript. Wrangler `4.171.0` was identified as the stable npm release on 2026-12-05, but installation and lockfile generation are currently blocked by npm registry DNS resolution (`EAI_AGAIN`). The version is a reviewed pin candidate, not an installed dependency. Before introducing Better Auth or any npm package, install the reviewed Wrangler `4.171.0` pin and the exact auth dependency, generate the lockfile through npm, verify a local package-aware Worker build, and confirm the intended deployment workflow. Cloudflare recommends a local project installation so the team uses a consistent Wrangler version (https://developers.cloudflare.com/workers/wrangler/install-and-update/). Do not deploy a package-dependent Worker through the existing direct source-upload path unless its bundling behavior has been verified.

Run the repository's security checks and complete Node test suite before deployment:

```sh
npm ci
npm run security:test
npm run security:scan
npm run test:all
```

The test command uses Node's built-in test runner and built-in SQLite module; use Node 22.16 (the current validated runtime) for the migration tests. The SQLite module currently emits Node's experimental-feature warning.

After the frontend build exists, scan its generated output and source maps explicitly (the directory must exist or the scanner fails closed):

```sh
npm run security:scan -- dist
```

After reviewing the source, dependency lockfile and configuration:

```sh
npx wrangler deploy
```

The Worker must retain the `DB` and `BACKUPS` bindings defined in `wrangler.toml`. Never put secrets in this file; use Worker secrets for credentials.

## Frontend release security gate

Before publishing the PWA:
1. Inspect all frontend environment variables. Treat every variable compiled into browser code as public.
2. Search the complete production build output and source maps for key-like strings and known secret values.
3. Verify the browser makes privileged requests only to the ClassBridge Worker, never directly to D1 or private R2 APIs.
4. Verify no service-role key, database credential, auth signing secret or provider secret is present in the client bundle, browser network requests, storage, HTML or JavaScript.
5. Configure credentialed CORS only for the exact trusted production frontend origin(s); do not use wildcard origins.
6. Test that unauthorized users and users from another school cannot access protected records even if they edit requests manually.

Do not release if any privileged credential appears in the client bundle. Revoke and rotate exposed credentials before proceeding.

## Backup status

The R2 bucket exists and is bound to the Worker. A live read-only listing on 2026-12-05 found no objects in `classbridge-backups`. A D1 export job completed, but the temporary signed download could not be retrieved in this execution environment because external R2 DNS resolution is unavailable. The SQL export was not retained and is not a recoverable backup. `backup.mjs` now implements AES-256-GCM encrypted upload, read-back verification and isolated restore checks; it still needs a configured key, a working local Wrangler/API environment and a successful restore run.

Follow [BACKUP_RUNBOOK.md](BACKUP_RUNBOOK.md) and run `npm run backup:create` to create and verify an archive. Do not apply migrations 0004–0008 until a durable backup has passed an isolated restore test.
Google Drive integration is deferred.
