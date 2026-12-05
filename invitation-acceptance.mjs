import {
  hashInvitationSecret,
  normalizeInvitationEmail,
  validateInvitationAcceptance
} from "./invitation-security.mjs";

function changes(result) {
  return Number(result?.meta?.changes ?? result?.changes ?? 0);
}

function genericFailure() {
  return { ok: false, status: 400, error: "invitation_invalid_or_unavailable" };
}

/**
 * Accept a school invitation for the authenticated, email-verified Better Auth
 * user. The caller must pass the user object returned by Better Auth's
 * validated server session, never values copied from request JSON.
 *
 * The first statement claims the pending invitation with a unique durable row.
 * Every subsequent write is conditional on that exact claim. A final
 * CHECK-backed sentinel aborts and rolls back the D1 batch if any invariant
 * is missing. Migration 0008 provides the claim and sentinel tables.
 */
export async function acceptSchoolInvitation({
  db,
  sessionUser,
  token,
  now = new Date().toISOString(),
  idFactory = () => crypto.randomUUID(),
  hashSecret = hashInvitationSecret
} = {}) {
  if (!db?.prepare || !db?.batch ||
      typeof sessionUser?.id !== "string" || !sessionUser.id.trim() ||
      sessionUser.emailVerified !== true ||
      !normalizeInvitationEmail(sessionUser.email) ||
      typeof token !== "string") {
    return genericFailure();
  }

  const nowMs = Date.parse(now);
  if (!Number.isFinite(nowMs)) return genericFailure();

  let tokenHash;
  try {
    tokenHash = await hashSecret(token);
  } catch {
    return genericFailure();
  }

  let invitation;
  try {
    invitation = await db.prepare(
      "SELECT i.id, i.school_id, i.membership_id, i.invited_email, i.status, i.expires_at, i.accepted_at, i.revoked_at, sm.status AS membership_status, sm.profile_id, s.status AS school_status FROM school_invitations i JOIN school_memberships sm ON sm.id = i.membership_id AND sm.school_id = i.school_id JOIN schools s ON s.id = i.school_id WHERE i.token_hash = ? LIMIT 1"
    ).bind(tokenHash).first();
  } catch {
    return { ok: false, status: 503, error: "invitation_service_unavailable" };
  }

  const validation = validateInvitationAcceptance({
    invitation: invitation && {
      invitedEmail: invitation.invited_email,
      status: invitation.status,
      expiresAt: invitation.expires_at,
      acceptedAt: invitation.accepted_at,
      revokedAt: invitation.revoked_at,
      membershipStatus: invitation.membership_status,
      schoolStatus: invitation.school_status
    },
    sessionUser,
    now: nowMs
  });
  if (!validation.ok) return genericFailure();

  // Fast conflict check for a safe public error. Unique constraints on both
  // identity columns remain authoritative for races across different invites.
  try {
    const existing = await db.prepare(
      "SELECT auth_user_id, profile_id FROM auth_identity_links WHERE auth_user_id = ? OR profile_id = ? LIMIT 1"
    ).bind(sessionUser.id, invitation.profile_id).first();
    if (existing) return genericFailure();
  } catch {
    return { ok: false, status: 503, error: "invitation_service_unavailable" };
  }

  const claimId = idFactory();
  const identityLinkId = idFactory();
  const auditId = idFactory();
  const guardId = idFactory();
  const acceptedAt = now;
  const metadata = JSON.stringify({ invitation_id: invitation.id });
  let results;
  try {
    results = await db.batch([
      // Exactly one request can claim a still-pending invitation.
      db.prepare(
        "INSERT INTO invitation_acceptance_claims (invitation_id, claim_id, auth_user_id, created_at) SELECT i.id, ?, ?, ? FROM school_invitations i JOIN school_memberships sm ON sm.id = i.membership_id AND sm.school_id = i.school_id JOIN schools s ON s.id = i.school_id WHERE i.id = ? AND i.token_hash = ? AND i.status = 'pending' AND i.expires_at > ? AND sm.status = 'invited' AND s.status = 'active'"
      ).bind(claimId, sessionUser.id, now, invitation.id, tokenHash, now),
      // Claim, token, expiry and live school scope must all still match.
      db.prepare(
        "UPDATE school_invitations SET status = 'accepted', accepted_at = ? WHERE id = ? AND token_hash = ? AND status = 'pending' AND expires_at > ? AND EXISTS (SELECT 1 FROM invitation_acceptance_claims c WHERE c.invitation_id = school_invitations.id AND c.claim_id = ? AND c.auth_user_id = ?)"
      ).bind(acceptedAt, invitation.id, tokenHash, now, claimId, sessionUser.id),
      // Unique constraints reject either side of a conflicting identity map.
      db.prepare(
        "INSERT INTO auth_identity_links (id, auth_user_id, profile_id, created_at) SELECT ?, ?, sm.profile_id, ? FROM school_invitations i JOIN school_memberships sm ON sm.id = i.membership_id AND sm.school_id = i.school_id JOIN schools s ON s.id = i.school_id JOIN invitation_acceptance_claims c ON c.invitation_id = i.id WHERE i.id = ? AND i.status = 'accepted' AND i.accepted_at = ? AND sm.status = 'invited' AND s.status = 'active' AND c.claim_id = ? AND c.auth_user_id = ?"
      ).bind(identityLinkId, sessionUser.id, now, invitation.id, acceptedAt, claimId, sessionUser.id),
      // The role and school are unchanged; only the invited membership activates.
      db.prepare(
        "UPDATE school_memberships SET status = 'active', updated_at = ? WHERE id = ? AND school_id = ? AND status = 'invited' AND EXISTS (SELECT 1 FROM auth_identity_links ail WHERE ail.profile_id = school_memberships.profile_id AND ail.auth_user_id = ?) AND EXISTS (SELECT 1 FROM school_invitations i JOIN invitation_acceptance_claims c ON c.invitation_id = i.id WHERE i.id = ? AND i.membership_id = school_memberships.id AND i.status = 'accepted' AND i.accepted_at = ? AND c.claim_id = ? AND c.auth_user_id = ?)"
      ).bind(now, invitation.membership_id, invitation.school_id,
        sessionUser.id, invitation.id, acceptedAt, claimId, sessionUser.id),
      // Audit is inserted only for the request that owns the unique claim.
      db.prepare(
        "INSERT INTO audit_logs (id, school_id, actor_membership_id, action, entity_type, entity_id, request_id, metadata_json, created_at) SELECT ?, i.school_id, i.membership_id, 'membership.invitation_accepted', 'school_invitation', i.id, NULL, ?, ? FROM school_invitations i JOIN school_memberships sm ON sm.id = i.membership_id AND sm.school_id = i.school_id JOIN auth_identity_links ail ON ail.profile_id = sm.profile_id JOIN invitation_acceptance_claims c ON c.invitation_id = i.id WHERE i.id = ? AND i.status = 'accepted' AND i.accepted_at = ? AND sm.status = 'active' AND ail.auth_user_id = ? AND c.claim_id = ? AND c.auth_user_id = ?"
      ).bind(auditId, metadata, now, invitation.id, acceptedAt,
        sessionUser.id, claimId, sessionUser.id),
      // CHECK(passed=1) aborts and rolls back the entire batch if any expected
      // state is missing, including ownership of this request's unique claim.
      db.prepare(
        "INSERT INTO invitation_acceptance_checks (id, passed, created_at) VALUES (?, CASE WHEN EXISTS (SELECT 1 FROM school_invitations i JOIN school_memberships sm ON sm.id = i.membership_id AND sm.school_id = i.school_id JOIN schools s ON s.id = i.school_id JOIN auth_identity_links ail ON ail.profile_id = sm.profile_id JOIN audit_logs al ON al.id = ? AND al.entity_id = i.id AND al.action = 'membership.invitation_accepted' AND al.actor_membership_id = i.membership_id JOIN invitation_acceptance_claims c ON c.invitation_id = i.id WHERE i.id = ? AND i.status = 'accepted' AND i.accepted_at = ? AND sm.status = 'active' AND s.status = 'active' AND ail.auth_user_id = ? AND c.claim_id = ? AND c.auth_user_id = ?) THEN 1 ELSE 0 END, ?)"
      ).bind(guardId, invitation.id, acceptedAt, sessionUser.id, auditId, claimId, sessionUser.id, now),
      db.prepare("DELETE FROM invitation_acceptance_checks WHERE id = ?").bind(guardId)
    ]);
  } catch {
    // Unique conflicts, failed guards and D1 errors all fail closed. Never
    // return internal SQL errors or token details to the caller.
    return genericFailure();
  }

  if (!Array.isArray(results) || results.length !== 7 ||
      results.some(result => changes(result) !== 1)) {
    return genericFailure();
  }

  return {
    ok: true,
    status: 200,
    membershipId: invitation.membership_id,
    schoolId: invitation.school_id
  };
}
