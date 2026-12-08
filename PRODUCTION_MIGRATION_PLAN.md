# ClassBridge — Production D1 Migration Plan

Status: **plan only — not an execution authorization**  
Prepared: 2026-12-08

## Scope

This plan covers the pending application migrations:

1. `0004_publication_version_guard.sql`
2. `0005_score_edit_stage_guard.sql`
3. `0006_auth_identity_links.sql`
4. `0007_school_invitations.sql`
5. `0008_invitation_acceptance_guard.sql`

The production D1 database is `classbridge-db` (`78ae0166-0939-442b-ae17-987d12c8a5fc`). The last verified production schema contains 26 application tables and migration markers 0001–0003. The newest encrypted backup has passed an independent isolated restore (GitHub Actions run `48053513494`). No migration in this plan has been applied to production.

## What each migration changes

| Migration | Change | Operational effect |
|---|---|---|
| 0004 | Adds result-sheet publication triggers | Blocks direct published inserts and requires a matching immutable publication version before publishing |
| 0005 | Adds score edit-stage triggers | Blocks score insert/update/delete unless the result sheet is draft, changes_requested or reopened |
| 0006 | Adds `auth_identity_links` and an index | Links global auth identities to application profiles; rows are populated only by trusted server workflows |
| 0007 | Adds `school_invitations`, indexes and integrity triggers | Stores hashed invitation tokens, enforces invited membership/active school, immutable invitation identity and no deletion |
| 0008 | Adds invitation acceptance claim/check tables | Supports one-winner invitation acceptance and D1-batch rollback guards |

These migrations add two application tables in 0006–0007 and two guard tables in 0008. Together with the current 26 tables, the expected schema count after all five is 30. Migrations 0004–0005 add triggers but no tables.

## Phase 0 — Preconditions (must all pass)

- [ ] The owner explicitly approves a production migration window and the exact migration set.
- [ ] Confirm the target name and UUID against `wrangler.toml` and Cloudflare; do not rely on a remembered target.
- [ ] Run `npm ci`, `npm run worker:build`, and `npm run test:all` on the exact main commit intended for release.
- [ ] Run the manual encrypted backup workflow immediately before the migration window. Confirm both archive and manifest are present in private R2 and the workflow reports `status: verified`.
- [ ] Independently restore that fresh archive into a newly created empty D1 database. Confirm table count, migration markers and `PRAGMA foreign_key_check`.
- [ ] Confirm the backup encryption key has an offline recovery copy and the authorized operator can access it without putting it in chat, Git or logs.
- [ ] Confirm the existing production migration markers are exactly 0001–0003. If they differ, stop and reconcile before proceeding.
- [ ] Confirm application traffic is quiescent or that the pilot is not yet serving writes. Do not migrate while result-entry operations are in progress.
- [ ] Review the exact SQL files at the main commit; do not edit previously applied migrations.

## Phase 1 — Apply the result-integrity guards

Apply 0004 and 0005 one at a time, in numeric order. After each file, query `schema_migrations` and inspect the expected triggers in `sqlite_master`. If any command fails or the marker is missing, stop. Do not blindly rerun a partially executed script.

Example operator commands, from the checked-out repository root:

```sh
npx wrangler d1 execute classbridge-db --remote --file=0004_publication_version_guard.sql --yes
npx wrangler d1 execute classbridge-db --remote --command="SELECT version FROM schema_migrations ORDER BY version"

npx wrangler d1 execute classbridge-db --remote --file=0005_score_edit_stage_guard.sql --yes
npx wrangler d1 execute classbridge-db --remote --command="SELECT version FROM schema_migrations ORDER BY version"
```

Expected markers after this phase: 0001–0005. Expected application table count remains 26.

## Phase 2 — Apply identity and invitation foundation

Only proceed after Phase 1 verification succeeds and the owner approves the identity/invitation schema changes. Apply 0006, 0007 and 0008 one at a time, checking the migration marker and created tables after each file.

```sh
npx wrangler d1 execute classbridge-db --remote --file=0006_auth_identity_links.sql --yes
npx wrangler d1 execute classbridge-db --remote --file=0007_school_invitations.sql --yes
npx wrangler d1 execute classbridge-db --remote --file=0008_invitation_acceptance_guard.sql --yes
npx wrangler d1 execute classbridge-db --remote --command="SELECT version FROM schema_migrations ORDER BY version"
```

Expected markers after this phase: 0001–0008. Expected application table count: 30. These schema migrations do not activate Better Auth, create user accounts, enable login routes or send email.

The Better Auth-generated schema is a separate change. Generate it using the exact pinned Better Auth 1.7.29 package, review the SQL, commit a separately numbered migration and repeat the backup/restore approval process before applying it.

## Phase 3 — Post-migration verification

Run read-only checks against production:

```sql
SELECT version FROM schema_migrations ORDER BY version;
SELECT COUNT(*) AS table_count
FROM sqlite_master
WHERE type = 'table'
  AND name NOT LIKE 'sqlite_%'
  AND name != '_cf_KV';
PRAGMA foreign_key_check;
```

Expected result after all five application migrations: markers 0001–0008, 30 application tables, and zero foreign-key violations.

Also inspect that the expected triggers exist:
- `result_sheets_no_direct_published_insert`
- `result_sheets_publish_requires_version`
- `student_scores_edit_stage_insert`
- `student_scores_edit_stage_update`
- `student_scores_edit_stage_delete`
- `school_invitations_require_invited_membership`
- `school_invitations_immutable_identity`
- `school_invitations_no_delete`

Then rerun the full repository CI suite and the relevant isolated D1 integration suite. Production schema success alone does not prove application routes are safe to enable.

## Failure and recovery policy

- Stop on the first unexpected result. Preserve the command output and do not retry blindly.
- Do not issue ad-hoc `DROP TABLE`, `DROP TRIGGER`, or reverse SQL against production.
- Do not restore an archive over the existing production D1 database as a routine rollback.
- Use the verified archive to restore into a separate D1 database and compare its schema/data with the affected production database.
- Any production recovery or database-binding switch requires a separate reviewed incident/recovery decision and explicit owner approval.
- Keep the last known-good encrypted archive and its matching key until the migration is accepted and the retention policy permits expiry.

## Explicit non-goals

This plan does not authorize:
- running any production D1 migration;
- deploying or changing the Cloudflare Worker;
- setting `BETTER_AUTH_SECRET`, `RESEND_API_KEY` or `RESEND_FROM_EMAIL`;
- enabling Better Auth or email/password registration;
- sending real email;
- enabling public self-registration or granting school roles from client input.

Authentication remains disabled until the verified sender domain, runtime secrets, protected Worker routes, school/resource authorization wiring and release approval are complete.
