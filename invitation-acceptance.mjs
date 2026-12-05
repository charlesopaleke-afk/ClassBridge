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
 * All writes run in one D1 batch. The final CHECK-backed sentinel insert
 * forces a SQL error (and therefore batch rollback) if any expected state
 * was not reached. Migration 0008 provides the sentinel table.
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
    now: Date.parse(now)
  });
  if (!validation.ok) return genericFailure();

  // Fast conflict check for a safe public error. Unique constraints on both
  // columns remain the authoritative race-safe protection inside the batch.
  try {
    const existing = await db.prepare(
      "SELECT auth_user_id, profile_id FROM auth_identity_links WHERE auth_user_id = ? OR profile_id = ? LIMIT 1"
    ).bind(sessionUser.id, invitation.profile_id).first();
    if (existing) return genericFailure();
  } catch {
    return { ok: false, status: 503, error: "invitation_service_unavailable" };
  }

  const identityLinkId = idFactory();
  const auditId = idFactory();
  const guardId = idFactory();
  const acceptedAt = now;
  const metadata = JSON.stringify({ invitation_id: invitation.id });
  let results;
  try {
    results = await db.batch([
      // Claim is conditional on the token, expiry, pending state and live scope.
      db.prepare(
        "UPDATE school_invitations SET status = 'accepted', accepted_at = ? WHERE id = ? AND token_hash = ? AND status = 'pending' AND expires_at > ? AND EXISTS (SELECT 1 FROM school_memberships sm JOIN schools s ON s.id = sm.school_id WHERE sm.id = school_invitations.membership_id AND sm.school_id = school_invitations.school_id AND sm.status = 'invited' AND s.status = 'active')"
      ).bind(acceptedAt, invitation.id, tokenHash, now),
      // Unique constraints reject either side of a conflicting identity map.
      db.prepare(
        "INSERT INTO auth_identity_links (id, auth_user_id, profile_id, created_at) SELECT ?, ?, sm.profile_id, ? FROM school_invitations i JOIN school_memberships sm ON sm.id = i.membership_id AND sm.school_id = i.school_id JOIN schools s ON s.id = i.school_id WHERE i.id = ? AND i.status = 'accepted' AND i.accepted_at = ? AND sm.status = 'invited' AND s.status = 'active'"
      ).bind(identityLinkId, sessionUser.id, now, invitation.id, acceptedAt),
      // The role and school are unchanged; only the invited membership activates.
      db.prepare(
        "UPDATE school_memberships SET status = 'active', updated_at = ? WHERE id = ? AND school_id = ? AND status = 'invited' AND EXISTS (SELECT 1 FROM auth_identity_links ail WHERE ail.profile_id = school_memberships.profile_id AND ail.auth_user_id = ?) AND EXISTS (SELECT 1 FROM school_invitations i WHERE i.id = ? AND i.membership_id = school_memberships.id AND i.status = 'accepted' AND i.accepted_at = ?)"
      ).bind(now, invitation.membership_id, invitation.school_id,
        sessionUser.id, invitation.id, acceptedAt),
      // Audit is inserted only after the membership and identity link exist.
      db.prepare(
        "INSERT INTO audit_logs (id, school_id, actor_membership_id, action, entity_type, entity_id, request_id, metadata_json, created_at) SELECT ?, i.school_id, i.membership_id, 'membership.invitation_accepted', 'school_invitation', i.id, NULL, ?, ? FROM school_invitations i JOIN school_memberships sm ON sm.id = i.membership_id AND sm.school_id = i.school_id JOIN auth_identity_links ail ON ail.profile_id = sm.profile_id WHERE i.id = ? AND i.status = 'accepted' AND i.accepted_at = ? AND sm.status = 'active' AND ail.auth_user_id = ?"
      ).bind(auditId, metadata, now, invitation.id, acceptedAt, sessionUser.id),
      // CHECK(passed=1) deliberately aborts and rolls back the entire batch
      // if even one expected state is missing.
      db.prepare(
        "INSERT INTO invitation_acceptance_checks (id, passed, created_at) VALUES (?, CASE WHEN EXISTS (SELECT 1 FROM school_invitations i JOIN school_memberships sm ON sm.id = i.membership_id AND sm.school_id = i.school_id JOIN schools s ON s.id = i.school_id JOIN auth_identity_links ail ON ail.profile_id = sm.profile_id JOIN audit_logs al ON al.entity_id = i.id AND al.action = 'membership.invitation_accepted' WHERE i.id = ? AND i.status = 'accepted' AND i.accepted_at = ? AND sm.status = 'active' AND s.status = 'active' AND ail.auth_user_id = ?) THEN 1 ELSE 0 END, ?)"
      ).bind(guardId, invitation.id, acceptedAt, sessionUser.id, now),
      db.prepare("DELETE FROM invitation_acceptance_checks WHERE id = ?").bind(guardId)
    ]);
  } catch {
    // Unique conflicts, failed guards and D1 errors all fail closed. Never
    // return internal SQL errors or token details to the caller.
    return genericFailure();
  }

  if (!Array.isArray(results) || results.length !== 6 ||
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
