import { requirePermission } from "./authorization.mjs";
import {
  createInvitationSecret,
  normalizeInvitationEmail
} from "./invitation-security.mjs";

const DEFAULT_EXPIRY_MS = 48 * 60 * 60 * 1000;
const MAX_EXPIRY_MS = 48 * 60 * 60 * 1000;

function resultChanges(result) {
  return Number(result?.meta?.changes ?? result?.changes ?? 0);
}

/**
 * Create an invitation for an existing invited membership.
 * access must be resolved from the authenticated server-side school context.
 * The raw token is returned once and must be delivered out-of-band by a
 * verified email provider; this service never logs or persists it.
 */
export async function createSchoolInvitation({
  db,
  access,
  membershipId,
  email,
  requestId = null,
  now = new Date().toISOString(),
  expiresInMs = DEFAULT_EXPIRY_MS,
  idFactory = () => crypto.randomUUID(),
  secretFactory = createInvitationSecret
} = {}) {
  const permission = requirePermission(access, "memberships:manage");
  if (!permission.allowed) return { ok: false, status: 403, error: "forbidden" };
  if (!db?.prepare || typeof membershipId !== "string" || !membershipId) {
    return { ok: false, status: 400, error: "invalid_invitation_request" };
  }
  const invitedEmail = normalizeInvitationEmail(email);
  if (!invitedEmail || !Number.isInteger(expiresInMs) ||
      expiresInMs < 60_000 || expiresInMs > MAX_EXPIRY_MS) {
    return { ok: false, status: 400, error: "invalid_invitation_request" };
  }

  let target;
  try {
    target = await db.prepare(
      "SELECT sm.id, sm.school_id, sm.profile_id, sm.status AS membership_status, p.email AS profile_email, s.status AS school_status FROM school_memberships sm JOIN profiles p ON p.id = sm.profile_id JOIN schools s ON s.id = sm.school_id WHERE sm.id = ? AND sm.school_id = ? LIMIT 1"
    ).bind(membershipId, permission.schoolId).first();
  } catch {
    return { ok: false, status: 503, error: "invitation_service_unavailable" };
  }
  if (!target || target.membership_status !== "invited" || target.school_status !== "active") {
    return { ok: false, status: 404, error: "invited_membership_not_found" };
  }
  const storedEmail = normalizeInvitationEmail(target.profile_email);
  if (storedEmail && storedEmail !== invitedEmail) {
    return { ok: false, status: 409, error: "invitation_email_must_match_profile" };
  }

  let secret;
  try {
    secret = await secretFactory();
  } catch {
    return { ok: false, status: 503, error: "invitation_service_unavailable" };
  }
  const invitationId = idFactory();
  const expiresAt = new Date(Date.parse(now) + expiresInMs).toISOString();
  const metadata = JSON.stringify({ invitation_id: invitationId });
  try {
    await db.batch([
      db.prepare(
        "INSERT INTO school_invitations (id, school_id, membership_id, invited_email, token_hash, status, created_by_membership_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?)"
      ).bind(invitationId, permission.schoolId, membershipId, invitedEmail,
        secret.tokenHash, permission.membershipId, now, expiresAt),
      db.prepare(
        "INSERT INTO audit_logs (id, school_id, actor_membership_id, action, entity_type, entity_id, request_id, metadata_json, created_at) VALUES (?, ?, ?, 'membership.invitation_created', 'school_invitation', ?, ?, ?, ?)"
      ).bind(idFactory(), permission.schoolId, permission.membershipId,
        invitationId, requestId, metadata, now)
    ]);
  } catch (error) {
    const message = String(error?.message || "");
    return {
      ok: false,
      status: message.includes("UNIQUE") ? 409 : 503,
      error: message.includes("UNIQUE") ? "pending_invitation_already_exists" : "invitation_service_unavailable"
    };
  }
  return {
    ok: true,
    status: 201,
    invitation: { id: invitationId, email: invitedEmail, expiresAt },
    token: secret.token
  };
}

/** Revoke a pending invitation without deleting its audit history. */
export async function revokeSchoolInvitation({
  db,
  access,
  invitationId,
  requestId = null,
  now = new Date().toISOString(),
  idFactory = () => crypto.randomUUID()
} = {}) {
  const permission = requirePermission(access, "memberships:manage");
  if (!permission.allowed) return { ok: false, status: 403, error: "forbidden" };
  if (!db?.prepare || typeof invitationId !== "string" || !invitationId) {
    return { ok: false, status: 400, error: "invalid_invitation_request" };
  }

  try {
    const invitation = await db.prepare(
      "SELECT id, school_id, status FROM school_invitations WHERE id = ? AND school_id = ? LIMIT 1"
    ).bind(invitationId, permission.schoolId).first();
    if (!invitation || invitation.status !== "pending") {
      return { ok: false, status: 404, error: "pending_invitation_not_found" };
    }
    const results = await db.batch([
      db.prepare(
        "UPDATE school_invitations SET status = 'revoked', revoked_at = ? WHERE id = ? AND school_id = ? AND status = 'pending'"
      ).bind(now, invitationId, permission.schoolId),
      db.prepare(
        "INSERT INTO audit_logs (id, school_id, actor_membership_id, action, entity_type, entity_id, request_id, metadata_json, created_at) SELECT ?, ?, ?, 'membership.invitation_revoked', 'school_invitation', ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM school_invitations WHERE id = ? AND school_id = ? AND status = 'revoked' AND revoked_at = ?)"
      ).bind(idFactory(), permission.schoolId, permission.membershipId,
        invitationId, requestId, JSON.stringify({ invitation_id: invitationId }), now,
        invitationId, permission.schoolId, now)
    ]);
    if (Array.isArray(results) && resultChanges(results[0]) !== 1) {
      return { ok: false, status: 409, error: "invitation_state_changed" };
    }
    return { ok: true, status: 200, invitationId, invitationStatus: "revoked" };
  } catch {
    return { ok: false, status: 503, error: "invitation_service_unavailable" };
  }
}
