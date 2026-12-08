// Server-side authorization primitives for ClassBridge.
// Callers must supply membership rows loaded from D1 for the authenticated
// profile. Never pass client-supplied role, profile ID, or membership data.
export const ROLE_PERMISSIONS = Object.freeze({
  school_admin: Object.freeze([
    'school:read', 'school:manage', 'memberships:read', 'memberships:manage',
    'academics:read', 'academics:manage', 'students:read', 'students:manage',
    'staff:read', 'staff:manage', 'results:read', 'results:enter_scores',
    'results:submit', 'results:review', 'results:approve', 'results:publish',
    'audit:read', 'parents:manage_links'
  ]),
  principal: Object.freeze([
    'school:read', 'memberships:read', 'academics:read', 'academics:manage',
    'students:read', 'students:manage', 'staff:read', 'results:read',
    'results:review', 'results:approve', 'audit:read', 'parents:manage_links'
  ]),
  head_teacher: Object.freeze([
    'school:read', 'academics:read', 'students:read', 'staff:read',
    'results:read', 'results:review'
  ]),
  teacher: Object.freeze([
    'school:read', 'academics:read', 'students:read', 'results:read',
    'results:enter_scores', 'results:submit'
  ]),
  parent: Object.freeze(['school:read', 'results:read']),
  student: Object.freeze(['school:read', 'results:read']),
  limited_support: Object.freeze(['school:read', 'academics:read'])
});

export function resolveSchoolAccess({ profileId, schoolId, memberships }) {
  if (!profileId || !schoolId || !Array.isArray(memberships)) {
    return { allowed: false, reason: 'invalid_context' };
  }

  const membership = memberships.find(row =>
    row &&
    row.profile_id === profileId &&
    row.school_id === schoolId &&
    row.status === 'active' &&
    Object.hasOwn(ROLE_PERMISSIONS, row.role)
  );

  if (!membership) return { allowed: false, reason: 'active_membership_required' };

  return Object.freeze({
    allowed: true,
    schoolId,
    profileId,
    membershipId: membership.id,
    role: membership.role,
    permissions: ROLE_PERMISSIONS[membership.role]
  });
}

export function hasPermission(access, permission) {
  return Boolean(
    access?.allowed === true &&
    typeof permission === 'string' &&
    access.permissions?.includes(permission)
  );
}

export function requirePermission(access, permission) {
  if (!hasPermission(access, permission)) {
    return { allowed: false, reason: access?.allowed ? 'permission_denied' : (access?.reason ?? 'unauthorized') };
  }
  return { allowed: true, schoolId: access.schoolId, membershipId: access.membershipId };
}
