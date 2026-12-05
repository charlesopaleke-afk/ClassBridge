# ClassBridge — Authentication Decision

Last reviewed: 2026-12-05
Status: Recommended direction; implementation spike required before production use.

## Recommendation

Use **Better Auth with its native Cloudflare D1 integration** as the first authentication implementation candidate. Start with email and password, verified email, secure server-managed sessions, password recovery, and explicit session revocation. Keep Google and Microsoft sign-in as optional later additions, not prerequisites.

This avoids inventing a password/session system and avoids introducing a separate identity database for the pilot. Better Auth documents direct D1 binding support and built-in email/password, verification and password-reset flows.

References:
- https://better-auth.com/docs/authentication/email-password
- https://better-auth.com/docs/concepts/database
- https://better-auth.com/docs/concepts/email
- https://better-auth.com/blog/1-5
- https://developers.cloudflare.com/d1/worker-api/d1-database/
- https://developers.cloudflare.com/d1/best-practices/retry-queries/

## Important D1 caveat

Cloudflare D1 does not expose interactive transaction scopes, but its `batch()` API does execute a sequence of statements in one SQLite transaction and rolls the batch back if a statement fails. Better Auth's native D1 dialect uses D1 batch operations where supported. Separately, D1 documents that a write may commit even if the caller times out or loses the response. The implementation spike must test password reset, session revocation, concurrent requests, timeout/retry behavior and failure handling. Do not assume every multi-step operation is one atomic batch, and do not add blind retries to authentication writes.

If the spike cannot meet the required security and recovery behavior, evaluate a dedicated managed identity provider before implementing account flows.

## Account and school model

Authentication identity is not the same as a school role.

- One global user identity can have memberships in multiple schools.
- A school membership determines the user's role and permissions within that school.
- The active school is selected from memberships and validated server-side on every request.
- A platform operator role is separate from school-level roles.
- Parent access is granted through verified parent-child links, never by guessing student IDs or email addresses.
- A parent can be linked to multiple children and schools.
- Students may have restricted accounts later; do not assume every student needs an email address.

## Initial account flows

1. School administrator or platform operator provisions an invitation.
2. Invitee registers/signs in and verifies the email address.
3. The server accepts the invitation and creates the appropriate school membership.
4. The user signs in; the server resolves memberships and active school.
5. Password reset uses a short-lived, single-use token delivered through a transactional email provider.
6. Password reset should revoke existing sessions; tests must cover D1 failure behavior.
7. Staff role changes, membership suspension and parent-child link changes are audited.

Public self-service school membership creation is not allowed. Users must not be able to assign themselves administrator, teacher or parent roles.

## Email delivery

Better Auth supplies callbacks and flows; it does not itself deliver email. Integrate a transactional email provider for verification and password-reset messages. Keep provider credentials in Cloudflare Worker secrets, never in source control. Choose a provider and configure a verified sending domain before enabling live email.

## Security requirements

- Secure, HttpOnly, SameSite cookies; enforce HTTPS.
- Validate request origin/CSRF protections for cookie-authenticated state changes.
- Rate-limit sign-in, registration, verification and password-reset endpoints.
- Use generic responses where account enumeration is possible.
- Require verified email for staff/admin accounts.
- Do not expose user/session tables or D1 binding to the browser.
- Derive school scope and permissions on the server, not from request payloads.
- Log security-sensitive membership, role and account changes without logging credentials or tokens.
- Test session expiry, logout, revocation, reset-token expiry/reuse, cross-school access and privilege escalation.

## Implementation sequence

1. Create a minimal Better Auth + Worker + D1 compatibility spike.
2. Verify schema/migrations can coexist with existing root-level SQL migrations.
3. Verify email verification, password reset and session revocation under D1's transaction limitations.
4. Add server-side authentication middleware and school-membership authorization.
5. Add role/permission tests and cross-tenant denial tests.
6. Only then connect the frontend sign-in and invitation screens.

## Explicitly deferred

- Seed-phrase or custom author-managed authentication keys.
- Google/Microsoft social login until the core account lifecycle is stable.
- Public open registration.
- Production email sending until a provider and sending domain are configured.
