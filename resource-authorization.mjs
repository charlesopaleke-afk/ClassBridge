import { requirePermission } from "./authorization.mjs";

function denied(reason) {
  return { allowed: false, reason };
}

/**
 * Authorize a class/subject/session resource for a teacher.
 * The assignment must be loaded from D1 by the Worker, not supplied as a
 * trusted browser claim. A null assignment class_arm_id covers all arms.
 * Non-teacher roles still require the requested role permission.
 */
export function authorizeTeacherAssignment({
  access,
  assignment,
  schoolId,
  academicSessionId,
  classId,
  classArmId = null,
  subjectId,
  permission = "students:read"
} = {}) {
  const permissionResult = requirePermission(access, permission);
  if (!permissionResult.allowed) return permissionResult;
  if (access.schoolId !== schoolId) return denied("school_scope_mismatch");

  if (access.role !== "teacher") {
    return { allowed: true, schoolId, membershipId: access.membershipId };
  }

  if (!assignment) return denied("teacher_assignment_required");
  const matches =
    assignment.school_id === schoolId &&
    assignment.teacher_membership_id === access.membershipId &&
    assignment.academic_session_id === academicSessionId &&
    assignment.class_id === classId &&
    assignment.subject_id === subjectId &&
    (assignment.class_arm_id === null || assignment.class_arm_id === classArmId);

  if (!matches) return denied("teacher_assignment_scope_mismatch");
  return {
    allowed: true,
    schoolId,
    membershipId: access.membershipId,
    assignmentId: assignment.id
  };
}

/**
 * Authorize a parent to read one child's published result.
 * The link and result status must be loaded from D1 in the requested school.
 * Parent access never includes draft, submitted or approved-but-unpublished data.
 */
export function authorizeParentStudentRead({
  access,
  link,
  schoolId,
  studentId,
  resultStatus
} = {}) {
  const permissionResult = requirePermission(access, "results:read");
  if (!permissionResult.allowed) return permissionResult;
  if (access.role !== "parent") return denied("parent_role_required");
  if (access.schoolId !== schoolId || link?.school_id !== schoolId) {
    return denied("school_scope_mismatch");
  }
  if (link.parent_profile_id !== access.profileId || link.student_id !== studentId) {
    return denied("parent_student_link_mismatch");
  }
  if (link.verification_status !== "verified") {
    return denied("verified_parent_link_required");
  }
  if (resultStatus !== "published") {
    return denied("published_result_required");
  }
  return {
    allowed: true,
    schoolId,
    membershipId: access.membershipId,
    studentId
  };
}
