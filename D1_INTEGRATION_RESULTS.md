# ClassBridge — Live Cloudflare D1 Integration Evidence

Date: 2026-12-05

## Isolated database

- Name: `classbridge-integration-20261205`
- Database ID: `23ba4b29-69df-4ab1-94f4-15e6c428e61b`
- Region: EEUR
- Purpose: disposable integration verification only; it is not referenced by the production Worker configuration.
- Production database `classbridge-db` was not modified by these tests.

## Migration-chain verification

Migrations 0001 through 0008 were applied sequentially to the isolated integration database. A read-back query confirmed all eight expected rows in `schema_migrations`.

This proves the committed migration SQL can be applied to a fresh Cloudflare D1 database. It does not authorize applying the pending migrations to production.

## Atomic rollback test

A D1 batch was executed against a synthetic invited membership. The batch:

1. inserted the unique invitation claim;
2. marked the invitation accepted;
3. inserted the auth identity link;
4. activated the membership; and
5. deliberately attempted to insert a rollback sentinel with `passed = 0`, violating its CHECK constraint.

Cloudflare returned a CHECK constraint failure. A subsequent query confirmed that the invitation was still pending, the membership remained invited, and the claim and identity-link rows were absent. The writes before the failed sentinel were rolled back.

**Passed on Cloudflare D1**

## Concurrent acceptance test

Two concurrent D1 batches attempted to accept the same pending invitation using different authenticated user IDs and claim IDs. Each batch contained the full seven-statement claim, invitation update, identity-link insert, membership activation, audit insert, sentinel verification and sentinel cleanup sequence.

Observed result:

- one request committed all seven statements;
- the competing request failed on the unique invitation claim;
- the invitation ended accepted;
- the membership ended active;
- exactly one claim, identity link and acceptance audit event existed.

<badge color="success">Passed on Cloudflare D1</badge>

## Remaining boundaries

These tests used Cloudflare's D1 API batch endpoint against an actual remote D1 database. They verify D1's atomic batch rollback and uniqueness behavior for the SQL sequence used by the acceptance service.

They do not yet exercise the exact `env.DB.batch()` Worker binding through a deployed or `wrangler dev` Worker, Better Auth session verification, HTTP routing, cookies, or browser requests. Keep the invitation route disabled until that Worker-level integration is complete.

The repeatable script `d1-integration.mjs` now exists. It requires `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` and `CLASSBRIDGE_D1_TEST_DATABASE_ID`, refuses the production database ID, and accepts only database names beginning `classbridge-integration-`. The current isolated database is retained for repeatable testing and contains synthetic fixtures only.

```sh
export CLOUDFLARE_ACCOUNT_ID='75ace7fc5e909a13b22abc2fa3fbe69d'
export CLASSBRIDGE_D1_TEST_DATABASE_ID='23ba4b29-69df-4ab1-94f4-15e6c428e61b'
export CLOUDFLARE_API_TOKEN='<scoped-token-with-D1-read-and-write>'
npm run test:d1:integration
```

The test script creates synthetic fixtures in the integration database and does not delete them. It can be rerun safely because each run uses a fresh random fixture prefix.
