import test from "node:test";
import assert from "node:assert/strict";
import { resolveSchoolAccess } from "./authorization.mjs";
import {
  authorizeParentStudentRead,
  authorizeTeacherAssignment
} from "./resource-authorization.mjs";

const memberships = [
  { id: "teacher-membership", school_id: "school-a", profile_id: "teacher-profile", role: "teacher", status: "active" },
  { id: "parent-membership", school_id: "school-a", profile_id: "parent-profile", role: "parent", status: "active" },
  { id: "admin-membership", school_id: "school-a", profile_id: "admin-profile", role: "school_admin", status: "active" }
];

const teacher = resolveSchoolAccess({ profileId: "teacher-profile", schoolId: "school-a", memberships });
const parent = resolveSchoolAccess({ profileId: "parent-profile", schoolId: "school-a", memberships });
const admin = resolveSchoolAccess({ profileId: "admin-profile", schoolId: "school-a", memberships });

const assignment = {
  id: "assignment-1",
  school_id: "school-a",
  teacher_membership_id: "teacher-membership",
  academic_session_id: "session-1",
  class_id: "class-1",
  class_arm_id: "arm-a",
  subject_id: "math"
};

test("teacher can access only the exact assigned school/session/class/arm/subject", () => {
  const result = authorizeTeacherAssignment({
    access: teacher,
    assignment,
    schoolId: "school-a",
    academicSessionId: "session-1",
    classId: "class-1",
    classArmId: "arm-a",
    subjectId: "math"
  });
  assert.equal(result.allowed, true);
  assert.equal(result.assignmentId, "assignment-1");
});

test("teacher assignment scoped to a class without an arm covers every arm", () => {
  const result = authorizeTeacherAssignment({
    access: teacher,
    assignment: { ...assignment, class_arm_id: null },
    schoolId: "school-a",
    academicSessionId: "session-1",
    classId: "class-1",
    classArmId: "arm-b",
    subjectId: "math"
  });
  assert.equal(result.allowed, true);
});

test("teacher cannot cross school, session, class, arm, subject or membership boundaries", () => {
  const variants = [
    [{ school_id: "school-b" }, { schoolId: "school-a" }],
    [{ academic_session_id: "session-2" }, { academicSessionId: "session-1" }],
    [{ class_id: "class-2" }, { classId: "class-1" }],
    [{ class_arm_id: "arm-b" }, { classArmId: "arm-a" }],
    [{ subject_id: "english" }, { subjectId: "math" }],
    [{ teacher_membership_id: "other-membership" }, {}]
  ];
  for (const [patch, override] of variants) {
    const result = authorizeTeacherAssignment({
      access: teacher,
      assignment: { ...assignment, ...patch },
      schoolId: "school-a",
      academicSessionId: "session-1",
      classId: "class-1",
      classArmId: "arm-a",
      subjectId: "math",
      ...override
    });
    assert.equal(result.allowed, false);
  }
});

test("teacher is denied when the assignment is absent", () => {
  const result = authorizeTeacherAssignment({
    access: teacher,
    assignment: null,
    schoolId: "school-a",
    academicSessionId: "session-1",
    classId: "class-1",
    subjectId: "math"
  });
  assert.equal(result.reason, "teacher_assignment_required");
});

test("authorized school administrators do not need a teacher assignment", () => {
  const result = authorizeTeacherAssignment({
    access: admin,
    assignment: null,
    schoolId: "school-a",
    academicSessionId: "session-1",
    classId: "class-1",
    subjectId: "math",
    permission: "students:read"
  });
  assert.equal(result.allowed, true);
});

test("parent can read only a verified linked child's published result", () => {
  const result = authorizeParentStudentRead({
    access: parent,
    link: {
      school_id: "school-a",
      parent_profile_id: "parent-profile",
      student_id: "student-1",
      verification_status: "verified"
    },
    schoolId: "school-a",
    studentId: "student-1",
    resultStatus: "published"
  });
  assert.equal(result.allowed, true);
});

test("parent cannot read unverified, rejected or revoked links", () => {
  for (const verification_status of ["pending", "rejected", "revoked"]) {
    const result = authorizeParentStudentRead({
      access: parent,
      link: {
        school_id: "school-a",
        parent_profile_id: "parent-profile",
        student_id: "student-1",
        verification_status
      },
      schoolId: "school-a",
      studentId: "student-1",
      resultStatus: "published"
    });
    assert.equal(result.allowed, false);
    assert.equal(result.reason, "verified_parent_link_required");
  }
});

test("parent cannot read another child's record or another parent's link", () => {
  const base = {
    access: parent,
    link: {
      school_id: "school-a",
      parent_profile_id: "parent-profile",
      student_id: "student-1",
      verification_status: "verified"
    },
    schoolId: "school-a",
    studentId: "student-1",
    resultStatus: "published"
  };
  assert.equal(authorizeParentStudentRead({ ...base, studentId: "student-2" }).allowed, false);
  assert.equal(authorizeParentStudentRead({
    ...base,
    link: { ...base.link, parent_profile_id: "other-parent" }
  }).allowed, false);
});

test("parent cannot read unpublished results or cross-school records", () => {
  const base = {
    access: parent,
    link: {
      school_id: "school-a",
      parent_profile_id: "parent-profile",
      student_id: "student-1",
      verification_status: "verified"
    },
    schoolId: "school-a",
    studentId: "student-1",
    resultStatus: "draft"
  };
  assert.equal(authorizeParentStudentRead(base).reason, "published_result_required");
  assert.equal(authorizeParentStudentRead({ ...base, schoolId: "school-b", resultStatus: "published" }).allowed, false);
});

test("non-parent roles cannot use the parent-child access path", () => {
  const result = authorizeParentStudentRead({
    access: admin,
    link: {
      school_id: "school-a",
      parent_profile_id: "parent-profile",
      student_id: "student-1",
      verification_status: "verified"
    },
    schoolId: "school-a",
    studentId: "student-1",
    resultStatus: "published"
  });
  assert.equal(result.reason, "parent_role_required");
});
