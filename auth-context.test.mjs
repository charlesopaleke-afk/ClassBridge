import test from "node:test";
import assert from "node:assert/strict";
import { resolveAuthenticatedSchoolContext } from "./auth-context.mjs";

const request = new Request("https://classbridge.example/api/schools/school-a/students", {
  headers: { cookie: "better-auth.session_token=test" }
});
const activeMembership = {
  id: "membership-a", school_id: "school-a", profile_id: "user-a",
  role: "teacher", status: "active", school_status: "active"
};
function setup({ session = { user: { id: "user-a" }, session: { id: "session-a" } }, membership = activeMembership, dbError = false } = {}) {
  const calls = [];
  const auth = { api: { async getSession(args) { calls.push(args); return session; } } };
  const db = {
    prepare(sql) {
      calls.push(sql);
      return { bind(...args) { calls.push(args); return { async first() { if (dbError) throw new Error("db unavailable"); return membership; } }; } };
    }
  };
  return { auth, db, calls };
}

test("resolves active school membership from authenticated Better Auth identity", async () => {
  const { auth, db, calls } = setup();
  const result = await resolveAuthenticatedSchoolContext({ auth, request, db, selectedSchoolId: "school-a" });
  assert.equal(result.ok, true);
  assert.equal(result.profileId, "user-a");
  assert.equal(result.access.membershipId, "membership-a");
  assert.equal(result.access.role, "teacher");
  assert.equal(calls[0].headers, request.headers);
  assert.match(calls[1], /sm\.profile_id = \? AND sm\.school_id = \?/);
});

test("does not accept a client identity when there is no valid session", async () => {
  const { auth, db } = setup({ session: null });
  const result = await resolveAuthenticatedSchoolContext({ auth, request, db, selectedSchoolId: "school-a", profileId: "attacker" });
  assert.deepEqual(result, { ok: false, status: 401, error: "unauthorized" });
});

test("rejects a membership belonging to a different school", async () => {
  const { auth, db } = setup({ membership: { ...activeMembership, school_id: "school-b" } });
  const result = await resolveAuthenticatedSchoolContext({ auth, request, db, selectedSchoolId: "school-a" });
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
});

test("rejects inactive membership and suspended school", async () => {
  for (const membership of [
    { ...activeMembership, status: "suspended" },
    { ...activeMembership, school_status: "suspended" }
  ]) {
    const { auth, db } = setup({ membership });
    const result = await resolveAuthenticatedSchoolContext({ auth, request, db, selectedSchoolId: "school-a" });
    assert.equal(result.status, 403);
  }
});

test("fails closed when authentication or D1 lookup fails", async () => {
  const brokenAuth = { api: { async getSession() { throw new Error("auth down"); } } };
  const { db } = setup();
  const authFailure = await resolveAuthenticatedSchoolContext({ auth: brokenAuth, request, db, selectedSchoolId: "school-a" });
  assert.equal(authFailure.status, 401);
  const { auth, db: failingDb } = setup({ dbError: true });
  const dbFailure = await resolveAuthenticatedSchoolContext({ auth, request, db: failingDb, selectedSchoolId: "school-a" });
  assert.equal(dbFailure.status, 503);
});
