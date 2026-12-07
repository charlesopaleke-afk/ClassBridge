import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptSchoolInvitation } from './invitation-acceptance.mjs';

const sessionUser = {
  id: 'auth-user-1',
  email: 'teacher@example.com',
  emailVerified: true
};
const invitation = {
  id: 'invite-1',
  school_id: 'school-a',
  membership_id: 'teacher-membership',
  invited_email: 'teacher@example.com',
  status: 'pending',
  expires_at: '2026-12-07T00:00:00.000Z',
  accepted_at: null,
  revoked_at: null,
  membership_status: 'invited',
  profile_id: 'teacher-profile',
  school_status: 'active'
};

function mockDb({ found = invitation, existing = null, batchError = null } = {}) {
  const prepared = [];
  return {
    prepared,
    prepare(sql) {
      const statement = {
        sql,
        args: [],
        bind(...args) { this.args = args; return this; },
        async first() {
          if (sql.includes('FROM school_invitations i')) return found;
          if (sql.includes('FROM auth_identity_links WHERE')) return existing;
          return null;
        }
      };
      prepared.push(statement);
      return statement;
    },
    async batch(statements) {
      this.batchStatements = statements;
      if (batchError) throw batchError;
      return statements.map(() => ({ meta: { changes: 1 } }));
    }
  };
}

test('accepts a valid invitation using only verified session identity and guarded batch writes', async () => {
  const db = mockDb();
  const result = await acceptSchoolInvitation({
    db, sessionUser, token: 'A'.repeat(43),
    now: '2026-12-05T12:00:00.000Z',
    idFactory: (() => { let n = 0; return () => `id-${++n}`; })(),
    hashSecret: async () => 'c'.repeat(64)
  });
  assert.deepEqual(result, {
    ok: true, status: 200,
    membershipId: 'teacher-membership', schoolId: 'school-a'
  });
  assert.equal(db.batchStatements.length, 7);
  assert.match(db.batchStatements[0].sql, /INSERT INTO invitation_acceptance_claims/);
  assert.match(db.batchStatements[1].sql, /status = 'pending'/);
  assert.match(db.batchStatements[2].sql, /INSERT INTO auth_identity_links/);
  assert.match(db.batchStatements[3].sql, /status = 'active'/);
  assert.match(db.batchStatements[4].sql, /membership\.invitation_accepted/);
  assert.match(db.batchStatements[5].sql, /CASE WHEN EXISTS/);
  assert.match(db.batchStatements[5].sql, /al\.id = \?/);
  assert.match(db.batchStatements[5].sql, /invitation_acceptance_checks/);
  assert.match(db.batchStatements[6].sql, /DELETE FROM invitation_acceptance_checks/);
  assert.ok(db.batchStatements.every(statement => !statement.args.includes('A'.repeat(43))));
  assert.ok(db.batchStatements[0].args.includes('c'.repeat(64)));
});

test('rejects unverified sessions and malformed input before database access', async () => {
  const db = mockDb();
  for (const user of [
    { ...sessionUser, emailVerified: false },
    { id: '', email: sessionUser.email, emailVerified: true }
  ]) {
    const result = await acceptSchoolInvitation({
      db, sessionUser: user, token: 'A'.repeat(43),
      hashSecret: async () => 'c'.repeat(64)
    });
    assert.equal(result.ok, false);
  }
  assert.equal(db.prepared.length, 0);

  const mismatchDb = mockDb();
  const mismatch = await acceptSchoolInvitation({
    db: mismatchDb,
    sessionUser: { ...sessionUser, email: 'other@example.com' },
    token: 'A'.repeat(43),
    hashSecret: async () => 'c'.repeat(64)
  });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatchDb.batchStatements, undefined);
});

test('rejects expired, revoked, accepted, mismatched-email and inactive invitation states', async () => {
  const variants = [
    { ...invitation, expires_at: '2026-12-05T11:59:59.000Z' },
    { ...invitation, status: 'revoked', revoked_at: '2026-12-05T11:00:00.000Z' },
    { ...invitation, status: 'accepted', accepted_at: '2026-12-05T11:00:00.000Z' },
    { ...invitation, invited_email: 'other@example.com' },
    { ...invitation, membership_status: 'suspended' },
    { ...invitation, school_status: 'suspended' }
  ];
  for (const row of variants) {
    const db = mockDb({ found: row });
    const result = await acceptSchoolInvitation({
      db, sessionUser, token: 'A'.repeat(43),
      now: '2026-12-05T12:00:00.000Z',
      hashSecret: async () => 'c'.repeat(64)
    });
    assert.equal(result.ok, false);
    assert.equal(db.batchStatements, undefined);
  }
});

test('rejects an auth user or profile that already has an identity link', async () => {
  const db = mockDb({ existing: { auth_user_id: 'auth-user-1', profile_id: 'other-profile' } });
  const result = await acceptSchoolInvitation({
    db, sessionUser, token: 'A'.repeat(43),
    hashSecret: async () => 'c'.repeat(64)
  });
  assert.equal(result.ok, false);
  assert.equal(db.batchStatements, undefined);
});

test('fails closed and relies on D1 batch rollback for uniqueness and guard failures', async () => {
  const db = mockDb({ batchError: new Error('UNIQUE constraint failed') });
  const result = await acceptSchoolInvitation({
    db, sessionUser, token: 'A'.repeat(43),
    now: '2026-12-05T12:00:00.000Z',
    hashSecret: async () => 'c'.repeat(64)
  });
  assert.deepEqual(result, {
    ok: false, status: 400, error: 'invitation_invalid_or_unavailable'
  });
  assert.equal(db.batchStatements.length, 7);
});

test('does not reveal whether a token matched an invitation', async () => {
  const db = mockDb({ found: null });
  const result = await acceptSchoolInvitation({
    db, sessionUser, token: 'A'.repeat(43),
    hashSecret: async () => 'c'.repeat(64)
  });
  assert.deepEqual(result, {
    ok: false, status: 400, error: 'invitation_invalid_or_unavailable'
  });
});
