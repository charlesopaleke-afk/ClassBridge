# ClassBridge — Security and Privacy Baseline

ClassBridge processes children's information. Security and privacy are product requirements. This is an engineering baseline, not legal advice or a substitute for jurisdiction-specific review.

## API keys and secret handling — mandatory

- **Never put private API keys, API secrets, service-role tokens, database credentials, signing keys, Better Auth secrets, email-provider keys or R2 credentials in frontend code.**
- Treat every value shipped to a browser as public, even if it is obfuscated, minified, hidden in source maps, stored in local storage/session storage, or injected at build time.
- Do not use frontend-prefixed environment variables (for example `VITE_*`, `NEXT_PUBLIC_*`, `REACT_APP_*`) for secrets. These values are designed to be exposed to the client bundle.
- The browser must call the ClassBridge Worker API. Only the Worker may access D1, R2 and privileged third-party APIs.
- Store credentials as Cloudflare Worker secrets, not in Git, `wrangler.toml`, frontend configuration, HTML, JavaScript, test fixtures or logs. Set them with `npx wrangler secret put SECRET_NAME` from an authorized environment.
- Use separate credentials for development, staging and production. Rotate any credential that may have entered source control, a client bundle, an issue, a log or a chat.
- A publishable key may be used in the frontend only when the provider explicitly documents it as public and its permissions are appropriately restricted. It must never be confused with a secret/service-role key.
- Do not rely on hiding an endpoint or key. Enforce authentication, authorization, validation, rate limits and tenant isolation on the server for every privileged operation.
- Run `npm run security:test` and `npm run security:scan` before release, then scan the actual frontend build and source maps with `npm run security:scan -- dist`. The scanner checks the current workspace for common cloud, source-control, payment, AI-provider, bearer-token, private-key and hard-coded credential patterns; it is heuristic and cannot guarantee detection of every secret. It does not inspect Git history, so use a dedicated history scanner/audit when reviewing prior commits. Verify that no privileged token appears in browser network responses or storage.
- Never return secrets from health/configuration endpoints or echo submitted credentials in errors.

## Data minimization
- Collect only information needed for school administration and agreed features.
- Avoid unnecessary sensitive identifiers and family/health details.
- Use synthetic student records in development, testing, screenshots and demos.
- Never commit real student records, credentials, tokens or production exports.
- Define retention, correction, export and deletion processes with the school.

## Authentication
- Use a reputable managed identity provider or a reviewed authentication implementation.
- Never store plaintext passwords.
- Use verified recovery channels and expiring, single-use invitation tokens.
- Apply stronger authentication to privileged roles where practical.
- Support account suspension and session revocation.
- Keep service-role credentials and secrets server-side and out of Git.
- Prefer secure, HttpOnly, SameSite cookies for browser sessions; do not store session bearer tokens in localStorage.
- Do not expose authentication provider admin APIs or secret keys to the browser.

## Authorization and tenant isolation
- Enforce permissions on server and database, not only in UI.
- Resolve school membership from authenticated identity and verified membership records.
- Validate school ownership on every read, write, import, export and file operation.
- The pilot uses Cloudflare D1, which does not provide PostgreSQL Row Level Security (RLS). Keep database access exclusively inside the Worker; derive the active school from the authenticated membership, scope every query by that school, reinforce relationships with composite foreign keys, and default to deny.
- Test cross-school access attempts.
- Parents access verified linked children only; students access themselves only.
- Teachers access assigned classes/subjects only.
- Approval and publication are separate permissions from score entry.
- Platform support access is least-privilege, limited and audited.

## Academic integrity
- Validate scores server-side and transactionally.
- Reject negative and above-maximum scores.
- Keep zero, missing, absent and exempt distinct.
- Snapshot calculation inputs and grading configuration.
- Use deterministic calculations with unit tests.
- Enforce explicit workflow state transitions.
- Published results are immutable to ordinary roles.
- Corrections require authorization, reason, new version and audit event.

## File and import safety
- Validate file type, size and expected columns.
- Treat spreadsheet contents as untrusted input.
- Sanitize values rendered in the UI and guard against spreadsheet formula injection in exports.
- Preview import errors before explicit transactional commit.
- Imports must not bypass teacher assignment or tenant boundaries.
- Store report cards privately and use authorized, short-lived download access.

## Application and infrastructure

The current API responses set `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, a restrictive API Content Security Policy, `Referrer-Policy: no-referrer` and a restrictive `Permissions-Policy`. These headers are defence-in-depth; they do not replace authentication, authorization or correct CORS/CSRF configuration.
- Enforce HTTPS and secure session/cookie settings.
- Use an explicit allowlist of trusted frontend origins for credentialed CORS; never reflect arbitrary Origin values or combine wildcard origins with credentials.
- Protect state-changing requests against CSRF and validate Origin/Host where applicable.
- Rate-limit sign-in, recovery, invitations, imports and sensitive endpoints.
- Validate untrusted input and use parameterized queries.
- Keep dependencies updated and separate dev/staging/production.
- Restrict production database and storage access.
- Monitor authorization failures and suspicious activity.
- Maintain backups and test restoration.

## Privacy and communication
- Provide a clear privacy notice for schools, parents and students.
- Confirm the school's lawful basis and authority to process children's information.
- Define school/operator responsibilities and appropriate notices/permissions.
- Avoid exposing marks or sensitive child details in email subjects and notification previews.
- Scope announcements and verify recipient lists.
- Review applicable Nigerian data protection requirements and other relevant laws before pilot.

## Audit and incident response
Audit role/membership changes, parent-child verification, enrolments, score edits/imports, result submission/review/approval/publication/reopening, grading changes, exports and privileged support access. Audit records must be protected from ordinary modification and must minimize personal data.

Document incident identification, containment, log preservation, impact assessment, notifications where required, recovery and remediation.

## Pre-pilot checklist
- [ ] No private API key, service-role token, database credential or auth secret exists in frontend source or compiled assets.
- [ ] Frontend environment variables contain public configuration only.
- [ ] Secret scanning covers source, build artifacts, source maps and Git history.
- [ ] Browser has no direct D1/R2 access or privileged provider credentials.
- [ ] Worker secrets are configured separately for each environment and are never logged or returned.
- [ ] CORS is restricted to explicit trusted origins.
- [ ] RLS and server authorization reviewed.
- [ ] Cross-school, parent-child, student-self and teacher-assignment tests pass.
- [ ] Approval and publication permissions are separate.
- [ ] Published results cannot be silently changed.
- [ ] Score bounds and missing-score rules are tested.
- [ ] Import preview and transactional commit are tested.
- [ ] Private report-card access is tested.
- [ ] Secrets are absent from source and client bundles.
- [ ] Backup restoration is tested.
- [ ] Privacy notice and school data-processing arrangements reviewed.
- [ ] Support and incident contacts documented.
