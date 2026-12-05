import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInvitationSecret,
  hashInvitationSecret,
  normalizeInvitationEmail,
  validateInvitationAcceptance
} from './invitation-security.mjs';

test('normalizes valid email addresses and rejects malformed input', () => {
  assert.equal(normalizeInvitationEmail('  Teacher@Example.COM '), 'teacher@example.com');
  assert.equal(normalizeInvitationEmail('not-an-email'), null);
  assert.equal(normalizeInvitationEmail(null), null);
});

test('creates a high-entropy URL-safe secret and stores only its SHA-256 hash', async () => {
  const result = await createInvitationSecret();
  assert.match(result.token, /^[A-Za-z0-9_-]{43}$/);
  assert.match(result.tokenHash, /^[a-f0-9]{64}$/);
  assert.equal(result.tokenHash, await hashInvitationSecret(result.token));
  assert.notEqual(result.token, result.tokenHash);
});

test('rejects token generation below 256 bits of entropy', async () => {
  await assert.rejects(createInvitationSecret({ byteLength: 16 }), RangeError);
});

test('rejects malformed invitation secrets before hashing', async () => {
  await assert.rejects(hashInvitationSecret('short'), TypeError);
});

const base = {
  invitation: {
    invitedEmail: 'teacher@example.com',
    status: 'pending',
    acceptedAt: null,
    revokedAt: null,
    expiresAt: '2027-01-01T00:00:00.000Z',
    membershipStatus: 'invited',
    schoolStatus: 'active'
  },
  sessionUser: { email: 'TEACHER@example.com', emailVerified: true },
  now: Date.parse('2026-12-05T00:00:00.000Z')
};

test('accepts only a matching verified email and a live pending invitation', () => {
  assert.deepEqual(validateInvitationAcceptance(base), { ok: true });
});

test('rejects unverified and mismatched email identities', () => {
  assert.equal(validateInvitationAcceptance({
    ...base,
    sessionUser: { email: 'teacher@example.com', emailVerified: false }
  }).ok, false);
  assert.equal(validateInvitationAcceptance({
    ...base,
    sessionUser: { email: 'other@example.com', emailVerified: true }
  }).ok, false);
});

test('rejects expired, revoked and already accepted invitations', () => {
  assert.equal(validateInvitationAcceptance({
    ...base, invitation: { ...base.invitation, expiresAt: '2026-12-01T00:00:00.000Z' }
  }).reason, 'invitation_expired');
  assert.equal(validateInvitationAcceptance({
    ...base, invitation: { ...base.invitation, revokedAt: '2026-12-04T00:00:00.000Z' }
  }).reason, 'invitation_not_pending');
  assert.equal(validateInvitationAcceptance({
    ...base, invitation: { ...base.invitation, acceptedAt: '2026-12-04T00:00:00.000Z' }
  }).reason, 'invitation_not_pending');
});

test('rejects a non-invited membership and suspended school', () => {
  assert.equal(validateInvitationAcceptance({
    ...base, invitation: { ...base.invitation, membershipStatus: 'active' }
  }).reason, 'membership_or_school_inactive');
  assert.equal(validateInvitationAcceptance({
    ...base, invitation: { ...base.invitation, schoolStatus: 'suspended' }
  }).reason, 'membership_or_school_inactive');
});
