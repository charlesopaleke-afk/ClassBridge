import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const host = "127.0.0.1";
const port = 8799;
const baseUrl = `http://${host}:${port}`;
const origin = "https://classbridge-auth-integration.local";
const controlToken = "local-only-control-token";
const testPassword = ["ClassBridge", "Only", "Test", 123, "!"].join("-");
const persistPath = await mkdtemp(join(tmpdir(), "classbridge-auth-d1-"));
const child = spawn("wrangler", [
  "dev",
  "--config", "wrangler.auth-test.toml",
  "--local",
  "--ip", host,
  "--port", String(port),
  "--persist-to", persistPath
], { stdio: "ignore", windowsHide: true });

let started = false;
async function waitForWorker() {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Local Wrangler exited with code ${child.exitCode}`);
    try {
      const response = await fetch(`${baseUrl}/__test/health`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error("Timed out waiting for the local auth integration Worker.");
}

async function assertStatus(response, expected) {
  if (response.status !== expected) {
    throw new Error(`Expected HTTP ${expected}, received ${response.status}: ${await response.text()}`);
  }
}

async function request(path, options = {}) {
  return fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      origin,
      ...(options.headers || {})
    }
  });
}

try {
  await waitForWorker();
  started = true;

  const migrationResponse = await request("/__test/migrate", {
    method: "POST",
    headers: { "x-classbridge-test-control": controlToken }
  });
  await assertStatus(migrationResponse, 200);
  const migration = await migrationResponse.json();
  assert.equal(migration.status, "migrated");
  assert.ok(migration.createdTables.includes("user"));
  assert.ok(migration.createdTables.includes("session"));
  assert.ok(migration.createdTables.includes("account"));
  assert.ok(migration.createdTables.includes("verification"));

  const email = `auth-d1-${Date.now()}@example.invalid`;
  const signupResponse = await request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "D1 Integration User", email, password: testPassword })
  });
  await assertStatus(signupResponse, 200);
  const signup = await signupResponse.json();
  assert.equal(signup.user.email, email);

  const setCookies = signupResponse.headers.getSetCookie();
  assert.ok(setCookies.length > 0, "registration must issue a session cookie");
  assert.ok(setCookies.some((value) => /; secure/i.test(value)), "session cookie must be Secure");
  assert.ok(setCookies.some((value) => /; httponly/i.test(value)), "session cookie must be HttpOnly");
  assert.ok(setCookies.some((value) => /samesite=lax/i.test(value)), "session cookie must use SameSite=Lax");
  const cookieHeader = setCookies.map((value) => value.split(";")[0]).join("; ");

  const sessionResponse = await request("/api/auth/get-session", {
    headers: { cookie: cookieHeader }
  });
  assert.equal(sessionResponse.status, 200);
  const sessionPayload = await sessionResponse.json();
  assert.equal(sessionPayload.user.email, email);
  assert.ok(sessionPayload.session.id);

  const expireResponse = await request("/__test/expire-session", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-classbridge-test-control": controlToken
    },
    body: JSON.stringify({ sessionId: sessionPayload.session.id })
  });
  await assertStatus(expireResponse, 200);

  const expiredSessionResponse = await request("/api/auth/get-session", {
    headers: { cookie: cookieHeader }
  });
  assert.equal(expiredSessionResponse.status, 200);
  assert.equal(await expiredSessionResponse.json(), null, "expired session must no longer authenticate");

  const logoutSignup = await request("/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: "Test-password-Only-123!" })
  });
  await assertStatus(logoutSignup, 200);
  const logoutCookies = logoutSignup.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  const logoutResponse = await request("/api/auth/sign-out", {
    method: "POST",
    headers: { cookie: logoutCookies }
  });
  await assertStatus(logoutResponse, 200);

  const afterLogout = await request("/api/auth/get-session", {
    headers: { cookie: logoutCookies }
  });
  assert.equal(afterLogout.status, 200);
  assert.equal(await afterLogout.json(), null, "signed-out session must no longer authenticate");

  process.stdout.write(JSON.stringify({
    status: "passed",
    migration: "Better Auth schema created through the real local Worker env.DB binding",
    registration: "passed",
    sessionLookup: "passed",
    cookieAttributes: "Secure, HttpOnly, SameSite=Lax",
    expiry: "expired session rejected",
    logout: "revoked session rejected",
    target: "Wrangler local D1 only; no remote D1 access"
  }, null, 2) + "\n");
} catch (error) {
  process.stderr.write(`Local Better Auth D1 integration failed: ${error.stack || error}\n`);
  process.exitCode = 1;
} finally {
  if (started || child.exitCode === null) {
    child.kill("SIGTERM");
    await new Promise((resolve) => {
      if (child.exitCode !== null) return resolve();
      child.once("exit", resolve);
      setTimeout(() => {
        if (child.exitCode === null) child.kill("SIGKILL");
        resolve();
      }, 5_000).unref();
    });
  }
  await rm(persistPath, { recursive: true, force: true });
}
