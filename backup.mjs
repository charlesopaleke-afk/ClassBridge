import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual
} from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const MAGIC = Buffer.from("CBR1");
const HEADER_BYTES = 4 + 12 + 16;
const PRODUCTION_DATABASE_ID = "78ae0166-0939-442b-ae17-987d12c8a5fc";

export function parseBackupKey(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]{43}=$/.test(value)) {
    throw new Error("CLASSBRIDGE_BACKUP_KEY must be a base64-encoded 32-byte key");
  }
  const key = Buffer.from(value, "base64");
  if (key.length !== 32 || key.toString("base64") !== value) {
    throw new Error("CLASSBRIDGE_BACKUP_KEY must decode to exactly 32 bytes");
  }
  return key;
}

export function encryptBackup(plaintext, key, iv = randomBytes(12)) {
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, iv, tag, ciphertext]);
}

export function decryptBackup(envelope, key) {
  if (!Buffer.isBuffer(envelope) || envelope.length < HEADER_BYTES ||
      !envelope.subarray(0, 4).equals(MAGIC)) {
    throw new Error("Backup archive format is invalid");
  }
  const iv = envelope.subarray(4, 16);
  const tag = envelope.subarray(16, 32);
  const ciphertext = envelope.subarray(32);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

export function makeObjectKey(timestamp, suffix) {
  const safeTimestamp = timestamp.replace(/[^0-9TZ]/g, "-");
  if (!/^\d{8}T\d{6}Z$/.test(safeTimestamp) || !["sql.enc", "manifest.json"].includes(suffix)) {
    throw new Error("Invalid backup object key parts");
  }
  return `classbridge-db/${safeTimestamp}.${suffix}`;
}

export function assertRestoringToIsolatedDatabase(targetName, targetId) {
  if (typeof targetName !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(targetName) ||
      typeof targetId !== "string" || !/^[0-9a-f-]{36}$/i.test(targetId) ||
      targetName === "classbridge-db" || targetId === PRODUCTION_DATABASE_ID) {
    throw new Error("Restore target must be a separately created, non-production D1 database");
  }
}

function requiredEnv(name) {
  const value = process.env[name];
  if (!value || !value.trim()) throw new Error(`Missing required environment variable: ${name}`);
  return value.trim();
}

function config() {
  return {
    token: requiredEnv("CLOUDFLARE_API_TOKEN"),
    accountId: requiredEnv("CLOUDFLARE_ACCOUNT_ID"),
    key: parseBackupKey(requiredEnv("CLASSBRIDGE_BACKUP_KEY")),
    databaseName: process.env.CLASSBRIDGE_DATABASE_NAME || "classbridge-db",
    databaseId: process.env.CLASSBRIDGE_DATABASE_ID || PRODUCTION_DATABASE_ID,
    bucket: process.env.CLASSBRIDGE_BACKUP_BUCKET || "classbridge-backups",
    wrangler: process.env.WRANGLER_BIN || "wrangler"
  };
}

function apiBase(accountId) {
  return `https://api.cloudflare.com/client/v4/accounts/${accountId}`;
}

async function cloudflareRequest(cfg, path, options = {}) {
  const response = await fetch(`${apiBase(cfg.accountId)}${path}`, {
    ...options,
    headers: {
      authorization: `Bearer ${cfg.token}`,
      ...(options.body ? { "content-type": options.contentType || "application/octet-stream" } : {}),
      ...options.headers
    }
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Cloudflare API request failed (${response.status}): ${detail.slice(0, 500)}`);
  }
  return response;
}

function objectPath(bucket, key) {
  const encoded = key.split("/").map(encodeURIComponent).join("/");
  return `/r2/buckets/${encodeURIComponent(bucket)}/objects/${encoded}`;
}

async function putObject(cfg, key, body, contentType) {
  const response = await cloudflareRequest(cfg, objectPath(cfg.bucket, key), {
    method: "PUT",
    body,
    contentType
  });
  const payload = await response.json();
  if (payload.success !== true) throw new Error("Cloudflare did not confirm the R2 upload");
  return payload.result;
}

async function getObject(cfg, key) {
  const response = await cloudflareRequest(cfg, objectPath(cfg.bucket, key), { method: "GET" });
  return Buffer.from(await response.arrayBuffer());
}

async function getAppliedMigrations(cfg) {
  const response = await cloudflareRequest(
    cfg,
    `/d1/database/${encodeURIComponent(cfg.databaseId)}/query`,
    {
      method: "POST",
      contentType: "application/json",
      body: JSON.stringify({ sql: "SELECT version FROM schema_migrations ORDER BY version" })
    }
  );
  const payload = await response.json();
  if (payload.success !== true) throw new Error("Unable to read applied D1 migrations");
  return payload.result?.[0]?.results?.map(row => row.version) || [];
}

async function runWrangler(cfg, args) {
  const { stdout, stderr } = await execFileAsync(cfg.wrangler, args, {
    cwd: process.cwd(),
    maxBuffer: 16 * 1024 * 1024,
    env: process.env
  });
  if (stderr?.trim()) process.stderr.write(stderr);
  if (stdout?.trim()) process.stdout.write(stdout);
}

async function createBackup() {
  const cfg = config();
  const temp = await mkdtemp(join(tmpdir(), "classbridge-backup-"));
  const sqlPath = join(temp, "classbridge-db.sql");
  try {
    await runWrangler(cfg, [
      "d1", "export", cfg.databaseName, "--remote", `--output=${sqlPath}`
    ]);
    const plaintext = await readFile(sqlPath);
    if (!plaintext.length) throw new Error("D1 export returned an empty SQL file");

    const encrypted = encryptBackup(plaintext, cfg.key);
    const timestamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const archiveKey = makeObjectKey(timestamp, "sql.enc");
    const manifestKey = makeObjectKey(timestamp, "manifest.json");
    const manifest = {
      format: "classbridge-encrypted-d1-backup",
      formatVersion: 1,
      databaseName: cfg.databaseName,
      databaseId: cfg.databaseId,
      createdAt: new Date().toISOString(),
      encryption: "AES-256-GCM",
      plaintextBytes: plaintext.length,
      plaintextSha256: sha256(plaintext),
      archiveBytes: encrypted.length,
      archiveSha256: sha256(encrypted),
      appliedMigrations: await getAppliedMigrations(cfg),
      archiveObject: archiveKey
    };

    await putObject(cfg, archiveKey, encrypted, "application/octet-stream");
    const readBack = await getObject(cfg, archiveKey);
    if (!timingSafeEqual(Buffer.from(sha256(readBack), "hex"), Buffer.from(manifest.archiveSha256, "hex"))) {
      throw new Error("R2 archive read-back checksum did not match");
    }
    const verifiedPlaintext = decryptBackup(readBack, cfg.key);
    if (sha256(verifiedPlaintext) !== manifest.plaintextSha256) {
      throw new Error("R2 archive decryption/checksum verification failed");
    }

    const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + "\n");
    await putObject(cfg, manifestKey, manifestBytes, "application/json");
    const manifestReadBack = await getObject(cfg, manifestKey);
    if (sha256(manifestReadBack) !== sha256(manifestBytes)) {
      throw new Error("R2 manifest read-back checksum did not match");
    }

    process.stdout.write(JSON.stringify({
      status: "verified",
      archiveObject: archiveKey,
      manifestObject: manifestKey,
      archiveBytes: encrypted.length,
      plaintextSha256: manifest.plaintextSha256,
      archiveSha256: manifest.archiveSha256,
      appliedMigrations: manifest.appliedMigrations
    }, null, 2) + "\n");
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function restoreBackup(manifestKey, targetName, targetId) {
  assertRestoringToIsolatedDatabase(targetName, targetId);
  const cfg = config();
  const temp = await mkdtemp(join(tmpdir(), "classbridge-restore-"));
  const sqlPath = join(temp, "classbridge-restore.sql");
  try {
    const manifestBytes = await getObject(cfg, manifestKey);
    const manifest = JSON.parse(manifestBytes.toString("utf8"));
    if (manifest.format !== "classbridge-encrypted-d1-backup" ||
        manifest.formatVersion !== 1 ||
        manifest.databaseId !== cfg.databaseId ||
        typeof manifest.archiveObject !== "string") {
      throw new Error("Backup manifest is invalid or belongs to another source database");
    }
    const archive = await getObject(cfg, manifest.archiveObject);
    if (sha256(archive) !== manifest.archiveSha256) throw new Error("Encrypted archive checksum mismatch");
    const plaintext = decryptBackup(archive, cfg.key);
    if (sha256(plaintext) !== manifest.plaintextSha256) throw new Error("Decrypted SQL checksum mismatch");
    await writeFile(sqlPath, plaintext, { mode: 0o600 });

    const targetResponse = await cloudflareRequest(cfg, `/d1/database/${encodeURIComponent(targetId)}`);
    const targetPayload = await targetResponse.json();
    if (targetPayload.result?.name !== targetName) {
      throw new Error("Restore target name and database ID do not match");
    }

    await runWrangler(cfg, [
      "d1", "execute", targetName, "--remote", `--file=${sqlPath}`, "--yes"
    ]);

    const checkResponse = await cloudflareRequest(
      cfg,
      `/d1/database/${encodeURIComponent(targetId)}/query`,
      {
        method: "POST",
        contentType: "application/json",
        body: JSON.stringify({
          sql: "SELECT (SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%') AS table_count; PRAGMA foreign_key_check;"
        })
      }
    );
    const checkPayload = await checkResponse.json();
    if (checkPayload.success !== true) throw new Error("Restored D1 integrity query failed");
    const tableCount = checkPayload.result?.[0]?.results?.[0]?.table_count;
    if (Number(tableCount) !== 26) throw new Error(`Restored table count mismatch: expected 26, got ${tableCount}`);

    const migrationResponse = await cloudflareRequest(
      cfg,
      `/d1/database/${encodeURIComponent(targetId)}/query`,
      {
        method: "POST",
        contentType: "application/json",
        body: JSON.stringify({ sql: "SELECT version FROM schema_migrations ORDER BY version" })
      }
    );
    const migrationPayload = await migrationResponse.json();
    const restoredMigrations = migrationPayload.result?.[0]?.results?.map(row => row.version) || [];
    if (JSON.stringify(restoredMigrations) !== JSON.stringify(manifest.appliedMigrations)) {
      throw new Error("Restored migration versions do not match the backup manifest");
    }

    process.stdout.write(JSON.stringify({
      status: "restore-verified",
      targetName,
      targetId,
      tableCount,
      appliedMigrations: restoredMigrations
    }, null, 2) + "\n");
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "generate-key") {
    process.stdout.write(randomBytes(32).toString("base64") + "\n");
    return;
  }
  if (command === "create") return createBackup();
  if (command === "restore") {
    if (args.length !== 3) {
      throw new Error("Usage: node backup.mjs restore <manifest-object-key> <isolated-d1-name> <isolated-d1-id>");
    }
    return restoreBackup(args[0], args[1], args[2]);
  }
  throw new Error("Usage: node backup.mjs <generate-key|create|restore ...>");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(error => {
    process.stderr.write(`Backup operation failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
