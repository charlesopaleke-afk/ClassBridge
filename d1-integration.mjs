import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";

const PRODUCTION_DATABASE_ID = "78ae0166-0939-442b-ae17-987d12c8a5fc";
const EXPECTED_MIGRATIONS = [
  "0001_initial",
  "0002_assessments_and_results",
  "0003_result_integrity_guards",
  "0004_publication_version_guard",
  "0005_score_edit_stage_guard",
  "0006_auth_identity_links",
  "0007_school_invitations",
  "0008_invitation_acceptance_guard"
];

function required(name) {
  const value = process.env[name];
  if (!value?.trim()) throw new Error("Missing required environment variable: " + name);
  return value.trim();
}

const accountId = required("CLOUDFLARE_ACCOUNT_ID");
const apiToken = required("CLOUDFLARE_API_TOKEN");
const databaseId = required("CLASSBRIDGE_D1_TEST_DATABASE_ID");
if (databaseId === PRODUCTION_DATABASE_ID) {
  throw new Error("Refusing to run integration tests against the production ClassBridge database");
}

const accountBase = "/accounts/" + accountId;
const endpoint = accountBase + "/d1/database/" + databaseId + "/query";

async function verifyTargetDatabase() {
  const response = await fetch("https://api.cloudflare.com/client/v4" + accountBase + "/d1/database/" + databaseId, {
    headers: { authorization: "Bearer " + apiToken }
  });
  const payload = await response.json();
  if (!response.ok || payload.success !== true ||
      !payload.result?.name?.startsWith("classbridge-integration-")) {
    throw new Error("Integration tests are allowed only on a dedicated classbridge-integration-* D1 database");
  }
}

async function d1(body) {
  const response = await fetch("https://api.cloudflare.com/client/v4" + endpoint, {
    method: "POST",
    headers: {
      authorization: "Bearer " + apiToken,
      "content-type": "application/json"
    },
    body: JSON.stringify(body)
  });
  const payload = await response.json();
  if (!response.ok || payload.success !== true) {
    const detail = JSON.stringify(payload.errors || payload);
    throw new Error("Cloudflare D1 query failed (" + response.status + "): " + detail.slice(0, 1200));
  }
  return payload;
}

async function query(sql, params = []) {
  return d1({ sql, params });
}

async function batch(statements) {
  return d1({ batch: statements });
}

function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}

function buildAcceptanceBatch({ prefix, authUserId, invitationId, membershipId, schoolId, tokenHash, now, failGuard = false }) {
  const claimId = prefix + "-claim";
  const identityId = prefix + "-identity";
  const auditId = prefix + "-audit";
  const guardId = prefix + "-guard";
  const statements = [
    {
      sql: "INSERT INTO invitation_acceptance_claims (invitation_id, claim_id, auth_user_id, created_at) SELECT i.id, ?, ?, ? FROM school_invitations i JOIN school_memberships sm ON sm.id = i.membership_id AND sm.school_id = i.school_id JOIN schools s ON s.id = i.school_id WHERE i.id = ? AND i.token_hash = ? AND i.status = 'pending' AND i.expires_at > ? AND sm.status = 'invited' AND s.status = 'active'",
      params: [claimId, authUserId, now, invitationId, tokenHash, now]
    },
    {
      sql: "UPDATE school_invitations SET status = 'accepted', accepted_at = ? WHERE id = ? AND token_hash = ? AND status = 'pending' AND expires_at > ? AND EXISTS (SELECT 1 FROM invitation_acceptance_claims c WHERE c.invitation_id = school_invitations.id AND c.claim_id = ? AND c.auth_user_id = ?)",
      params: [now, invitationId, tokenHash, now, claimId, authUserId]
    },
    {
      sql: "INSERT INTO auth_identity_links (id, auth_user_id, profile_id, created_at) SELECT ?, ?, sm.profile_id, ? FROM school_invitations i JOIN school_memberships sm ON sm.id = i.membership_id AND sm.school_id = i.school_id JOIN schools s ON s.id = i.school_id JOIN invitation_acceptance_claims c ON c.invitation_id = i.id WHERE i.id = ? AND i.status = 'accepted' AND i.accepted_at = ? AND sm.status = 'invited' AND s.status = 'active' AND c.claim_id = ? AND c.auth_user_id = ?",
      params: [identityId, authUserId, now, invitationId, now, claimId, authUserId]
    },
    {
      sql: "UPDATE school_memberships SET status = 'active', updated_at = ? WHERE id = ? AND school_id = ? AND status = 'invited' AND EXISTS (SELECT 1 FROM auth_identity_links ail WHERE ail.profile_id = school_memberships.profile_id AND ail.auth_user_id = ?) AND EXISTS (SELECT 1 FROM school_invitations i JOIN invitation_acceptance_claims c ON c.invitation_id = i.id WHERE i.id = ? AND i.membership_id = school_memberships.id AND i.status = 'accepted' AND i.accepted_at = ? AND c.claim_id = ? AND c.auth_user_id = ?)",
      params: [now, membershipId, schoolId, authUserId, invitationId, now, claimId, authUserId]
    }
  ];

  if (failGuard) {
    statements.push({
      sql: "INSERT INTO invitation_acceptance_checks (id, passed, created_at) VALUES (?, 0, ?)",
      params: [guardId, now]
    });
    return statements;
  }

  statements.push({
    sql: "INSERT INTO audit_logs (id, school_id, actor_membership_id, action, entity_type, entity_id, request_id, metadata_json, created_at) SELECT ?, i.school_id, i.membership_id, 'membership.invitation_accepted', 'school_invitation', i.id, NULL, ?, ? FROM school_invitations i JOIN school_memberships sm ON sm.id = i.membership_id AND sm.school_id = i.school_id JOIN auth_identity_links ail ON ail.profile_id = sm.profile_id JOIN invitation_acceptance_claims c ON c.invitation_id = i.id WHERE i.id = ? AND i.status = 'accepted' AND i.accepted_at = ? AND sm.status = 'active' AND ail.auth_user_id = ? AND c.claim_id = ? AND c.auth_user_id = ?",
    params: [auditId, JSON.stringify({ invitation_id: invitationId }), now, invitationId, now, authUserId, claimId, authUserId]
  });
  statements.push({
    sql: "INSERT INTO invitation_acceptance_checks (id, passed, created_at) VALUES (?, CASE WHEN EXISTS (SELECT 1 FROM school_invitations i JOIN school_memberships sm ON sm.id = i.membership_id AND sm.school_id = i.school_id JOIN schools s ON s.id = i.school_id JOIN auth_identity_links ail ON ail.profile_id = sm.profile_id JOIN audit_logs al ON al.id = ? AND al.entity_id = i.id AND al.action = 'membership.invitation_accepted' AND al.actor_membership_id = i.membership_id JOIN invitation_acceptance_claims c ON c.invitation_id = i.id WHERE i.id = ? AND i.status = 'accepted' AND i.accepted_at = ? AND sm.status = 'active' AND s.status = 'active' AND ail.auth_user_id = ? AND c.claim_id = ? AND c.auth_user_id = ?) THEN 1 ELSE 0 END, ?)",
    params: [guardId, auditId, invitationId, now, authUserId, claimId, authUserId, now]
  });
  statements.push({
    sql: "DELETE FROM invitation_acceptance_checks WHERE id = ?",
    params: [guardId]
  });
  return statements;
}

async function verifyMigrationChain() {
  const result = await query("SELECT version FROM schema_migrations ORDER BY version");
  const versions = result.result?.[0]?.results?.map(row => row.version) || [];
  assert.deepEqual(versions, EXPECTED_MIGRATIONS, "integration D1 must have migrations 0001–0008 applied");
}

async function seedFixture(prefix) {
  const schoolId = prefix + "-school";
  const adminProfile = prefix + "-admin-profile";
  const rollbackProfile = prefix + "-rollback-profile";
  const raceProfile = prefix + "-race-profile";
  const adminMembership = prefix + "-admin-membership";
  const rollbackMembership = prefix + "-rollback-membership";
  const raceMembership = prefix + "-race-membership";
  const rollbackInvitation = prefix + "-rollback-invite";
  const raceInvitation = prefix + "-race-invite";
  const rollbackHash = hash(prefix + "-rollback-secret");
  const raceHash = hash(prefix + "-race-secret");
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

  await batch([
    {
      sql: "INSERT INTO schools (id, name, slug, status, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?)",
      params: [schoolId, "Integration Test School", prefix.toLowerCase(), createdAt, createdAt]
    },
    {
      sql: "INSERT INTO profiles (id, display_name, email, created_at, updated_at) VALUES (?, 'Integration Admin', ?, ?, ?), (?, 'Rollback Teacher', ?, ?, ?), (?, 'Concurrent Teacher', ?, ?, ?)",
      params: [adminProfile, prefix + "-admin@integration.invalid", createdAt, createdAt, rollbackProfile, prefix + "-rollback@integration.invalid", createdAt, createdAt, raceProfile, prefix + "-race@integration.invalid", createdAt, createdAt]
    },
    {
      sql: "INSERT INTO school_memberships (id, school_id, profile_id, role, status, created_at, updated_at) VALUES (?, ?, ?, 'school_admin', 'active', ?, ?), (?, ?, ?, 'teacher', 'invited', ?, ?), (?, ?, ?, 'teacher', 'invited', ?, ?)",
      params: [adminMembership, schoolId, adminProfile, createdAt, createdAt, rollbackMembership, schoolId, rollbackProfile, createdAt, createdAt, raceMembership, schoolId, raceProfile, createdAt, createdAt]
    },
    {
      sql: "INSERT INTO school_invitations (id, school_id, membership_id, invited_email, token_hash, status, created_by_membership_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?), (?, ?, ?, ?, ?, 'pending', ?, ?, ?)",
      params: [rollbackInvitation, schoolId, rollbackMembership, prefix + "-rollback@integration.invalid", rollbackHash, adminMembership, createdAt, expiresAt, raceInvitation, schoolId, raceMembership, prefix + "-race@integration.invalid", raceHash, adminMembership, createdAt, expiresAt]
    }
  ]);

  return {
    schoolId,
    rollbackMembership,
    raceMembership,
    rollbackInvitation,
    raceInvitation,
    rollbackHash,
    raceHash
  };
}

async function inspectInvitation(invitationId, membershipId, profileId) {
  const result = await query(
    "SELECT i.status AS invitation_status, sm.status AS membership_status, (SELECT COUNT(*) FROM invitation_acceptance_claims WHERE invitation_id = ?) AS claim_count, (SELECT COUNT(*) FROM auth_identity_links WHERE profile_id = ?) AS identity_count, (SELECT COUNT(*) FROM audit_logs WHERE entity_id = ? AND action = 'membership.invitation_accepted') AS audit_count FROM school_invitations i JOIN school_memberships sm ON sm.id = i.membership_id WHERE i.id = ? AND sm.id = ?",
    [invitationId, profileId, invitationId, invitationId, membershipId]
  );
  return result.result?.[0]?.results?.[0];
}

async function main() {
  await verifyTargetDatabase();
  await verifyMigrationChain();
  const prefix = "d1it-" + randomUUID().replaceAll("-", "").slice(0, 12);
  const fixture = await seedFixture(prefix);
  const now = new Date().toISOString();

  const rollbackProfile = prefix + "-rollback-auth";
  const rollbackAttempt = buildAcceptanceBatch({
    prefix: prefix + "-rollback",
    authUserId: rollbackProfile,
    invitationId: fixture.rollbackInvitation,
    membershipId: fixture.rollbackMembership,
    schoolId: fixture.schoolId,
    tokenHash: fixture.rollbackHash,
    now,
    failGuard: true
  });
  let rollbackFailed = false;
  try {
    await batch(rollbackAttempt);
  } catch (error) {
    rollbackFailed = String(error).includes("CHECK constraint failed");
  }
  assert.equal(rollbackFailed, true, "the deliberately failing CHECK sentinel must reject the D1 batch");
  const rollbackState = await inspectInvitation(fixture.rollbackInvitation, fixture.rollbackMembership, prefix + "-rollback-profile");
  assert.equal(rollbackState.invitation_status, "pending");
  assert.equal(rollbackState.membership_status, "invited");
  assert.equal(Number(rollbackState.claim_count), 0);
  assert.equal(Number(rollbackState.identity_count), 0);
  assert.equal(Number(rollbackState.audit_count), 0);

  const raceNow = new Date().toISOString();
  const attempts = [
    buildAcceptanceBatch({
      prefix: prefix + "-race-a",
      authUserId: prefix + "-auth-a",
      invitationId: fixture.raceInvitation,
      membershipId: fixture.raceMembership,
      schoolId: fixture.schoolId,
      tokenHash: fixture.raceHash,
      now: raceNow
    }),
    buildAcceptanceBatch({
      prefix: prefix + "-race-b",
      authUserId: prefix + "-auth-b",
      invitationId: fixture.raceInvitation,
      membershipId: fixture.raceMembership,
      schoolId: fixture.schoolId,
      tokenHash: fixture.raceHash,
      now: raceNow
    })
  ];
  const outcomes = await Promise.allSettled(attempts.map(statementBatch => batch(statementBatch)));
  assert.equal(outcomes.filter(item => item.status === "fulfilled").length, 1, "exactly one concurrent request must commit");
  assert.equal(outcomes.filter(item => item.status === "rejected").length, 1, "the losing request must fail closed");

  const raceState = await inspectInvitation(fixture.raceInvitation, fixture.raceMembership, prefix + "-race-profile");
  assert.equal(raceState.invitation_status, "accepted");
  assert.equal(raceState.membership_status, "active");
  assert.equal(Number(raceState.claim_count), 1);
  assert.equal(Number(raceState.identity_count), 1);
  assert.equal(Number(raceState.audit_count), 1);

  const foreignKeys = await query("PRAGMA foreign_key_check");
  assert.equal(foreignKeys.result?.[0]?.results?.length || 0, 0, "integration database must have no foreign-key violations");

  process.stdout.write(JSON.stringify({
    status: "passed",
    databaseId,
    migrationCount: EXPECTED_MIGRATIONS.length,
    rollback: "passed: all earlier writes rolled back after CHECK failure",
    concurrency: "passed: one winner, one loser, one claim, one identity link, one audit event",
    foreignKeyCheck: "passed",
    fixturePrefix: prefix
  }, null, 2) + "\n");
}

main().catch(error => {
  process.stderr.write("Cloudflare D1 integration test failed: " + error.message + "\n");
  process.exitCode = 1;
});
