import test from 'node:test';
import assert from 'node:assert/strict';
import { hasPermission, requirePermission, resolveSchoolAccess } from './authorization.mjs';

const membership = (overrides = {}) => ({
  id: 'membership-1', profile_id: 'profile-1', school_id: 'school-1',
  role: 'teacher', status: 'active', ...overrides
});

test('resolves only an active membership matching authenticated profile and selected school', () => {
  const access = resolveSchoolAccess({
    profileId: 'profile-1', schoolId: 'school-1',
    memberships: [membership({school_id: 'school-2'}), membership()]
  });
  assert.equal(access.allowed, true);
  assert.equal(access.membershipId, 'membership-1');
  assert.equal(access.schoolId, 'school-1');
});

test('denies a membership belonging to another school', () => {
  const access = resolveSchoolAccess({
    profileId: 'profile-1', schoolId: 'school-1',
    memberships: [membership({school_id: 'school-2'})]
  });
  assert.deepEqual(access, {allowed: false, reason: 'active_membership_required'});
});

test('denies a membership belonging to another profile', () => {
  const access = resolveSchoolAccess({
    profileId: 'profile-1', schoolId: 'school-1',
    memberships: [membership({profile_id: 'profile-2'})]
  });
  assert.equal(access.allowed, false);
});

test('denies invited, suspended and revoked memberships', () => {
  for (const status of ['invited', 'suspended', 'revoked']) {
    const access = resolveSchoolAccess({
      profileId: 'profile-1', schoolId: 'school-1',
      memberships: [membership({status})]
    });
    assert.equal(access.allowed, false, status);
  }
});

test('teacher can enter and submit scores but cannot approve or publish', () => {
  const access = resolveSchoolAccess({
    profileId: 'profile-1', schoolId: 'school-1', memberships: [membership()]
  });
  assert.equal(hasPermission(access, 'results:enter_scores'), true);
  assert.equal(hasPermission(access, 'results:submit'), true);
  assert.equal(hasPermission(access, 'results:approve'), false);
  assert.equal(hasPermission(access, 'results:publish'), false);
});

test('principal can review and approve but cannot publish', () => {
  const access = resolveSchoolAccess({
    profileId: 'profile-1', schoolId: 'school-1',
    memberships: [membership({role: 'principal'})]
  });
  assert.equal(hasPermission(access, 'results:review'), true);
  assert.equal(hasPermission(access, 'results:approve'), true);
  assert.equal(hasPermission(access, 'results:publish'), false);
});

test('school admin can publish and manage memberships', () => {
  const access = resolveSchoolAccess({
    profileId: 'profile-1', schoolId: 'school-1',
    memberships: [membership({role: 'school_admin'})]
  });
  assert.equal(hasPermission(access, 'results:publish'), true);
  assert.equal(hasPermission(access, 'memberships:manage'), true);
});

test('parent and student roles cannot manage records or memberships', () => {
  for (const role of ['parent', 'student']) {
    const access = resolveSchoolAccess({
      profileId: 'profile-1', schoolId: 'school-1',
      memberships: [membership({role})]
    });
    assert.equal(hasPermission(access, 'results:read'), true);
    assert.equal(hasPermission(access, 'students:manage'), false);
    assert.equal(hasPermission(access, 'memberships:manage'), false);
  }
});

test('unknown roles and malformed context fail closed', () => {
  assert.equal(resolveSchoolAccess({
    profileId: 'profile-1', schoolId: 'school-1',
    memberships: [membership({role: 'super_admin'})]
  }).allowed, false);
  assert.equal(resolveSchoolAccess({profileId: '', schoolId: 'school-1', memberships: []}).allowed, false);
  assert.equal(resolveSchoolAccess({profileId: 'profile-1', schoolId: 'school-1', memberships: null}).allowed, false);
});

test('requirePermission returns a narrow authorization result and denies missing permissions', () => {
  const access = resolveSchoolAccess({
    profileId: 'profile-1', schoolId: 'school-1', memberships: [membership()]
  });
  assert.deepEqual(requirePermission(access, 'results:approve'), {
    allowed: false, reason: 'permission_denied'
  });
  assert.deepEqual(requirePermission(access, 'results:submit'), {
    allowed: true, schoolId: 'school-1', membershipId: 'membership-1'
  });
});
