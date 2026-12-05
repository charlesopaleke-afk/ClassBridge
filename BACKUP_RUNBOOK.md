# ClassBridge — D1 Backup and Restore Runbook

Status: documented procedure; automated backup, durable archive storage and restore verification are NOT yet implemented.

## Current verified state — 2026-12-05

- Production D1 database: `classbridge-db` (`78ae0166-0939-442b-ae17-987d12c8a5fc`).
- Cloudflare reports 26 tables and a database file size of 507,904 bytes.
- Dedicated R2 bucket `classbridge-backups` exists and is bound to the Worker.
- A read-only listing of the dedicated R2 bucket returned no objects. There is currently no retained backup archive in that bucket.
- A Cloudflare D1 SQL export job completed and returned a temporary one-hour signed download URL. The SQL file was not downloaded into the project environment or copied into the dedicated R2 bucket. This proves export generation only; it is NOT a recoverable backup.
- Google Drive backup remains deferred.

## Create a durable backup

Use a trusted, authorized workstation with the repository checked out, Node/Wrangler installed from the committed lockfile, and the correct Cloudflare account selected.

1. Confirm the target is exactly `classbridge-db` and verify its database ID against `wrangler.toml`.
2. Create a full remote SQL export:
   ```sh
   npx wrangler d1 export classbridge-db --remote --output=classbridge-db-backup.sql
   ```
3. Confirm the command completed successfully, the file exists and is non-empty, and inspect the beginning/end of the SQL without publishing learner records or personal data.
4. Calculate and record a SHA-256 checksum, export timestamp (UTC), database ID, schema migration versions and file size in a backup manifest. Do not put secrets or learner data in the manifest.
5. Encrypt the SQL archive before durable storage. Use authenticated encryption (AES-256-GCM or an equivalently reviewed format); keep the encryption key in a dedicated secret manager, never in Git, the SQL file, the manifest or R2 object metadata.
6. Upload the encrypted archive and non-sensitive manifest to the private `classbridge-backups` R2 bucket. Use a unique timestamped object key, prevent public access, and do not overwrite the last known-good archive.
7. Read the uploaded object back, verify its size and checksum after decryption, and record the R2 object key and verification result.
8. Retain more than one known-good backup according to an approved retention policy. Do not delete older archives until a newer archive has passed a restore test.

## Restore verification

1. Restore only into a separate, isolated D1 database first. Never test restore by overwriting production.
2. Decrypt the archive using the separately held key and verify its SHA-256 checksum before import.
3. Import using the documented D1 import workflow or a reviewed Wrangler command compatible with the pinned Wrangler version.
4. Verify `schema_migrations`, expected table count, foreign-key integrity, key indexes/triggers, and representative record counts. Check that the restored application schema matches the backup manifest.
5. Run the full migration and application test suite against the restored database, including result publication immutability checks.
6. Record the restore date, source object key, checksum, destination database ID, test results and operator.
7. Only after a successful isolated restore should the backup be considered recoverable.

## Migration release gate

Migrations `0004_publication_version_guard.sql` through `0008_invitation_acceptance_guard.sql` are committed but not applied remotely. Do not apply any of these pending migrations to production until:
- a durable encrypted archive is present in `classbridge-backups`;
- the archive has been read back and checksum-verified;
- a restore into an isolated D1 database has passed;
- the migration has passed against a production-like copy; and
- a rollback/recovery decision has been documented.

A D1 export job, an R2 bucket binding, a scheduled task, or an untested archive alone is not proof of a working backup system.
