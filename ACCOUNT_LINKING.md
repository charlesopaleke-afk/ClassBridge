# ClassBridge — Trusted Invitation and Account Linking

Status: invitation schema, creation/revocation services and guarded acceptance are committed. A local-only Worker integration now exercises acceptance with a real Better Auth session and D1 binding. No production invitation route or email delivery is enabled.

## Identity model

A Better Auth account is a login identity. A ClassBridge profile is an application identity that may hold memberships in one or more schools. The IDs are intentionally separate. An invitation is the normal path for attaching a newly authenticated login to an existing school profile.

## Invitation creation and revocation

1. An authorized school administrator selects an existing invited membership in their own school.
2. The server loads the membership, school and inviter membership from D1. Browser-supplied school, role, profile and inviter IDs are not trusted.
3. The server generates a cryptographically random invitation secret with at least 256 bits of entropy.
4. Only the SHA-256 hash is stored. The raw secret is returned once for a future trusted delivery mechanism and must never be logged.
5. The invitation is bound to the intended normalized email, target membership, creating membership, creation time and expiry.
6. A pending invitation can be revoked with a school-scoped permission check and audit event. A resend must create a new secret and invalidate the old pending invitation.
7. Role and school are inherited from the existing pending membership; acceptance cannot grant or change a role.

The creation and revocation services are implemented in `invitation-workflow.mjs`. They are not exposed through Worker routes, and email delivery/resend is not enabled.

## Acceptance safeguards

The acceptance service in `invitation-acceptance.mjs` requires a verified Better Auth session user object supplied by a future trusted Worker handler. It hashes the presented token and validates:

- exact normalized match between the verified session email and intended invitation email;
- pending, unexpired and unrevoked invitation state;
- target membership remains invited in the same active school;
- the Better Auth user ID is not already linked; and
- the target profile is not already linked to a different Better Auth user.

It does not accept client-supplied profile, membership, role or school IDs. Public token failures use a generic response.

## Atomic acceptance and concurrency

Migration `0008_invitation_acceptance_guard.sql` adds two internal tables:

- `invitation_acceptance_claims` has one row per invitation. Its primary key makes the claim unique. The claim records a unique claim ID, authenticated user ID and timestamp. It is retained as a durable acceptance ledger.
- `invitation_acceptance_checks` is a temporary CHECK-backed rollback sentinel. A failed invariant attempts to insert `passed = 0`, violating the table constraint and forcing a SQL error inside the batch.

The acceptance batch follows this order:

1. Insert a unique claim only if the invitation is still pending, unexpired, has the matching token hash, belongs to an invited membership and the school is active.
2. Mark the invitation accepted only when the current request owns that claim.
3. Insert the auth-user-to-profile identity link only when the claim and accepted invitation match.
4. Activate the existing invited membership without changing its role.
5. Append the acceptance audit event only for the claim owner.
6. Insert the CHECK-backed sentinel only if the claim, accepted invitation, active school/membership, identity link and this request's exact audit row (ID and actor membership) all exist.
7. Delete the temporary sentinel within the same batch.

The unique claim closes a race that the original final-state-only sentinel did not close: a losing request could otherwise observe the winner's accepted state and write a duplicate audit event even though its own conditional writes changed zero rows.

## Test evidence and remaining proof

`invitation-acceptance-sqlite.test.mjs` exercises the real service SQL against Node's SQLite engine through a small D1-compatible adapter. It covers:

- successful acceptance and all expected committed records;
- forced audit-write suppression, proving the simulated atomic batch rolls back earlier writes when the final sentinel fails; and
- competing acceptance requests, proving exactly one request succeeds and only one acceptance audit event is retained in the SQLite-backed model.

These tests are stronger than mocked statement-sequence tests, but the adapter implements the transaction boundary itself. A live isolated Cloudflare D1 API batch test confirms rollback after a CHECK failure and one-winner behavior under two concurrent acceptance batches; see `D1_INTEGRATION_RESULTS.md`. CI run #325 now also exercises the acceptance service through the isolated Wrangler Worker: Better Auth validates the session cookie, the handler passes the server-returned verified user to `acceptSchoolInvitation`, and the service uses the real local `env.DB.batch()` binding. An injected audit-write failure rolls back the invitation, claim, identity link, membership activation and audit row; two concurrent requests then produce exactly one success, one claim, one identity link, one active membership and one audit event; replay is rejected. The fixture marks the test user's email verified directly in local D1, so this proves acceptance for an already-verified session, not the successful verification-link round trip. The route and verification fixture exist only in `auth-d1-test-worker.mjs`; keep production invitation routes disabled until email delivery, frontend flow and final release gates are approved.

## Required production tests

- [x] Live isolated D1 API rollback/concurrency tests and local Worker `env.DB.batch()` rollback/concurrency tests.

- verified correct email accepts a valid invitation once;
- unverified, mismatched, expired, revoked and reused tokens are rejected;
- raw invitation secrets are never persisted or logged;
- two concurrent requests cannot create duplicate identity links, memberships or audit events;
- existing auth-user/profile identity conflicts fail closed;
- cross-school, suspended-school and changed-membership attempts fail;
- any failed statement or sentinel leaves invitation, claim, membership, identity link and audit state unchanged;
- parent-child links remain unverified until their separate review is completed.

## Abuse controls

- Rate-limit invitation creation and acceptance by school, actor and network/client signal.
- Keep invitation expiry short; the proposed initial default is 48 hours, subject to product configuration.
- Never put raw invitation secrets in logs, analytics, audit metadata or error reports.
- Send invitations only through a verified transactional email provider.
- Require recent authentication or re-authentication for privileged invitation creation and identity recovery.
- Audit creation, revocation and acceptance without storing the raw secret.

## Parent and student access

Parent-to-student links are a separate verification workflow. Accepting a school membership invitation does not automatically verify a parent-child relationship. Parent access remains blocked until authorized school staff verify the relationship and specific student link.

## Current release boundary

Migrations 0006, 0007 and 0008 define identity mapping, invitation records and guarded acceptance; they are applied only in isolated tests, not remotely. Better Auth 1.7.29 is pinned and exercised by the local integration harness, but production Worker routes remain disabled. No invitation email delivery is enabled. The frontend remains a synthetic in-memory preview.

Before applying migrations or exposing routes, ClassBridge still needs a durable encrypted D1 backup in the dedicated R2 bucket, an independently verified isolated restore, a reproducible package-managed Worker build, Better Auth schema review and live Cloudflare D1 transaction/concurrency tests.
