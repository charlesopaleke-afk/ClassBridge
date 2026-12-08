# ClassBridge — D1 Backup and Restore Runbook

Status: three encrypted backup/manifest pairs are retained in private R2. The newest archive has passed an independent isolated D1 restore. Production migrations remain unapplied pending the remaining release review.

## Current verified Cloudflare state — 2026-12-08

- Production D1 database: `classbridge-db` (`78ae0166-0939-442b-ae17-987d12c8a5fc`).
- Production schema remains at migrations `0001_initial`, `0002_assessments_and_results`, and `0003_result_integrity_guards`; 26 application tables.
- A read-only production query confirmed those three migration versions and 26 tables. Production has not been modified by the restore test.
- Dedicated private R2 bucket: `classbridge-backups`.
- Three encrypted archive/manifest pairs are retained:
  - `classbridge-db/20261207T080625Z.sql.enc` and `classbridge-db/20261207T080625Z.manifest.json`
  - `classbridge-db/20261207T090456Z.sql.enc` and `classbridge-db/20261207T090456Z.manifest.json`
  - `classbridge-db/20261207T161915Z.sql.enc` and `classbridge-db/20261207T161915Z.manifest.json`
- The newest archive (`20261207T161915Z`) was restored by GitHub Actions run `48053513494` into the newly created empty isolated database `classbridge-restore-verify-20261208` (`5dcebcdc-9ab2-4be7-b92b-1e861b5367b9`).
- Restore result: `restore-verified`; 26 tables; migration versions exactly `0001`–`0003`; independent read-only verification returned zero foreign-key violations.
- Earlier isolated release-gate run `47861093490` applied application migrations 0004–0008 to a separate isolated database and passed schema, rollback, concurrency and foreign-key checks (30 tables). This was not production.
- No production migrations, Worker deployment, authentication routes, Resend secrets or live email delivery were enabled by these backup tests.
- Google Drive backup remains deferred.

## Tooling committed to the repository

`backup.mjs` uses Node built-ins and the supported Wrangler D1 export command. It encrypts the SQL export with AES-256-GCM, uploads only the encrypted archive and a non-sensitive manifest to the private R2 bucket, reads both objects back, verifies SHA-256 checksums, decrypts the read-back archive and verifies the plaintext checksum. Its manifest records the encryption algorithm and a SHA-256 fingerprint of the key, never the key itself.

The restore command refuses the production database ID/name, requires an existing empty isolated D1 database, verifies the archive and manifest before import, then checks restored table count, migration versions and foreign-key integrity.

Commands:

```sh
# Generate a new 32-byte encryption key once. Store it in a password manager.
npm run backup:key

# Set the key in your authorized shell from the password manager; do not put it in Git or chat.
export CLASSBRIDGE_BACKUP_KEY='<base64-or-64-character-hex-key-from-password-manager>'
export CLOUDFLARE_API_TOKEN='<scoped-cloudflare-api-token>'
export CLOUDFLARE_ACCOUNT_ID='75ace7fc5e909a13b22abc2fa3fbe69d'

# The Wrangler executable must be installed and authenticated in this environment.
# Set WRANGLER_BIN if it is not available as "wrangler" on PATH.
npm run backup:create
```

The Cloudflare API token needs only the account-level permissions required for D1 read/export and R2 object read/write. Do not use a Global API Key. The backup key parser accepts canonical base64 or 64-character hexadecimal. For hexadecimal keys copied from byte generators, spaces and line breaks between bytes (and an optional `0x` prefix) are normalized automatically; never include the key in logs or chat. The repository also provides a manual GitHub Actions backup workflow. It installs the exact Wrangler version `4.171.0` ephemerally in the hosted runner; it does not modify the project lockfile or deploy the Worker.

## Run the backup from GitHub Actions

The repository includes **Actions → ClassBridge encrypted D1 backup**. It can be run manually and is scheduled weekly for Sunday at 03:00 UTC. The schedule was enabled only after an encrypted archive was successfully restored in isolation. Each run creates a new timestamped archive; it does not delete older backups.

One-time setup:

1. Generate a 32-byte key on a trusted machine with Node.js: `node backup.mjs generate-key` (base64), or use a trusted random-byte generator that outputs 32 bytes in hexadecimal (64 characters).
2. Store the key in a password manager and keep a separate offline recovery copy. Do not paste it into an issue, pull request, commit, workflow input or chat.
3. Create a narrowly scoped Cloudflare API token with account D1 read/export and R2 object read/write permissions. Do not use a Global API Key.
4. In the private GitHub repository, open **Settings → Secrets and variables → Actions** and add two repository secrets: `CLASSBRIDGE_BACKUP_KEY` (the base64 key) and `CLASSBRIDGE_CLOUDFLARE_API_TOKEN` (the scoped token).
5. Open **Actions → ClassBridge encrypted D1 backup → Run workflow**. Do not enable a schedule until this first manual run succeeds and a separate isolated restore passes.
6. Confirm the run reports `status: verified` and that both encrypted archive and manifest objects appear in the private R2 bucket. The workflow output contains object keys and checksums, never the encryption key.

If either secret is absent, the workflow fails before starting an export. Never print, echo or add either secret to repository files. Rotate a compromised token/key and retain the previous key for archives encrypted with it.


## Run isolated restore verification from GitHub Actions

A separate manual workflow is available at **Actions → ClassBridge isolated D1 restore verification**. It does not create a database and will not restore into production. First create a new, empty D1 database in Cloudflare (for example, `classbridge-restore-verification`) and record its exact name and UUID. Confirm the GitHub Cloudflare token has D1 read/write permissions for this restore operation and R2 object read permissions.

Run the workflow with:
- `manifest_object_key`: the exact `classbridge-db/<timestamp>.manifest.json` key from the R2 object listing;
- `target_database_name`: the isolated database name;
- `target_database_id`: the isolated database UUID.

The workflow rejects malformed manifest keys, the production database name and production database ID before running. The restore script independently confirms that the target name matches its Cloudflare database ID and that the target is empty. It verifies the encrypted archive, decrypts it in the hosted runner, imports it only into that isolated database, then checks table count, migration versions and foreign-key integrity. A successful run must report `status: restore-verified`. The 2026-12-08 run #3 restored the newest retained archive successfully; see the current verified state above.

Do not put the encryption key, API token or any other secret in workflow inputs. The workflow reads the two repository secrets already used by the backup job. Keep the isolated database until the restore result is reviewed; it can be deleted after the evidence is recorded and retention is no longer required.

## Create a durable backup

1. Confirm the target is exactly `classbridge-db` and its ID matches `wrangler.toml`.
2. Generate the encryption key once and store it in an approved password manager or separate secret manager. Keep at least one offline recovery copy. Losing this key makes every encrypted archive unrecoverable.
3. Set the key and scoped Cloudflare API token only in the authorized shell environment.
4. Run `npm run backup:create`. The script captures applied migration versions and table count before export, runs `wrangler d1 export classbridge-db --remote`, then confirms the schema markers/count did not change during the export.
5. The script creates an AES-256-GCM archive and timestamped object key under `classbridge-db/`. The SQL export is held in a temporary directory and removed on completion.
6. The script uploads the encrypted archive to `classbridge-backups`, reads it back, checks its ciphertext checksum, decrypts it locally and checks the plaintext checksum.
7. It then uploads and verifies the non-sensitive manifest. A successful command reports `status: verified`, both object keys, checksums, byte count and applied migrations.
8. Confirm the archive and manifest are present in the R2 bucket. The newest of the three retained archives has now passed an independent isolated restore. Retain at least three known-good archives; do not automatically delete older archives. Re-run an isolated restore after material changes to the backup format, encryption process or D1 schema.

Never upload plaintext SQL to R2. Never put the encryption key in R2, Git, the manifest, Worker logs or chat. Do not overwrite the last known-good archive.

## Isolated restore verification

Create a separate, empty D1 database through Cloudflare before running restore. Do not point the restore command at production. Record the isolated database name and ID.

```sh
export CLASSBRIDGE_BACKUP_KEY='<same-key-from-password-manager>'
node backup.mjs restore \
  'classbridge-db/<timestamp>.manifest.json' \
  'classbridge-restore-verification' \
  '<isolated-d1-database-id>'
```

The restore script validates the target name/ID against Cloudflare, refuses the production ID and refuses a non-empty target. It creates a temporary Wrangler config that points only to the isolated database, decrypts and verifies the archive, imports the SQL, then checks table count, foreign-key integrity and migration versions.

A successful restore reports `status: restore-verified`. Keep the isolated database until its result has been reviewed. Do not use a production restore as a test.

## Migration release gate

Migrations `0004_publication_version_guard.sql` through `0008_invitation_acceptance_guard.sql` are committed but not applied remotely. Do not apply any pending migration until:

- at least three encrypted archive/manifest pairs are retained in `classbridge-backups`;
- archive and manifest read-back checksums pass;
- the newest archive has been restored into an empty isolated D1 database;
- restored table count and migration versions match the manifest, and `PRAGMA foreign_key_check` returns no violations;
- the repository CI suite passes, and pending migrations 0004–0008 have already passed the isolated schema/rollback/concurrency release-gate run; and
- the migration/recovery decision is documented and explicitly approved before any production execution.

A D1 export job, an R2 bucket binding, an untested archive or a successful local SQLite test alone is not proof of a working backup system.

## Recovery notes

- Preserve the encryption key independently of Cloudflare and the R2 account.
- Retain at least three known-good backups and document the retention owner.
- If a key is rotated, retain the old key until every archive encrypted with it has expired under the approved retention policy. The manifest key fingerprint identifies which key matches an archive without revealing the key.
- Keep the last known-good archive if a new export, upload, read-back, decrypt or restore test fails.
- Google Drive backup is intentionally deferred.
