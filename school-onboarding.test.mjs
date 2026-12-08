import test from "node:test";
import assert from "node:assert/strict";
import { createSchoolForVerifiedUser } from "./school-onboarding.mjs";

const user = {
  id: "auth-user-1",
  name: "Ada School Owner",
  email: "ADA@EXAMPLE.COM",
  emailVerified: true
};
const details = {
  name: "Bright Future Academy",
  slug: "bright-future-academy",
  address: "Abeokuta, Ogun State",
  contactPhone: "+234 801 234 5678"
};

function mockDb({ link = null, failBatch = false, failLookup = false } = {}) {
  const prepared = [];
  const db = {
    prepared,
    prepare(sql) {
      const statement = {
        sql,
        args: [],
        bind(...args) { this.args = args; return this; },
        async first() {
          if (failLookup) throw new Error("private database error");
          return link;
        }
      };
      prepared.push(statement);
      return statement;
    },
    async batch(statements) {
      db.batchStatements = statements;
      if (failBatch) throw new Error("UNIQUE constraint failed: schools.slug");
      return statements.map(() => ({ meta: { changes: 1 } }));
    }
  };
  return db;
}

test("creates school, verified owner profile, identity link, admin membership and audit atomically", async () => {
  const db = mockDb();
  let id = 0;
  const result = await createSchoolForVerifiedUser({
    db, sessionUser: user, input: details, requestId: "request-1",
    now: "2026-12-08T10:00:00.000Z", idFactory: () => "generated-" + (++id)
  });

  assert.equal(result.ok, true);
  assert.equal(result.status, 201);
  assert.equal(result.school.slug, details.slug);
  assert.equal(result.membership.role, "school_admin");
  assert.equal(db.batchStatements.length, 5);
  assert.match(db.batchStatements[0].sql, /INSERT INTO profiles/);
  assert.deepEqual(db.batchStatements[0].args.slice(1, 3), ["Ada School Owner", "ada@example.com"]);
  assert.match(db.batchStatements[1].sql, /INSERT INTO auth_identity_links/);
  assert.match(db.batchStatements[2].sql, /INSERT INTO schools/);
  assert.match(db.batchStatements[3].sql, /'school_admin', 'active'/);
  assert.match(db.batchStatements[4].sql, /school\.created/);
  assert.equal(db.batchStatements[4].args[2], result.membership.id);
});

test("reuses an existing trusted identity link without creating another profile or link", async () => {
  const db = mockDb({ link: { profile_id: "existing-profile" } });
  const result = await createSchoolForVerifiedUser({
    db, sessionUser: user, input: details, idFactory: () => "generated-id"
  });
  assert.equal(result.ok, true);
  assert.equal(db.batchStatements.length, 3);
  assert.match(db.batchStatements[0].sql, /INSERT INTO schools/);
  assert.deepEqual(db.batchStatements[1].args.slice(0, 3), [
    result.membership.id, result.school.id, "existing-profile"
  ]);
});

test("rejects unverified, missing or malformed authenticated identities before writing", async () => {
  for (const sessionUser of [
    null,
    { ...user, emailVerified: false },
    { ...user, id: "" },
    { ...user, email: "not-an-email" }
  ]) {
    const db = mockDb();
    const result = await createSchoolForVerifiedUser({ db, sessionUser, input: details });
    assert.equal(result.ok, false);
    assert.equal(result.status, 403);
    assert.equal(db.batchStatements, undefined);
  }
});

test("rejects invalid school data and browser-supplied authority fields", async () => {
  for (const input of [
    { ...details, name: "x" },
    { ...details, slug: "Bright Future" },
    { ...details, slug: "ab" },
    { ...details, contactEmail: "bad-email" },
    { ...details, contactPhone: "call me" },
    { ...details, role: "school_admin" },
    { ...details, profileId: "attacker-profile" },
    { ...details, membershipId: "attacker-membership" }
  ]) {
    const db = mockDb();
    const result = await createSchoolForVerifiedUser({ db, sessionUser: user, input });
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
    assert.equal(db.batchStatements, undefined);
  }
});

test("rejects oversized or invalid request metadata", async () => {
  const db = mockDb();
  const result = await createSchoolForVerifiedUser({
    db, sessionUser: user, input: details, requestId: "x".repeat(129)
  });
  assert.equal(result.status, 400);
  assert.equal(db.batchStatements, undefined);
});

test("reports duplicate school slug or account email as a conflict without leaking SQL details", async () => {
  const db = mockDb({ failBatch: true });
  const result = await createSchoolForVerifiedUser({ db, sessionUser: user, input: details });
  assert.deepEqual(result, {
    ok: false, status: 409, error: "school_or_account_already_exists"
  });
  assert.equal(JSON.stringify(result).includes("UNIQUE constraint"), false);
});

test("fails closed when identity lookup or the D1 batch fails", async () => {
  const lookupDb = mockDb({ failLookup: true });
  const lookupResult = await createSchoolForVerifiedUser({
    db: lookupDb, sessionUser: user, input: details
  });
  assert.deepEqual(lookupResult, {
    ok: false, status: 503, error: "onboarding_unavailable"
  });

  const batchDb = mockDb({ failBatch: false });
  batchDb.batch = async () => { throw new Error("database unavailable"); };
  const batchResult = await createSchoolForVerifiedUser({
    db: batchDb, sessionUser: user, input: details
  });
  assert.deepEqual(batchResult, {
    ok: false, status: 503, error: "onboarding_unavailable"
  });
});
