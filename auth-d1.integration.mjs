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
let child = null;

let started = false;
async function runLocalAppMigrations() {
  const migration = spawn("wrangler", [
    "d1", "migrations", "apply", "classbridge-auth-integration-local",
    "--local",
    "--config", "wrangler.auth-test.toml",
    "--persist-to", persistPath,
    "--force"
  ], { stdio: "inherit", windowsHide: true });
  await new Promise((resolve, reject) => {
    migration.once("error", reject);
    migration.once("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Local D1 application migrations exited with code ${code}`));
    });
  });
}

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

async function capturedEmail(kind, email) {
  const path = `/__test/emails?kind=${kind}&email=${encodeURIComponent(email)}`;
  for (let attempt = 0; attempt < 40; attempt++) {
    const response = await request(path, {
      headers: { "x-classbridge-test-control": controlToken }
    });
    if (response.ok) return response.json();
    if (response.status !== 404) await assertStatus(response, 200);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for captured ${kind} email for ${email}`);
}

async function request(path, options = {}) {
  return requestWithOrigin(path, origin, options);
}

async function requestWithOrigin(path, requestOrigin, options = {}) {
  return fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      origin: requestOrigin,
      ...(options.headers || {})
    }
  });
}

try {
  await runLocalAppMigrations();
  child = spawn("wrangler", [
    "dev",
    "--config", "wrangler.auth-test.toml",
    "--local",
    "--ip", host,
    "--port", String(port),
    "--persist-to", persistPath
  ], { stdio: "ignore", windowsHide: true });
  await waitForWorker();
  started = true;

  const migrationResponse = await request("/__test/migrate", {
    method: "POST",
    headers: { "x-classbridge-test-control": controlToken }
  });
  await assertStatus(migrationResponse, 200);
  const migration = await migrationResponse.json();
  assert.equal(migration.status, "migrated");
  // The Better Auth schema is now installed by the versioned 0009 migration.
  // getMigrations() therefore reports no pending generated tables here; verify
  // the actual Worker-bound D1 schema below instead of its pending-work list.

  const schemaResponse = await request("/__test/schema", {
    headers: { "x-classbridge-test-control": controlToken }
  });
  await assertStatus(schemaResponse, 200);
  const schema = await schemaResponse.json();
  const requiredColumns = {
    user: ["id", "name", "email", "emailVerified", "createdAt", "updatedAt"],
    session: ["id", "expiresAt", "token", "createdAt", "updatedAt", "userId"],
    account: ["id", "accountId", "providerId", "userId", "password", "createdAt", "updatedAt"],
    verification: ["id", "identifier", "value", "expiresAt", "createdAt", "updatedAt"],
    rateLimit: ["id", "key", "count", "lastRequest"]
  };
  for (const [table, expectedColumns] of Object.entries(requiredColumns)) {
    const actual = schema.tables[table]?.columns.map((column) => column.name) || [];
    for (const column of expectedColumns) {
      assert.ok(actual.includes(column), `Better Auth ${table} table must contain ${column}`);
    }
    assert.ok(schema.tables[table].sql, `Better Auth ${table} table definition must exist`);
  }
  const hasUniqueIndex = (table, columns) => schema.tables[table].indexes.some(
    (index) => index.unique && index.columns.join(",") === columns.join(",")
  );
  assert.ok(hasUniqueIndex("user", ["email"]), "user.email must have a unique index");
  assert.ok(hasUniqueIndex("session", ["token"]), "session.token must have a unique index");
  assert.ok(hasUniqueIndex("rateLimit", ["key"]), "rateLimit.key must have a unique index");
  assert.ok(
    schema.tables.account.columns.some((column) => column.name === "providerId") &&
    schema.tables.account.columns.some((column) => column.name === "accountId"),
    "account table must retain provider and external account identifiers"
  );
  process.stdout.write("Better Auth 1.7.29 local D1 schema snapshot: " + JSON.stringify(schema.tables) + "\\n");

  const batchRollbackResponse = await request("/__test/batch-rollback", {
    method: "POST",
    headers: { "x-classbridge-test-control": controlToken }
  });
  await assertStatus(batchRollbackResponse, 200);
  assert.deepEqual(await batchRollbackResponse.json(), {
    failed: true,
    committedCount: 0
  }, "D1 must roll back every statement when any statement in a batch fails");

  // Inject failures inside actual Better Auth writes using SQLite triggers on
  // the isolated local D1 database. This characterizes operation-level recovery;
  // the separate batch probe above does not establish Better Auth atomicity.
  async function setInsertFault(table, action) {
    const response = await request("/__test/fault-trigger", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-classbridge-test-control": controlToken
      },
      body: JSON.stringify({ table, action })
    });
    await assertStatus(response, 200);
  }

  async function authState(emailAddress) {
    const response = await request("/__test/auth-state?email=" + encodeURIComponent(emailAddress), {
      headers: { "x-classbridge-test-control": controlToken }
    });
    await assertStatus(response, 200);
    return response.json();
  }

  const untrustedOriginEmail = `csrf-blocked-${Date.now()}@example.invalid`;
  const untrustedSignup = await requestWithOrigin("/api/auth/sign-up/email", "https://attacker.example", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Untrusted Origin", email: untrustedOriginEmail, password: testPassword })
  });
  assert.equal(untrustedSignup.status, 403,
    `cross-origin signup must be rejected before writes; received HTTP ${untrustedSignup.status}`);
  assert.deepEqual(await authState(untrustedOriginEmail), {
    userCount: 0,
    accountCount: 0,
    sessionCount: 0
  }, "untrusted-origin signup must not create any identity rows");

  const failureRecovery = {};
  for (const table of ["account", "session"]) {
    const failedEmail = `fault-${table}-${Date.now()}@example.invalid`;
    await setInsertFault(table, "install");
    const failedSignup = await request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Fault Recovery User", email: failedEmail, password: testPassword })
    });
    assert.notEqual(failedSignup.status, 200, `injected ${table} insert failure must fail registration`);
    await setInsertFault(table, "remove");

    const stateAfterFailure = await authState(failedEmail);
    assert.deepEqual(stateAfterFailure, { userCount: 0, accountCount: 0, sessionCount: 0 },
      `failed ${table} insert must trigger compensation of this request's incomplete identity`);

    const retrySignup = await request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Fault Recovery User", email: failedEmail, password: testPassword })
    });
    await assertStatus(retrySignup, 200);
    const retryState = await authState(failedEmail);
    failureRecovery[table] = {
      firstAttemptStatus: failedSignup.status,
      stateAfterFailure,
      retryAfterCompensationStatus: retrySignup.status,
      stateAfterRetry: retryState,
      recovery: "request-scoped compensation removed partial rows; retry succeeded"
    };
    assert.deepEqual(retryState, { userCount: 1, accountCount: 1, sessionCount: 1 });
  }

  // Two concurrent signups for the same address must never let the losing
  // request's compensation delete the winning request's identity.
  const concurrentEmail = `auth-d1-concurrent-${Date.now()}@example.invalid`;
  const concurrentAttempts = await Promise.all([1, 2].map(() => request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Concurrent Signup User", email: concurrentEmail, password: testPassword })
  })));
  const successfulConcurrentAttempts = concurrentAttempts.filter((response) => response.status === 200);
  assert.equal(successfulConcurrentAttempts.length, 1,
    `exactly one concurrent signup should win; received ${concurrentAttempts.map((response) => response.status).join(", ")}`);
  const concurrentState = await authState(concurrentEmail);
  assert.deepEqual(concurrentState, { userCount: 1, accountCount: 1, sessionCount: 1 },
    "losing concurrent signup compensation must not delete the winning identity");
  failureRecovery.concurrentDuplicate = {
    statuses: concurrentAttempts.map((response) => response.status),
    finalState: concurrentState
  };

  const email = `auth-d1-${Date.now()}@example.invalid`;
  const signupResponse = await request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "D1 Integration User", email, password: testPassword })
  });
  await assertStatus(signupResponse, 200);
  const signup = await signupResponse.json();
  assert.equal(signup.user.email, email);

  const verificationEmail = await capturedEmail("verification", email);
  assert.equal(verificationEmail.email, email);
  assert.ok(verificationEmail.token.length > 10);

  // Follow the actual captured Better Auth verification link before the
  // token expires, then confirm the authenticated session reflects the update.
  const successfulVerificationUrl = new URL(verificationEmail.url);
  const successfulVerificationResponse = await fetch(
    `${baseUrl}${successfulVerificationUrl.pathname}${successfulVerificationUrl.search}`,
    { redirect: "manual", headers: { origin } }
  );
  assert.ok(
    [302, 303].includes(successfulVerificationResponse.status),
    `valid verification link should redirect after verification, received HTTP ${successfulVerificationResponse.status}`
  );
  const successfulVerificationLocation = successfulVerificationResponse.headers.get("location") || "";
  assert.ok(successfulVerificationLocation,
    "successful verification should include a callback redirect location");
  assert.equal(
    new URL(successfulVerificationLocation, origin).origin,
    origin,
    "successful verification should redirect within the configured callback origin"
  );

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
  assert.equal(sessionPayload.user.emailVerified, true,
    "following the real verification URL must update the Better Auth user");
  assert.ok(sessionPayload.session.id);

  const contextProfileId = "profile-context-" + Date.now();
  const contextSchoolId = "school-context-active";
  const contextEmail = signup.user.email;
  async function seedSchoolContext({
    schoolId,
    schoolName,
    schoolSlug,
    membershipId,
    role = "teacher",
    membershipStatus = "active",
    schoolStatus = "active"
  }) {
    const response = await request("/__test/seed-school-context", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-classbridge-test-control": controlToken
      },
      body: JSON.stringify({
        authUserId: signup.user.id,
        profileId: contextProfileId,
        schoolId,
        membershipId,
        schoolName,
        schoolSlug,
        email: contextEmail,
        role,
        membershipStatus,
        schoolStatus
      })
    });
    await assertStatus(response, 200);
  }

  await seedSchoolContext({
    schoolId: contextSchoolId,
    schoolName: "Active Context School",
    schoolSlug: "active-context-school",
    membershipId: "membership-context-active"
  });
  await seedSchoolContext({
    schoolId: "school-context-admin",
    schoolName: "Admin Context School",
    schoolSlug: "admin-context-school",
    membershipId: "membership-context-admin",
    role: "school_admin"
  });
  await seedSchoolContext({
    schoolId: "school-context-suspended",
    schoolName: "Suspended Context School",
    schoolSlug: "suspended-context-school",
    membershipId: "membership-context-suspended",
    schoolStatus: "suspended"
  });
  await seedSchoolContext({
    schoolId: "school-context-invited",
    schoolName: "Invited Context School",
    schoolSlug: "invited-context-school",
    membershipId: "membership-context-invited",
    membershipStatus: "invited"
  });

  async function schoolContext(schoolId, cookie = cookieHeader) {
    return request("/__test/school-context?schoolId=" + encodeURIComponent(schoolId), {
      headers: {
        "x-classbridge-test-control": controlToken,
        ...(cookie ? { cookie } : {})
      }
    });
  }

  const activeSchoolContext = await schoolContext(contextSchoolId);
  await assertStatus(activeSchoolContext, 200);
  const activeContext = await activeSchoolContext.json();
  assert.equal(activeContext.ok, true);
  assert.equal(activeContext.authUserId, signup.user.id);
  assert.equal(activeContext.profileId, contextProfileId);
  assert.equal(activeContext.access.schoolId, contextSchoolId);
  assert.equal(activeContext.access.role, "teacher");

  const crossSchoolContext = await schoolContext("school-not-linked");
  await assertStatus(crossSchoolContext, 403);
  assert.equal((await crossSchoolContext.json()).error, "active_school_membership_required");

  const suspendedSchoolContext = await schoolContext("school-context-suspended");
  await assertStatus(suspendedSchoolContext, 403);
  const invitedMembershipContext = await schoolContext("school-context-invited");
  await assertStatus(invitedMembershipContext, 403);

  const noSessionContext = await schoolContext(contextSchoolId, "");
  await assertStatus(noSessionContext, 401);

  // Exercise the protected Worker API handlers against the same isolated D1.
  const schoolApi = async (path, { method = "GET", body, cookie = cookieHeader, origin } = {}) => request("/__test/school-api" + path, {
    method,
    headers: {
      "x-classbridge-test-control": controlToken,
      ...(cookie ? { cookie } : {}),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(origin ? { origin } : {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  const schoolCreationViaApi = await schoolApi("", {
    method: "POST",
    body: {
      name: "API Onboarding Academy",
      slug: "api-onboarding-academy",
      address: "Ibadan, Oyo State"
    },
    origin
  });
  await assertStatus(schoolCreationViaApi, 201);
  const schoolCreationViaApiBody = await schoolCreationViaApi.json();
  assert.equal(schoolCreationViaApiBody.school.slug, "api-onboarding-academy");
  assert.equal(schoolCreationViaApiBody.membership.role, "school_admin");

  const activeSchoolApiContext = await schoolApi("/" + contextSchoolId + "/context");
  await assertStatus(activeSchoolApiContext, 200);
  const activeSchoolApiContextBody = await activeSchoolApiContext.json();
  assert.equal(activeSchoolApiContextBody.role, "teacher");
  assert.equal(activeSchoolApiContextBody.schoolId, contextSchoolId);

  const activeSchoolRead = await schoolApi("/" + contextSchoolId);
  await assertStatus(activeSchoolRead, 200);
  assert.equal((await activeSchoolRead.json()).school.slug, "active-context-school");

  const schoolAdminMembershipList = await schoolApi("/school-context-admin/memberships");
  await assertStatus(schoolAdminMembershipList, 200);
  assert.ok((await schoolAdminMembershipList.json()).memberships.length >= 1);

  const teacherMembershipList = await schoolApi("/" + contextSchoolId + "/memberships");
  await assertStatus(teacherMembershipList, 403);

  const crossSchoolApi = await schoolApi("/school-not-linked/context");
  await assertStatus(crossSchoolApi, 403);
  const suspendedSchoolApi = await schoolApi("/school-context-suspended");
  await assertStatus(suspendedSchoolApi, 403);
  const noSessionSchoolApi = await schoolApi("/" + contextSchoolId, { cookie: "" });
  await assertStatus(noSessionSchoolApi, 401);

  const adminSchoolUpdate = await schoolApi("/school-context-admin", {
    method: "PATCH",
    body: { name: "Admin Context School Updated", contactEmail: "ADMIN@EXAMPLE.COM" },
    origin: origin
  });
  await assertStatus(adminSchoolUpdate, 200);
  const updatedAdminSchool = await adminSchoolUpdate.json();
  assert.equal(updatedAdminSchool.school.name, "Admin Context School Updated");
  const schoolApiAuditResponse = await request("/__test/school-api-audit?schoolId=school-context-admin", {
    headers: { "x-classbridge-test-control": controlToken }
  });
  await assertStatus(schoolApiAuditResponse, 200);
  const schoolApiAudit = await schoolApiAuditResponse.json();
  assert.equal(schoolApiAudit.audit_count, 1);
  assert.equal(schoolApiAudit.events[0].action, "school.updated");
  assert.deepEqual(JSON.parse(schoolApiAudit.events[0].metadata_json).fields, ["contact_email", "name"]);
  const teacherSchoolUpdate = await schoolApi("/" + contextSchoolId, {
    method: "PATCH",
    body: { name: "Should Not Update" },
    origin: origin
  });
  await assertStatus(teacherSchoolUpdate, 403);

  const schoolApiEvidence = {
    schoolCreationStatus: schoolCreationViaApi.status,
    activeContextStatus: activeSchoolApiContext.status,
    schoolReadStatus: activeSchoolRead.status,
    adminMembershipListStatus: schoolAdminMembershipList.status,
    teacherMembershipListStatus: teacherMembershipList.status,
    crossSchoolStatus: crossSchoolApi.status,
    suspendedSchoolStatus: suspendedSchoolApi.status,
    missingSessionStatus: noSessionSchoolApi.status,
    adminUpdateStatus: adminSchoolUpdate.status,
    auditEventCount: schoolApiAudit.audit_count,
    teacherUpdateStatus: teacherSchoolUpdate.status
  };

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
    body: JSON.stringify({ email, password: testPassword })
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

  // Exercise invitation acceptance through a real Better Auth session and
  // the actual Worker env.DB.batch binding in isolated local D1.
  const inviteeEmail = `invited-user-${Date.now()}@example.invalid`;
  const inviteeSignup = await request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Invitation Integration User", email: inviteeEmail, password: testPassword })
  });
  await assertStatus(inviteeSignup, 200);
  const inviteePayload = await inviteeSignup.json();
  const inviteeCookie = inviteeSignup.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");

  const invitationToken = "I".repeat(43);
  const invitationSeed = await request("/__test/seed-invitation", {
    method: "POST",
    headers: { "content-type": "application/json", "x-classbridge-test-control": controlToken },
    body: JSON.stringify({
      schoolId: "school-invitation-worker",
      schoolSlug: "school-invitation-worker",
      inviteeProfileId: "profile-invitation-worker",
      adminProfileId: "profile-invitation-admin",
      inviteeEmail,
      token: invitationToken
    })
  });
  await assertStatus(invitationSeed, 200);
  const seededInvitation = await invitationSeed.json();

  async function acceptInvitation() {
    return request("/__test/accept-invitation", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-classbridge-test-control": controlToken,
        cookie: inviteeCookie
      },
      body: JSON.stringify({ token: invitationToken })
    });
  }

  const unverifiedAcceptance = await acceptInvitation();
  await assertStatus(unverifiedAcceptance, 400);
  const stateAfterUnverifiedResponse = await request("/__test/invitation-state?invitationId=" + encodeURIComponent(seededInvitation.invitationId), {
    headers: { "x-classbridge-test-control": controlToken }
  });
  await assertStatus(stateAfterUnverifiedResponse, 200);
  const stateAfterUnverified = await stateAfterUnverifiedResponse.json();
  assert.equal(stateAfterUnverified.invitation_status, "pending");
  assert.equal(stateAfterUnverified.membership_status, "invited");
  assert.equal(Number(stateAfterUnverified.claim_count), 0);
  assert.equal(Number(stateAfterUnverified.audit_count), 0);

  // Complete the invitee's verification through the actual captured email
  // link before attempting invitation acceptance.
  const inviteeVerificationEmail = await capturedEmail("verification", inviteeEmail);
  const inviteeVerificationUrl = new URL(inviteeVerificationEmail.url);
  const inviteeVerificationResponse = await fetch(
    `${baseUrl}${inviteeVerificationUrl.pathname}${inviteeVerificationUrl.search}`,
    { redirect: "manual", headers: { origin } }
  );
  assert.ok([302, 303].includes(inviteeVerificationResponse.status),
    `invitee verification link should redirect, received HTTP ${inviteeVerificationResponse.status}`);
  const inviteeVerificationLocation = inviteeVerificationResponse.headers.get("location") || "";
  assert.ok(inviteeVerificationLocation);
  assert.equal(new URL(inviteeVerificationLocation, origin).origin, origin);

  const verifiedInviteeSessionResponse = await request("/api/auth/get-session", {
    headers: { cookie: inviteeCookie }
  });
  await assertStatus(verifiedInviteeSessionResponse, 200);
  const verifiedInviteeSession = await verifiedInviteeSessionResponse.json();
  assert.equal(verifiedInviteeSession.user.email, inviteeEmail);
  assert.equal(verifiedInviteeSession.user.emailVerified, true,
    "invitation acceptance fixture must be verified through the actual email link");

  const auditFault = async (action) => {
    const response = await request("/__test/invitation-audit-fault", {
      method: "POST",
      headers: { "content-type": "application/json", "x-classbridge-test-control": controlToken },
      body: JSON.stringify({ action })
    });
    await assertStatus(response, 200);
  };
  await auditFault("install");
  const failedAcceptance = await acceptInvitation();
  await assertStatus(failedAcceptance, 400);
  const stateAfterFailedBatchResponse = await request("/__test/invitation-state?invitationId=" + encodeURIComponent(seededInvitation.invitationId), {
    headers: { "x-classbridge-test-control": controlToken }
  });
  await assertStatus(stateAfterFailedBatchResponse, 200);
  const stateAfterFailedBatch = await stateAfterFailedBatchResponse.json();
  assert.equal(stateAfterFailedBatch.invitation_status, "pending");
  assert.equal(stateAfterFailedBatch.membership_status, "invited");
  assert.equal(stateAfterFailedBatch.auth_user_id, null);
  assert.equal(Number(stateAfterFailedBatch.claim_count), 0);
  assert.equal(Number(stateAfterFailedBatch.audit_count), 0);
  await auditFault("remove");

  const invitationAttempts = await Promise.all([acceptInvitation(), acceptInvitation()]);
  const successfulAcceptances = invitationAttempts.filter((response) => response.status === 200);
  assert.equal(successfulAcceptances.length, 1,
    `exactly one Worker-bound D1 invitation acceptance should win; received ${invitationAttempts.map((response) => response.status).join(", ")}`);
  const invitationStateResponse = await request("/__test/invitation-state?invitationId=" + encodeURIComponent(seededInvitation.invitationId), {
    headers: { "x-classbridge-test-control": controlToken }
  });
  await assertStatus(invitationStateResponse, 200);
  const invitationState = await invitationStateResponse.json();
  assert.equal(invitationState.invitation_status, "accepted");
  assert.equal(invitationState.membership_status, "active");
  assert.equal(invitationState.auth_user_id, inviteePayload.user.id);
  assert.equal(invitationState.profile_id, "profile-invitation-worker");
  assert.equal(Number(invitationState.audit_count), 1);
  assert.equal(Number(invitationState.claim_count), 1);

  const reusedInvitation = await acceptInvitation();
  await assertStatus(reusedInvitation, 400);
  const stateAfterReuseResponse = await request("/__test/invitation-state?invitationId=" + encodeURIComponent(seededInvitation.invitationId), {
    headers: { "x-classbridge-test-control": controlToken }
  });
  await assertStatus(stateAfterReuseResponse, 200);
  const stateAfterReuse = await stateAfterReuseResponse.json();
  assert.equal(Number(stateAfterReuse.audit_count), 1);
  assert.equal(Number(stateAfterReuse.claim_count), 1);

  const invitationAcceptanceEvidence = {
    unverifiedAttemptStatus: unverifiedAcceptance.status,
    injectedAuditFailureStatus: failedAcceptance.status,
    stateAfterInjectedFailure: stateAfterFailedBatch,
    concurrentStatuses: invitationAttempts.map((response) => response.status),
    finalState: invitationState,
    replayStatus: reusedInvitation.status
  };

  // Verify first-admin onboarding against the real isolated Worker-bound D1.
  const onboardingRequest = async (slug, extra = {}) => request("/__test/create-school", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-classbridge-test-control": controlToken,
      cookie: inviteeCookie
    },
    body: JSON.stringify({
      name: "Bright Future Academy",
      slug,
      address: "Abeokuta, Ogun State",
      contactPhone: "+234 801 234 5678",
      ...extra
    })
  });
  const onboardedSchoolResponse = await onboardingRequest("bright-future-academy");
  await assertStatus(onboardedSchoolResponse, 201);
  const onboardedSchool = await onboardedSchoolResponse.json();
  assert.equal(onboardedSchool.school.slug, "bright-future-academy");
  assert.equal(onboardedSchool.membership.role, "school_admin");
  assert.equal(onboardedSchool.membership.status, "active");

  const onboardingState = async (slug) => {
    const response = await request("/__test/school-onboarding-state?slug=" + encodeURIComponent(slug), {
      headers: { "x-classbridge-test-control": controlToken }
    });
    await assertStatus(response, 200);
    return response.json();
  };
  const initialOnboardingState = await onboardingState("bright-future-academy");
  assert.equal(Number(initialOnboardingState.school_count), 1);
  assert.equal(Number(initialOnboardingState.admin_count), 1);
  assert.equal(Number(initialOnboardingState.audit_count), 1);

  const forgedOnboarding = await onboardingRequest("forged-onboarding-school", {
    role: "school_admin",
    profileId: "attacker-profile"
  });
  await assertStatus(forgedOnboarding, 400);

  const duplicateSlug = await onboardingRequest("bright-future-academy");
  await assertStatus(duplicateSlug, 409);

  const onboardingAuditFault = async (action) => {
    const response = await request("/__test/school-onboarding-audit-fault", {
      method: "POST",
      headers: { "content-type": "application/json", "x-classbridge-test-control": controlToken },
      body: JSON.stringify({ action })
    });
    await assertStatus(response, 200);
  };
  await onboardingAuditFault("install");
  const failedOnboardingBatch = await onboardingRequest("school-onboarding-rollback");
  await assertStatus(failedOnboardingBatch, 503);
  await onboardingAuditFault("remove");
  const rolledBackOnboardingState = await onboardingState("school-onboarding-rollback");
  assert.equal(Number(rolledBackOnboardingState.school_count), 0);
  assert.equal(Number(rolledBackOnboardingState.admin_count), 0);
  assert.equal(Number(rolledBackOnboardingState.audit_count), 0);

  const schoolOnboardingEvidence = {
    createdSchool: onboardedSchool.school,
    initialAdmin: onboardedSchool.membership,
    initialState: initialOnboardingState,
    forgedAuthorityStatus: forgedOnboarding.status,
    duplicateSlugStatus: duplicateSlug.status,
    injectedAuditFailureStatus: failedOnboardingBatch.status,
    rollbackState: rolledBackOnboardingState
  };

  // Exercise tenant-scoped student creation, roster reads, updates and audit
  // writes through the test-only Worker using the actual isolated D1 binding.
  const studentApi = (path, options = {}) => request("/__test/student-api" + path, {
    ...options,
    headers: {
      "x-classbridge-test-control": controlToken,
      cookie: inviteeCookie,
      ...(options.headers || {})
    }
  });
  const studentSchoolId = onboardedSchool.school.id;
  const studentCreateResponse = await studentApi("/schools/" + encodeURIComponent(studentSchoolId) + "/students", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      admissionNumber: "BFA-INT-001",
      firstName: "Integration",
      middleName: "Student",
      lastName: "Record",
      dateOfBirth: "2015-04-10"
    })
  });
  await assertStatus(studentCreateResponse, 201);
  const createdStudent = (await studentCreateResponse.json()).student;
  assert.equal(createdStudent.admission_number, "BFA-INT-001");
  assert.equal(createdStudent.first_name, "Integration");

  const studentRosterResponse = await studentApi("/schools/" + encodeURIComponent(studentSchoolId) + "/students?limit=20");
  await assertStatus(studentRosterResponse, 200);
  const studentRoster = await studentRosterResponse.json();
  assert.ok(studentRoster.students.some((row) => row.id === createdStudent.id));

  const studentReadResponse = await studentApi("/schools/" + encodeURIComponent(studentSchoolId) + "/students/" + encodeURIComponent(createdStudent.id));
  await assertStatus(studentReadResponse, 200);
  assert.equal((await studentReadResponse.json()).student.id, createdStudent.id);

  const forgedStudentResponse = await studentApi("/schools/" + encodeURIComponent(studentSchoolId) + "/students", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      admissionNumber: "BFA-INT-002", firstName: "Forged", lastName: "Role",
      role: "school_admin", schoolId: "another-school"
    })
  });
  await assertStatus(forgedStudentResponse, 400);

  const studentUpdateResponse = await studentApi("/schools/" + encodeURIComponent(studentSchoolId) + "/students/" + encodeURIComponent(createdStudent.id), {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ firstName: "Updated Integration" })
  });
  await assertStatus(studentUpdateResponse, 200);
  assert.equal((await studentUpdateResponse.json()).student.first_name, "Updated Integration");

  const studentAuditResponse = await request("/__test/student-api-audit?schoolId=" + encodeURIComponent(studentSchoolId), {
    headers: { "x-classbridge-test-control": controlToken }
  });
  await assertStatus(studentAuditResponse, 200);
  const studentAudit = await studentAuditResponse.json();
  assert.equal(studentAudit.count, 2, "student create and update must each persist one audit event");
  for (const event of studentAudit.events) {
    assert.ok(event.action === "student.created" || event.action === "student.updated");
    const metadata = JSON.parse(event.metadata_json);
    assert.ok(Array.isArray(metadata.fields));
    assert.equal(JSON.stringify(metadata).includes("Integration"), false,
      "audit metadata must contain field names, not submitted student values");
  }

  const studentApiEvidence = {
    createStatus: studentCreateResponse.status,
    rosterStatus: studentRosterResponse.status,
    readStatus: studentReadResponse.status,
    forgedAuthorityStatus: forgedStudentResponse.status,
    updateStatus: studentUpdateResponse.status,
    auditCount: studentAudit.count
  };

  const resetRequest = await request("/api/auth/request-password-reset", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, redirectTo: origin + "/reset" })
  });
  await assertStatus(resetRequest, 200);

  const resetEmail = await capturedEmail("reset", email);
  assert.ok(resetEmail.token.length > 10);

  const newPassword = ["ClassBridge", "Reset", "Pass", 456, "!"].join("-");
  const resetResponse = await request("/api/auth/reset-password", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ newPassword, token: resetEmail.token })
  });
  await assertStatus(resetResponse, 200);

  const replayResponse = await request("/api/auth/reset-password", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ newPassword: testPassword, token: resetEmail.token })
  });
  assert.notEqual(replayResponse.status, 200, "a consumed reset token must not be reusable");

  const newPasswordSignIn = await request("/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: newPassword })
  });
  await assertStatus(newPasswordSignIn, 200);

  const expiredResetRequest = await request("/api/auth/request-password-reset", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, redirectTo: origin + "/reset" })
  });
  await assertStatus(expiredResetRequest, 200);
  const expiredResetEmail = await capturedEmail("reset", email);
  await new Promise((resolve) => setTimeout(resolve, 11_000));

  const expiredResetResponse = await request("/api/auth/reset-password", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ newPassword: testPassword, token: expiredResetEmail.token })
  });
  assert.notEqual(expiredResetResponse.status, 200, "an expired reset token must be rejected");

  // Expiry is isolated to this fixture: its signup request receives a
  // one-second verification TTL while normal verification links use 120s.
  const expiredVerificationEmailAddress = `expired-verification-${Date.now()}@example.invalid`;
  const expiredVerificationSignup = await request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "Expired Verification Fixture",
      email: expiredVerificationEmailAddress,
      password: testPassword
    })
  });
  await assertStatus(expiredVerificationSignup, 200);
  const expiredVerificationEmail = await capturedEmail("verification", expiredVerificationEmailAddress);
  await new Promise((resolve) => setTimeout(resolve, 1_200));
  const expiredVerificationUrl = new URL(expiredVerificationEmail.url);
  const expiredVerificationResponse = await fetch(
    `${baseUrl}${expiredVerificationUrl.pathname}${expiredVerificationUrl.search}`,
    { redirect: "manual", headers: { origin } }
  );
  const verificationRedirect = expiredVerificationResponse.headers.get("location") || "";
  assert.ok(
    verificationRedirect.toLowerCase().includes("invalid_token") ||
    verificationRedirect.toLowerCase().includes("invalid-token") ||
    verificationRedirect.toLowerCase().includes("token_expired"),
    `expired verification token should redirect with an invalid-token error, received ${expiredVerificationResponse.status} ${verificationRedirect}`
  );

  // Database-backed rate limiting must persist across request-scoped auth instances.
  const rateLimitIp = "198.51.100.77";
  const rateLimitStatuses = [];
  for (let attempt = 0; attempt < 6; attempt++) {
    const response = await request("/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": rateLimitIp
      },
      body: JSON.stringify({
        email: `rate-limit-${attempt}@example.invalid`,
        password: testPassword
      })
    });
    rateLimitStatuses.push(response.status);
  }
  assert.equal(rateLimitStatuses.slice(0, 5).some((status) => status === 429), false,
    `first five sign-in attempts should be within the configured limit: ${rateLimitStatuses.join(", ")}`);
  assert.equal(rateLimitStatuses[5], 429,
    `sixth sign-in attempt should be rate limited: ${rateLimitStatuses.join(", ")}`);

  process.stdout.write(JSON.stringify({
    status: "passed",
    migration: "Better Auth schema created through the real local Worker env.DB binding",
    registration: "passed",
    sessionLookup: "passed",
    cookieAttributes: "Secure, HttpOnly, SameSite=Lax",
    expiry: "expired session rejected",
    logout: "revoked session rejected",
    verification: "captured link followed successfully; verified session confirmed; expired token rejected",
    passwordReset: "captured email; token consumed once; expired reset token rejected",
    operationFailureRecovery: failureRecovery,
    invitationAcceptance: invitationAcceptanceEvidence,
    schoolOnboarding: schoolOnboardingEvidence,
    schoolApi: schoolApiEvidence,\n    studentApi: studentApiEvidence,
    target: "Wrangler local D1 only; no remote D1 access"
  }, null, 2) + "\n");
} catch (error) {
  process.stderr.write(`Local Better Auth D1 integration failed: ${error.stack || error}\n`);
  process.exitCode = 1;
} finally {
  if (child && (started || child.exitCode === null)) {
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
