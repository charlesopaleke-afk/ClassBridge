# ClassBridge — Deployment and Database Operations

## Deployed API

- Worker: `classbridge-api`
- Base URL: https://classbridge-api.charlesopaleke.workers.dev
- Health endpoint: https://classbridge-api.charlesopaleke.workers.dev/health
- Source entry point: `worker.js`
- Cloudflare configuration: `wrangler.toml`

The health endpoint reports minimal database connectivity status only. API responses include no-store caching, MIME-sniffing and framing protections, a restrictive API content security policy, referrer policy and permissions policy. Authentication routes remain disabled. Encrypted backup creation and isolated restore verification workflows are implemented; production migrations remain at 0001–0003.

## Secret management — mandatory

- Never commit API keys, passwords, auth secrets, signing keys, service-role tokens, database credentials or email-provider credentials.
- Never place secrets in frontend environment variables, client-side JavaScript, HTML, public config endpoints, `wrangler.toml` or build arguments that become part of the browser bundle.
- Configure Worker-only credentials with Cloudflare secrets. Example (run locally from an authorized terminal; do not paste the value into chat or Git):
  ```sh
  npx wrangler secret put BETTER_AUTH_SECRET
  npx wrangler secret put RESEND_API_KEY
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

The repository now has a package-managed Worker build pipeline. `wrangler` is pinned at `4.171.0` as a development dependency and `better-auth` is pinned at `1.7.29` as a runtime dependency; both are recorded in the committed npm lockfile. CI uses `npm ci`, runs `npm run worker:build` (`wrangler deploy --dry-run --outdir .wrangler-build`), then runs the complete test/security suite. `wrangler.toml` explicitly enables `nodejs_compat`. The deployed Worker remains plain JavaScript and does not yet import Better Auth or expose authentication routes. The dry-run build compiles but does not deploy. Cloudflare recommends a local project installation so the team uses a consistent Wrangler version (https://developers.cloudflare.com/workers/wrangler/install-and-update/).

Run the reproducible install, non-deploying Worker build, and complete tests before any deployment:

```sh
npm ci
npm run worker:build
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

As of 2026-12-08, three encrypted archive/manifest pairs are retained in the private `classbridge-backups` R2 bucket. The newest archive, `classbridge-db/20261207T161915Z.manifest.json`, passed an independent restore through GitHub Actions run `48053513494` into an empty isolated D1 database. The restored database contained 26 tables, matched migrations 0001–0003, and an independent `PRAGMA foreign_key_check` returned zero violations.

The production D1 database remains unchanged at migrations 0001–0003. Migrations 0004–0008 have passed an earlier isolated release-gate run, but are not applied to production. A successful restore is evidence of recoverability; it is not approval to run production migrations or deploy active authentication.

Follow [BACKUP_RUNBOOK.md](BACKUP_RUNBOOK.md) for backup creation, key custody, retention and restore procedures. Google Drive integration remains deferred.
