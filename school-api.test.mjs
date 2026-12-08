import test from "node:test";
import assert from "node:assert/strict";
import { handleSchoolApiRequest } from "./school-api.mjs";

const activeMembership = {
  id: "member-a", school_id: "school-a", profile_id: "profile-a",
  role: "school_admin", status: "active", school_status: "active"
};
const school = {
  id: "school-a", name: "Bright Future Academy", slug: "bright-future",
  address: "Abeokuta", contact_email: "owner@example.com",
  contact_phone: "+2348012345678", timezone: "Africa/Lagos",
  status: "active", created_at: "2026-01-01", updated_at: "2026-01-01"
};

function setup({ membership = activeMembership, session = true, user = { id: "auth-user-a", name: "Ada Owner", email: "ada@example.com", emailVerified: true }, failDb = false } = {}) {
  const calls = [];
  const db = {
    prepare(sql) {
      calls.push({ sql });
      return {
        bind(...args) {
          calls.push({ args });
          return {
            async first() {
              if (failDb) throw new Error("database private detail");
              if (sql.includes("auth_identity_links")) return membership;
              if (sql.includes("SELECT id FROM schools")) return { id: "school-a" };
              if (sql.includes("SELECT id, name, slug")) return school;
              return null;
            },
            async all() {
              if (failDb) throw new Error("database private detail");
              return { results: [{ id: "member-a", role: "school_admin" }] };
            }
          };
        }
      };
    },
    async batch(statements) {
      calls.push({ batch: statements.length });
      if (failDb) throw new Error("database private detail");
      return [];
    }
  };
  const auth = { api: { async getSession() {
    return session ? { user, session: { id: "session-a" } } : null;
  } } };
  const env = { DB: db, BETTER_AUTH_TRUSTED_ORIGINS: "https://classbridge.example.com" };
  const request = (path, method = "GET", body, headers = {}) => new Request(
    "https://classbridge.example.com" + path,
    {
      method,
      headers: {
        cookie: "better-auth.session_token=test",
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...headers
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    }
  );
  return { calls, db, auth, env, request };
}

test("school context is derived from authenticated session and active D1 membership", async () => {
  const ctx = setup();
  const response = await handleSchoolApiRequest({
    request: ctx.request("/api/schools/school-a/context"), env: ctx.env, auth: ctx.auth
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.schoolId, "school-a");
  assert.equal(body.membershipId, "member-a");
  assert.equal(body.role, "school_admin");
  assert.equal(body.permissions.includes("school:manage"), true);
  assert.equal(ctx.calls[0].sql.includes("auth_identity_links"), true);
});

test("school read and membership listing require membership-scoped permissions", async () => {
  const ctx = setup();
  const read = await handleSchoolApiRequest({
    request: ctx.request("/api/schools/school-a"), env: ctx.env, auth: ctx.auth
  });
  assert.equal(read.status, 200);
  assert.equal((await read.json()).school.id, "school-a");

  const memberships = await handleSchoolApiRequest({
    request: ctx.request("/api/schools/school-a/memberships"), env: ctx.env, auth: ctx.auth
  });
  assert.equal(memberships.status, 200);
  assert.equal((await memberships.json()).memberships.length, 1);
});

test("rejects missing sessions, cross-school membership and inactive school membership", async () => {
  for (const options of [
    { session: false },
    { membership: null },
    { membership: { ...activeMembership, school_id: "school-b" } },
    { membership: { ...activeMembership, status: "suspended" } },
    { membership: { ...activeMembership, school_status: "suspended" } }
  ]) {
    const ctx = setup(options);
    const response = await handleSchoolApiRequest({
      request: ctx.request("/api/schools/school-a"), env: ctx.env, auth: ctx.auth
    });
    assert.ok([401, 403].includes(response.status));
  }
});

test("teacher cannot update school settings or read membership directory", async () => {
  const ctx = setup({ membership: { ...activeMembership, role: "teacher" } });
  const update = await handleSchoolApiRequest({
    request: ctx.request("/api/schools/school-a", "PATCH", { name: "New Name" }, {
      origin: "https://classbridge.example.com"
    }),
    env: ctx.env, auth: ctx.auth
  });
  assert.equal(update.status, 403);
  const members = await handleSchoolApiRequest({
    request: ctx.request("/api/schools/school-a/memberships"), env: ctx.env, auth: ctx.auth
  });
  assert.equal(members.status, 403);
});

test("school admin updates permitted fields with a tenant-scoped audit batch", async () => {
  const ctx = setup();
  const response = await handleSchoolApiRequest({
    request: ctx.request("/api/schools/school-a", "PATCH", {
      name: "Updated Academy", contactEmail: "ADMIN@EXAMPLE.COM"
    }, { origin: "https://classbridge.example.com" }),
    env: ctx.env, auth: ctx.auth
  });
  assert.equal(response.status, 200);
  assert.equal(ctx.calls.some((call) => call.batch === 2), true);
});

test("rejects untrusted origins, authority-field injection and malformed update values", async () => {
  const ctx = setup();
  for (const [body, headers, expected] of [
    [{ name: "Changed" }, { origin: "https://evil.example" }, 403],
    [{ name: "Changed", status: "suspended" }, { origin: "https://classbridge.example.com" }, 400],
    [{ name: "x" }, { origin: "https://classbridge.example.com" }, 400],
    [{ contactEmail: "not-an-email" }, { origin: "https://classbridge.example.com" }, 400],
    [{ contactPhone: "not a phone" }, { origin: "https://classbridge.example.com" }, 400]
  ]) {
    const response = await handleSchoolApiRequest({
      request: ctx.request("/api/schools/school-a", "PATCH", body, headers),
      env: ctx.env, auth: ctx.auth
    });
    assert.equal(response.status, expected);
  }
});

test("enforces body size, JSON content type and method restrictions", async () => {
  const ctx = setup();
  const tooLarge = new Request("https://classbridge.example.com/api/schools/school-a", {
    method: "PATCH",
    headers: {
      origin: "https://classbridge.example.com",
      "content-type": "application/json",
      cookie: "session"
    },
    body: JSON.stringify({ address: "x".repeat(17000) })
  });
  const largeResponse = await handleSchoolApiRequest({ request: tooLarge, env: ctx.env, auth: ctx.auth });
  assert.equal(largeResponse.status, 413);

  const noJson = await handleSchoolApiRequest({
    request: new Request("https://classbridge.example.com/api/schools/school-a", {
      method: "PATCH", headers: { origin: "https://classbridge.example.com" }, body: "name=x"
    }),
    env: ctx.env, auth: ctx.auth
  });
  assert.equal(noJson.status, 415);

  const unsupported = await handleSchoolApiRequest({
    request: ctx.request("/api/schools/school-a", "DELETE"), env: ctx.env, auth: ctx.auth
  });
  assert.equal(unsupported.status, 405);
});

test("does not leak D1 failures to API callers", async () => {
  const ctx = setup({ failDb: true });
  const response = await handleSchoolApiRequest({
    request: ctx.request("/api/schools/school-a"), env: ctx.env, auth: ctx.auth
  });
  assert.equal(response.status, 503);
  assert.equal((await response.text()).includes("private detail"), false);
});

test("creates a school only from the verified server-side session user", async () => {
  const ctx = setup();
  const response = await handleSchoolApiRequest({
    request: ctx.request("/api/schools", "POST", {
      name: "Bright Future Academy",
      slug: "bright-future-academy",
      address: "Abeokuta"
    }, { origin: "https://classbridge.example.com" }),
    env: ctx.env, auth: ctx.auth
  });
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.membership.role, "school_admin");
  assert.equal(ctx.calls.some((call) => call.batch === 3), true);
});

test("school creation rejects missing session, unverified account, untrusted origin and forged authority", async () => {
  const cases = [
    { options: { session: false }, headers: { origin: "https://classbridge.example.com" }, body: { name: "Test Academy", slug: "test-academy" }, expected: 401 },
    { options: { user: { id: "user-a", name: "Ada", email: "ada@example.com", emailVerified: false } }, headers: { origin: "https://classbridge.example.com" }, body: { name: "Test Academy", slug: "test-academy" }, expected: 403 },
    { options: {}, headers: { origin: "https://evil.example" }, body: { name: "Test Academy", slug: "test-academy" }, expected: 403 },
    { options: {}, headers: { origin: "https://classbridge.example.com" }, body: { name: "Test Academy", slug: "test-academy", role: "school_admin" }, expected: 400 }
  ];
  for (const item of cases) {
    const ctx = setup(item.options);
    const response = await handleSchoolApiRequest({
      request: ctx.request("/api/schools", "POST", item.body, item.headers),
      env: ctx.env, auth: ctx.auth
    });
    assert.equal(response.status, item.expected);
  }
});
