import { resolveSchoolAccess } from "./authorization.mjs";

/**
 * Resolve an authenticated request into one active school membership.
 * auth must be created for this request's Worker env. selectedSchoolId is
 * only a lookup constraint; the matching active membership is verified in D1.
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

  const profileId = authResult?.user?.id;
  if (typeof profileId !== "string" || !profileId.trim() || !authResult?.session) {
    return { ok: false, status: 401, error: "unauthorized" };
  }

  let membership;
  try {
    membership = await db.prepare(
      "SELECT sm.id, sm.school_id, sm.profile_id, sm.role, sm.status, s.status AS school_status FROM school_memberships sm JOIN schools s ON s.id = sm.school_id WHERE sm.profile_id = ? AND sm.school_id = ? LIMIT 1"
    ).bind(profileId, selectedSchoolId).first();
  } catch {
    return { ok: false, status: 503, error: "authorization_unavailable" };
  }

  if (!membership || membership.status !== "active" || membership.school_status !== "active") {
    return { ok: false, status: 403, error: "active_school_membership_required" };
  }

  const access = resolveSchoolAccess({ profileId, schoolId: selectedSchoolId, memberships: [membership] });
  if (!access.allowed) return { ok: false, status: 403, error: access.reason };

  return {
    ok: true,
    profileId,
    sessionId: typeof authResult.session.id === "string" ? authResult.session.id : null,
    access
  };
}
