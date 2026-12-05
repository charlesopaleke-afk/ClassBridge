# ClassBridge — Deployment and Database Operations

## Deployed API

- Worker: `classbridge-api`
- Base URL: https://classbridge-api.charlesopaleke.workers.dev
- Health endpoint: https://classbridge-api.charlesopaleke.workers.dev/health
- Source entry point: `worker.js`
- Cloudflare configuration: `wrangler.toml`

The health endpoint reports database connectivity and the applied schema version. Authentication and automated backups are not implemented yet.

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
- Future migrations continue as `0004_...`, `0005_...`, etc.

Each migration must be reviewed, committed to GitHub before application, and record its version in `schema_migrations`. Never silently edit a migration already applied to a shared database; add a new migration instead.

The initial migration `0001_initial.sql`, assessment/results migration `0002_assessments_and_results.sql`, and result integrity migration `0003_result_integrity_guards.sql` were applied to `classbridge-db` on 2026-12-05. All three versions are recorded in `schema_migrations`. Do not rerun them against this database.

For a fresh database, review the SQL and execute the migration with Wrangler from the repository root:

```sh
npx wrangler d1 execute classbridge-db --remote --file=0001_initial.sql
```

For later migrations, first verify the target database and take/confirm a recoverable backup, then execute the new root-level SQL file against the intended environment. Record the migration version in the same migration script.

Authentication schema changes are a separate pending migration. Follow `AUTH_SPIKE.md`; generate schema using the exact pinned Better Auth version, review it, and commit a new root-level migration before applying it. Do not add auth tables directly to the live database during the compatibility spike.

## Deploy Worker

The current repository still has no `package.json` or lockfile. The deployed Worker is plain JavaScript and has no npm dependencies. Before introducing Better Auth or any other npm package, add and commit a package manifest and lockfile, verify a local Wrangler build, and confirm the intended deployment workflow. Do not deploy a package-dependent Worker through the existing direct source-upload path unless its bundling behavior has been verified.

After reviewing the source, dependency lockfile and configuration:

```sh
npx wrangler deploy
```

The Worker must retain the `DB` and `BACKUPS` bindings defined in `wrangler.toml`. Never put secrets in this file; use Worker secrets for credentials.

## Backup status

The R2 bucket exists and is bound to the Worker, but scheduled backup generation, encryption, retention, verification and restore automation are not implemented. Do not claim that data is backed up until an actual archive has been created and a restore test has passed.

Google Drive integration is deferred.
