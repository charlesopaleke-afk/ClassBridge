import { resolveSchoolAccess } from "./authorization.mjs";

/**
 * Resolve Better Auth's global user ID through an application-owned identity
 * link, then verify the linked profile's active membership in the selected
 * school. Identity links are created only by trusted invitation/account-linking
 * workflows, never from browser-provided profile data.
 */
export async function resolveAuthenticatedSchoolContext({ auth, request, db, selectedSchoolId }) {
  if (!auth?.api || typeof auth.api.getSession !== "function" ||
      !request?.headers || !db?.prepare ||
      typeof selectedSchoolId !== "string" || !selectedSchoolId.trim()) {
    return { ok: false, status: 401, error: "unauthorized" };
  }

  let authResult;
  try {
    authResult = await auth.api.getSession({ headers: request.headers });
  } catch {
    return { ok: false, status: 401, error: "unauthorized" };
  }

  const authUserId = authResult?.user?.id;
  if (typeof authUserId !== "string" || !authUserId.trim() || !authResult?.session) {
    return { ok: false, status: 401, error: "unauthorized" };
  }

  let membership;
  try {
    membership = await db.prepare(
      "SELECT sm.id, sm.school_id, sm.profile_id, sm.role, sm.status, s.status AS school_status FROM auth_identity_links ail JOIN school_memberships sm ON sm.profile_id = ail.profile_id JOIN schools s ON s.id = sm.school_id WHERE ail.auth_user_id = ? AND sm.school_id = ? LIMIT 1"
    ).bind(authUserId, selectedSchoolId).first();
  } catch {
    return { ok: false, status: 503, error: "authorization_unavailable" };
  }

  if (!membership || membership.status !== "active" || membership.school_status !== "active") {
    return { ok: false, status: 403, error: "active_school_membership_required" };
  }

  const profileId = membership.profile_id;
  const access = resolveSchoolAccess({ profileId, schoolId: selectedSchoolId, memberships: [membership] });
  if (!access.allowed) return { ok: false, status: 403, error: access.reason };

  return {
    ok: true,
    authUserId,
    profileId,
    sessionId: typeof authResult.session.id === "string" ? authResult.session.id : null,
    access
  };
}
