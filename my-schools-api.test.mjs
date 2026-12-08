import test from "node:test";
import assert from "node:assert/strict";
import { handleMySchoolsApiRequest } from "./my-schools-api.mjs";

const schoolRows = [
  { id: "school-a", name: "Bright Future Academy", slug: "bright-future", timezone: "Africa/Lagos", role: "school_admin", membership_created_at: "2026-01-01" },
  { id: "school-b", name: "Unity College", slug: "unity-college", timezone: "Africa/Lagos", role: "teacher", membership_created_at: "2026-02-01" }
];

function setup({ session = { user: { id: "auth-user-a" }, session: { id: "session-a" } }, rows = schoolRows, failDb = false } = {}) {
  const calls = [];
  const auth = { api: { async getSession(args) { calls.push({ sessionArgs: args }); return session; } } };
  const db = {
    prepare(sql) {
      calls.push({ sql });
      return {
        bind(...args) {
          calls.push({ args });
          return {
            async all() {
              if (failDb) throw new Error("private database detail");
              return { results: rows };
            }
          };
        }
      };
    }
  };
  const request = (path = "/api/me/schools", method = "GET") => new Request("https://api.example.com" + path, {
    method,
    headers: { cookie: "better-auth.session_token=test" }
  });
  return { calls, auth, env: { DB: db }, request };
}

test("lists only the authenticated user's school memberships using a server-derived identity", async () => {
  const ctx = setup();
  const request = ctx.request();
  const response = await handleMySchoolsApiRequest({ request, env: ctx.env, auth: ctx.auth });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.schools, schoolRows);
  assert.deepEqual(body.pagination, { limit: 50, offset: 0, hasMore: false });
  assert.equal(ctx.calls[0].sessionArgs.headers, request.headers);
  assert.match(ctx.calls[1].sql, /auth_identity_links ail/);
  assert.match(ctx.calls[1].sql, /sm.status = 'active' AND s.status = 'active'/);
  assert.deepEqual(ctx.calls[2].args, ["auth-user-a", 51, 0]);
});

test("rejects missing or malformed authenticated sessions without querying D1", async () => {
  for (const session of [null, { user: { id: "auth-user-a" } }, { user: { id: "" }, session: { id: "s" } }]) {
    const ctx = setup({ session });
    const response = await handleMySchoolsApiRequest({ request: ctx.request(), env: ctx.env, auth: ctx.auth });
    assert.equal(response.status, 401);
    assert.equal(ctx.calls.some(call => call.sql), false);
  }
});

test("fails closed when session lookup or D1 fails without leaking private errors", async () => {
  const authFailure = setup();
  authFailure.auth.api.getSession = async () => { throw new Error("secret auth detail"); };
  const unauthenticated = await handleMySchoolsApiRequest({ request: authFailure.request(), env: authFailure.env, auth: authFailure.auth });
  assert.equal(unauthenticated.status, 401);

  const dbFailure = setup({ failDb: true });
  const unavailable = await handleMySchoolsApiRequest({ request: dbFailure.request(), env: dbFailure.env, auth: dbFailure.auth });
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { error: "schools_unavailable" });
});

test("bounds pagination and rejects malformed or excessive offsets", async () => {
  const ctx = setup({ rows: [...schoolRows, ...schoolRows] });
  const response = await handleMySchoolsApiRequest({
    request: ctx.request("/api/me/schools?limit=500&offset=25"), env: ctx.env, auth: ctx.auth
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.schools.length, 4);
  assert.deepEqual(body.pagination, { limit: 100, offset: 25, hasMore: false });
  assert.deepEqual(ctx.calls[2].args, ["auth-user-a", 101, 25]);

  for (const path of [
    "/api/me/schools?limit=0",
    "/api/me/schools?limit=abc",
    "/api/me/schools?offset=-1",
    "/api/me/schools?offset=1000001"
  ]) {
    const invalid = setup();
    const result = await handleMySchoolsApiRequest({ request: invalid.request(path), env: invalid.env, auth: invalid.auth });
    assert.equal(result.status, 400);
    assert.equal(invalid.calls.some(call => call.sql), false);
  }
});

test("returns null for unrelated paths and rejects non-GET methods", async () => {
  const ctx = setup();
  assert.equal(await handleMySchoolsApiRequest({
    request: ctx.request("/api/me/profile"), env: ctx.env, auth: ctx.auth
  }), null);
  const response = await handleMySchoolsApiRequest({
    request: ctx.request("/api/me/schools", "POST"), env: ctx.env, auth: ctx.auth
  });
  assert.equal(response.status, 405);
});
