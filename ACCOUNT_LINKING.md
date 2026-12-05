# ClassBridge — Trusted Invitation and Account Linking

Status: invitation schema, create/revoke services and a guarded acceptance service are committed. No Worker route, Better Auth package integration or email delivery is enabled.

## Purpose

A Better Auth account is a login identity. A ClassBridge profile is an application identity that may hold memberships in one or more schools. The IDs are intentionally separate. An invitation is the only normal path for attaching a newly authenticated login to an existing school profile.

## Invitation creation

1. An authenticated school administrator (or another explicitly permitted inviter) selects an existing school membership in their own school.
2. The server loads that membership and school from D1. The browser cannot choose a profile ID, school ID, role or inviter membership as trusted values.
3. The server creates a cryptographically random, single-use invitation secret with at least 256 bits of entropy.
4. Only a SHA-256 hash of the secret is stored. The raw secret is shown once in the invitation URL and must never be logged.
5. The invitation record is bound to the target membership, normalized intended email, creating membership, creation time and short expiry. It can be revoked. Resending creates a new secret and invalidates the prior pending invitation.
6. Role and school are inherited from the existing pending membership; accepting an invitation cannot grant or change a role.

## Current implementation increment\n\n- Migration `0007_school_invitations.sql` stores a unique SHA-256 token hash, normalized intended email, target membership, creator membership, timestamps and pending/accepted/revoked state. It prevents more than one pending invitation per membership, protects identity fields from updates, prevents deletion and rejects inserts for non-invited memberships or inactive schools. It is committed but not applied to the live D1 database.\n- `invitation-workflow.mjs` creates invitations only with the `memberships:manage` permission and an existing invited membership in the selected active school. If the profile already has an email, the invitation email must match it. Creation batches the invitation and audit record; the raw token is returned once and is not stored.\n- The same service supports school-scoped revocation and an audit record. Resend and email delivery are not implemented.\n- `invitation-acceptance.mjs` accepts only a verified Better Auth session user object supplied by a future trusted Worker handler. It hashes the presented token, validates email and invitation state, checks for existing identity links, then performs invitation claim, identity mapping, membership activation and audit insertion in one D1 batch. It never accepts a profile ID, role or school ID from the caller.\n- Migration `0008_invitation_acceptance_guard.sql` adds a CHECK-backed rollback sentinel. The final statement in the batch inserts a sentinel only if the invitation, identity link, active membership, active school and audit event all exist; a failed condition violates the CHECK and is intended to roll back the full D1 batch. The sentinel is then deleted within that same batch. This design still requires a real Cloudflare D1 integration test to confirm transactional behavior under concurrent requests.\n- Unit tests use a mock D1 adapter. They do not prove Cloudflare D1 transactional rollback or concurrent-request behavior.\n\n## Acceptance requirements

The acceptance service requires all of the following; a future endpoint must obtain the session user only from Better Auth's validated session:

- A valid Better Auth session.
- A Better Auth email address that Better Auth marks as verified.
- Exact normalized equality between the verified session email and the invitation's intended email.
- A valid, unexpired, unrevoked, unused invitation secret whose hash matches in constant time where application comparison is used.
- The target membership still exists in the same school and remains in the invited state.
- The school remains active.
- The authenticated Better Auth user is not already linked to a different ClassBridge profile.
- The target profile is not already linked to a different Better Auth user.

Never link by an unverified email, display name, client-supplied profile ID, user-editable metadata or a guessed matching rule. If a profile already has an identity link, an administrator-assisted recovery process must verify ownership rather than overwrite the link.

## Atomic acceptance

The implementation must use a single D1 transactional batch or an equivalent guarded transaction. The intended sequence is:

1. Conditionally claim the invitation only if its token hash, expiry, status and target membership state still match.
2. Insert the Better Auth user ID to profile ID mapping, relying on unique constraints to reject an existing conflicting mapping.
3. Activate the invited school membership only if it is still invited and belongs to the invitation's school.
4. Append an audit event recording the invitation acceptance without storing the raw secret.
5. Confirm every conditional write affected exactly one row. If any guard fails, roll back the whole operation.

The service uses a single D1 batch and a CHECK-backed rollback sentinel so a failed invariant causes a SQL error within that batch. Unit tests verify the statement sequence and sentinel constraint, but do not prove Cloudflare D1 transaction rollback or concurrent-request behavior. A package-managed Worker/D1 integration test is mandatory before enabling the route. Do not implement this as independent sequential writes.

## Abuse controls

- Rate-limit invitation creation and acceptance by school, actor and network/client signal.
- Use generic public errors so token probing cannot reveal whether an email or profile exists.
- Keep expiry short (recommended initial default: 48 hours), make tokens one-time use and support revocation.
- Never put raw invitation secrets in logs, analytics, audit metadata or error reports.
- Send invitations only through a verified transactional email provider; until configured, do not expose live email invitation flows.
- Require recent authentication or re-authentication for privileged invitation creation and identity recovery.
- Audit creation, resend, revoke, accept and failed privileged recovery attempts.

## Parent and student access

Parent-to-student links are a separate verification workflow. Accepting a school membership invitation does not automatically verify a parent-child relationship. Parent access remains blocked until an authorized school staff member verifies the relationship and the specific student link.

## Required tests before release

- Correct verified email accepts a valid invitation exactly once.
- Unverified email, mismatched email, expired, revoked and already-used tokens are rejected.
- Token hash is stored; raw token is never persisted or logged.
- Concurrent acceptance attempts cannot create two links or activate a membership twice.
- Existing auth-user-to-other-profile and profile-to-other-auth-user conflicts fail closed.
- Cross-school invitation and suspended-school attempts fail.
- Client-supplied role, profile, membership and school values are ignored/rejected.
- Failed batch leaves invitation, membership, identity link and audit state unchanged.
- Parent-child link remains unverified until its separate review is completed.

## Current boundary

Migrations 0006, 0007 and 0008 define the identity map, invitation table and acceptance rollback sentinel; none is applied remotely. Create, revoke and accept services are not exposed through Worker routes. Better Auth is not installed or wired, and no email delivery is enabled. The frontend is still a synthetic in-memory preview. Backup restoration, Better Auth package installation/build, generated auth schema review and end-to-end D1 transaction tests remain release gates.
