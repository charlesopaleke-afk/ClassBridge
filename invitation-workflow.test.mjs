import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSchoolInvitation,
  revokeSchoolInvitation
} from './invitation-workflow.mjs';

const access = {
  allowed: true,
  schoolId: 'school-a',
  membershipId: 'admin-membership',
  role: 'school_admin',
  permissions: ['memberships:manage']
};
const target = {
  id: 'teacher-membership',
  school_id: 'school-a',
  profile_id: 'teacher-profile',
  membership_status: 'invited',
  profile_email: 'teacher@example.com',
  school_status: 'active'
};

function mockDb({ first = target, changes = 1 } = {}) {
  const prepared = [];
  return {
    prepared,
    prepare(sql) {
      const statement = {
        sql,
        args: [],
        bind(...args) { this.args = args; return this; },
        async first() { return first; }
      };
      prepared.push(statement);
      return statement;
    },
    async batch(statements) {
      this.batchStatements = statements;
      return statements.map((_, index) => ({ meta: { changes: index === 0 ? changes : 1 } }));
    }
  };
}

test('creates an invitation for an invited membership and persists only its hash', async () => {
  const db = mockDb();
  const result = await createSchoolInvitation({
    db, access, membershipId: 'teacher-membership',
    email: 'TEACHER@example.com',
    now: '2026-12-05T00:00:00.000Z',
    idFactory: (() => { let n = 0; return () => `id-${++n}`; })(),
    secretFactory: async () => ({ token: 'A'.repeat(43), tokenHash: 'b'.repeat(64) })
  });
  assert.equal(result.ok, true);
  assert.equal(result.status, 201);
  assert.equal(result.invitation.email, 'teacher@example.com');
  assert.equal(result.invitation.expiresAt, '2026-12-07T00:00:00.000Z');
  assert.equal(result.token, 'A'.repeat(43));
  assert.equal(db.batchStatements.length, 2);
  assert.ok(!db.batchStatements[0].args.includes(result.token));
  assert.ok(db.batchStatements[0].args.includes('b'.repeat(64)));
  assert.match(db.batchStatements[1].sql, /membership\.invitation_created/);
});

test('refuses invitation creation without membership management permission', async () => {
  const db = mockDb();
  const result = await createSchoolInvitation({
    db, access: { ...access, permissions: [] },
    membershipId: 'teacher-membership', email: 'teacher@example.com'
  });
  assert.deepEqual(result, { ok: false, status: 403, error: 'forbidden' });
  assert.equal(db.prepared.length, 0);
});

test('refuses mismatched profile email and non-invited or inactive targets', async () => {
  for (const row of [
    { ...target, profile_email: 'different@example.com' },
    { ...target, membership_status: 'active' },
    { ...target, school_status: 'suspended' }
  ]) {
    const db = mockDb({ first: row });
    const result = await createSchoolInvitation({
      db, access, membershipId: 'teacher-membership', email: 'teacher@example.com'
    });
    assert.notEqual(result.status, 201);
    assert.equal(db.batchStatements, undefined);
  }
});

test('revokes a pending invitation with a school-scoped update and audit event', async () => {
  const db = mockDb({ first: { id: 'invite-1', school_id: 'school-a', status: 'pending' } });
  const result = await revokeSchoolInvitation({
    db, access, invitationId: 'invite-1', now: '2026-12-05T12:00:00.000Z',
    idFactory: () => 'audit-1'
  });
  assert.deepEqual(result, {
    ok: true, status: 200, invitationId: 'invite-1', invitationStatus: 'revoked'
  });
  assert.match(db.batchStatements[0].sql, /school_id = \? AND status = 'pending'/);
  assert.match(db.batchStatements[1].sql, /membership\.invitation_revoked/);
});

test('fails closed when invitation is absent, already used, or from another school', async () => {
  for (const row of [
    null,
    { id: 'invite-1', school_id: 'school-b', status: 'pending' },
    { id: 'invite-1', school_id: 'school-a', status: 'accepted' }
  ]) {
    const db = mockDb({ first: row });
    const result = await revokeSchoolInvitation({ db, access, invitationId: 'invite-1' });
    assert.equal(result.status, 404);
    assert.equal(db.batchStatements, undefined);
  }
});
