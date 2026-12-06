import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  assertRestoringToIsolatedDatabase,
  decryptBackup,
  encryptBackup,
  makeObjectKey,
  parseBackupKey,
  sha256
} from "./backup.mjs";

test("AES-256-GCM backup envelope round-trips and is deterministic only with a fixed IV", () => {
  const key = randomBytes(32);
  const plaintext = Buffer.from("CREATE TABLE example(id INTEGER PRIMARY KEY);");
  const iv = Buffer.alloc(12, 7);
  const encrypted = encryptBackup(plaintext, key, iv);
  assert.deepEqual(decryptBackup(encrypted, key), plaintext);
  assert.equal(encrypted.subarray(0, 4).toString(), "CBR1");
  assert.equal(encryptBackup(plaintext, key, iv).equals(encrypted), true);
  assert.equal(sha256(plaintext).length, 64);
});

test("AES-GCM rejects tampered ciphertext and wrong keys", () => {
  const key = randomBytes(32);
  const encrypted = encryptBackup(Buffer.from("private SQL"), key);
  const tampered = Buffer.from(encrypted);
  tampered[tampered.length - 1] ^= 1;
  assert.throws(() => decryptBackup(tampered, key));
  assert.throws(() => decryptBackup(encrypted, randomBytes(32)));
});

test("backup key parser accepts exactly 32 bytes in canonical base64 or hexadecimal", () => {
  const key = randomBytes(32);
  assert.deepEqual(parseBackupKey(key.toString("base64")), key);
  assert.deepEqual(parseBackupKey(key.toString("hex")), key);
  assert.deepEqual(parseBackupKey("0x" + key.toString("hex")), key);
  assert.deepEqual(parseBackupKey(key.toString("hex").match(/.{1,2}/g).join(" ")), key);
  assert.deepEqual(parseBackupKey(key.toString("hex").match(/.{1,2}/g).join("\\n")), key);
  assert.throws(() => parseBackupKey("not-a-key"));
  assert.throws(() => parseBackupKey(randomBytes(16).toString("base64")));
  assert.throws(() => parseBackupKey(randomBytes(16).toString("hex")));
});

test("backup object keys are timestamped and restricted to known suffixes", () => {
  assert.equal(makeObjectKey("20261205T131200Z", "sql.enc"), "classbridge-db/20261205T131200Z.sql.enc");
  assert.throws(() => makeObjectKey("../bad", "sql.enc"));
  assert.throws(() => makeObjectKey("20261205T131200Z", "sql"));
});

test("restore refuses production or malformed targets", () => {
  assert.throws(() => assertRestoringToIsolatedDatabase("classbridge-db", "00000000-0000-0000-0000-000000000001"));
  assert.throws(() => assertRestoringToIsolatedDatabase("isolated", "78ae0166-0939-442b-ae17-987d12c8a5fc"));
  assert.throws(() => assertRestoringToIsolatedDatabase("isolated", "not-a-database-id"));
  assert.doesNotThrow(() => assertRestoringToIsolatedDatabase("classbridge-restore-check", "00000000-0000-0000-0000-000000000001"));
});
