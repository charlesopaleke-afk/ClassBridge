const DEFAULT_TOKEN_BYTES = 32;

function encodeBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function normalizeInvitationEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (email.length < 3 || email.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

export async function createInvitationSecret({
  cryptoImpl = globalThis.crypto,
  byteLength = DEFAULT_TOKEN_BYTES
} = {}) {
  if (!cryptoImpl?.getRandomValues || !cryptoImpl?.subtle?.digest) {
    throw new Error('A Web Crypto implementation is required');
  }
  if (!Number.isInteger(byteLength) || byteLength < 32 || byteLength > 64) {
    throw new RangeError('Invitation secrets must contain 32 to 64 random bytes');
  }

  const bytes = new Uint8Array(byteLength);
  cryptoImpl.getRandomValues(bytes);
  const token = encodeBase64Url(bytes);
  const tokenHash = await hashInvitationSecret(token, cryptoImpl);
  return { token, tokenHash };
}

export async function hashInvitationSecret(token, cryptoImpl = globalThis.crypto) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43,86}$/.test(token)) {
    throw new TypeError('Invalid invitation secret format');
  }
  if (!cryptoImpl?.subtle?.digest) throw new Error('A Web Crypto implementation is required');
  const digest = await cryptoImpl.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function validateInvitationAcceptance({
  invitation,
  sessionUser,
  now = Date.now()
} = {}) {
  if (!invitation || !sessionUser) return { ok: false, reason: 'missing_context' };
  const verifiedEmail = sessionUser.emailVerified === true
    ? normalizeInvitationEmail(sessionUser.email)
    : null;
  const invitedEmail = normalizeInvitationEmail(invitation.invitedEmail);
  if (!verifiedEmail || !invitedEmail || verifiedEmail !== invitedEmail) {
    return { ok: false, reason: 'verified_email_mismatch' };
  }
  if (invitation.status !== 'pending' || invitation.acceptedAt || invitation.revokedAt) {
    return { ok: false, reason: 'invitation_not_pending' };
  }
  const expiresAt = Date.parse(invitation.expiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= now) {
    return { ok: false, reason: 'invitation_expired' };
  }
  if (invitation.membershipStatus !== 'invited' || invitation.schoolStatus !== 'active') {
    return { ok: false, reason: 'membership_or_school_inactive' };
  }
  return { ok: true };
}
