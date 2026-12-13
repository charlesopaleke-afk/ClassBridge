import test from "node:test";
import assert from "node:assert/strict";
import { handleStudentApiRequest } from "./student-api.mjs";

const membership = {
  id: "membership-a", school_id: "school-a", profile_id: "profile-a",
  role: "school_admin", status: "active", school_status: "active"
};
const student = {
  id: "student-a", admission_number: "BFA/001", first_name: "Ada",
  middle_name: null, last_name: "Okafor", date_of_birth: "2015-04-10",
  status: "active", created_at: "2026-12-08", updated_at: "2026-12-08"
};

function setup({ role = "school_admin", member = membership, failBatch = false, failDb = false } = {}) {
  const calls = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          calls.push({ sql, args });
          return {
            async first() {
              if (failDb) throw new Error("private database failure");
              if (sql.includes("auth_identity_links")) return member;
              if (sql.includes("FROM classes c")) return { id: "class-a" };
              if (sql.includes("SELECT id FROM students")) return { id: "student-a" };
              if (sql.includes("SELECT st.id, st.admission_number") || sql.includes("SELECT id, admission_number")) return student;
              if (sql.includes("SELECT academic_session_id, class_id")) {
                return { academic_session_id: "session-a", class_id: "class-a", class_arm_id: "arm-a" };
              }
              return null;
            },
            async all() {
              if (failDb) throw new Error("private database failure");
              return { results: [student] };
            }
          };
        }
      };
    },
    async batch(statements) {
      calls.push({ batch: statements.length });
      if (failBatch) throw new Error("private database failure");
      return [];
    }
  };
  const auth = { api: { async getSession() { return { user: { id: "auth-a" }, session: { id: "session-cookie" } }; } } };
  const env = { DB: db, BETTER_AUTH_TRUSTED_ORIGINS: "https://classbridge.example.com" };
  const request = (path, method = "GET", body, extraHeaders = {}) => new Request(
    "https://classbridge.example.com" + path,
    {
      method,
      headers: {
        cookie: "session=test",
        origin: "https://classbridge.example.com",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...extraHeaders
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    }
  );
  return { db, auth, env, request, calls };
}

test("school admin creates a student and optional enrolment with one audit batch", async () => {
  const ctx = setup();
  const response = await handleStudentApiRequest({
    request: ctx.request("/api/schools/school-a/students", "POST", {
      admissionNumber: "BFA/001", firstName: "Ada", lastName: "Okafor",
      academicSessionId: "session-a", classId: "class-a", classArmId: "arm-a"
    }),
    env: ctx.env, auth: ctx.auth
  });
  assert.equal(response.status, 201);
  assert.equal((await response.json()).student.admission_number, "BFA/001");
  assert.equal(ctx.calls.some((call) => call.batch === 3), true);
  assert.match(ctx.calls.find((call) => call.sql?.includes("INSERT INTO audit_logs")).sql, /audit_logs/);
});

test("cross-school membership cannot read or create student records", async () => {
  const ctx = setup({ member: { ...membership, school_id: "school-b" } });
  for (const [path, method, body] of [
    ["/api/schools/school-a/students", "GET"],
    ["/api/schools/school-a/students", "POST", { admissionNumber: "1", firstName: "A", lastName: "B" }]
  ]) {
    const response = await handleStudentApiRequest({ request: ctx.request(path, method, body), env: ctx.env, auth: ctx.auth });
    assert.equal(response.status, 403);
  }
});

test("teachers can read only a roster covered by a D1-loaded assignment and cannot create students", async () => {
  const ctx = setup({ role: "teacher", member: { ...membership, role: "teacher" } });
  const denied = await handleStudentApiRequest({
    request: ctx.request("/api/schools/school-a/students?academicSessionId=session-a&classId=class-b"),
    env: ctx.env, auth: ctx.auth
  });
  // The fixture has no assignment, so access fails closed.
  assert.equal(denied.status, 403);
  const create = await handleStudentApiRequest({
    request: ctx.request("/api/schools/school-a/students", "POST", {
      admissionNumber: "BFA/002", firstName: "T", lastName: "User"
    }),
    env: ctx.env, auth: ctx.auth
  });
  assert.equal(create.status, 403);
});

test("rejects forged authority fields, invalid dates and incomplete enrolment", async () => {
  const ctx = setup();
  const cases = [
    { admissionNumber: "2", firstName: "A", lastName: "B", schoolId: "school-b" },
    { admissionNumber: "2", firstName: "A", lastName: "B", role: "school_admin" },
    { admissionNumber: "2", firstName: "A", lastName: "B", dateOfBirth: "2015-02-31" },
    { admissionNumber: "2", firstName: "A", lastName: "B", classId: "class-a" }
  ];
  for (const body of cases) {
    const response = await handleStudentApiRequest({
      request: ctx.request("/api/schools/school-a/students", "POST", body),
      env: ctx.env, auth: ctx.auth
    });
    assert.equal(response.status, 400);
  }
  assert.equal(ctx.calls.some((call) => call.batch), false);
});

test("student mutations reject untrusted and non-HTTPS origins", async () => {
  const ctx = setup();
  for (const origin of ["https://attacker.example", "http://classbridge.example.com"]) {
    const response = await handleStudentApiRequest({
      request: ctx.request("/api/schools/school-a/students", "POST", {
        admissionNumber: "BFA/003", firstName: "Bad", lastName: "Origin"
      }, { origin }),
      env: ctx.env, auth: ctx.auth
    });
    assert.equal(response.status, 403);
  }
  assert.equal(ctx.calls.some((call) => call.batch), false);
});

test("student update is school-scoped and audited without accepting admission number changes", async () => {
  const ctx = setup();
  const response = await handleStudentApiRequest({
    request: ctx.request("/api/schools/school-a/students/student-a", "PATCH", { firstName: "Ada-Marie" }),
    env: ctx.env, auth: ctx.auth
  });
  assert.equal(response.status, 200);
  assert.equal(ctx.calls.some((call) => call.batch === 2), true);
  const forbidden = await handleStudentApiRequest({
    request: ctx.request("/api/schools/school-a/students/student-a", "PATCH", { admissionNumber: "NEW" }),
    env: ctx.env, auth: ctx.auth
  });
  assert.equal(forbidden.status, 400);
});

test("student APIs reject malformed payloads and cap request bodies", async () => {
  const ctx = setup();
  const tooLarge = new Request("https://classbridge.example.com/api/schools/school-a/students", {
    method: "POST",
    headers: { "content-type": "application/json", "content-length": "20000", origin: "https://classbridge.example.com", cookie: "session=test" },
    body: JSON.stringify({ admissionNumber: "1", firstName: "A", lastName: "B" })
  });
  const response = await handleStudentApiRequest({ request: tooLarge, env: ctx.env, auth: ctx.auth });
  assert.equal(response.status, 413);
  const noJson = await handleStudentApiRequest({
    request: new Request("https://classbridge.example.com/api/schools/school-a/students", { method: "POST", headers: { origin: "https://classbridge.example.com", cookie: "session=test" }, body: "name=A" }),
    env: ctx.env, auth: ctx.auth
  });
  assert.equal(noJson.status, 415);
});

test("D1 failures do not expose internal error details", async () => {
  const ctx = setup({ failDb: true });
  const response = await handleStudentApiRequest({
    request: ctx.request("/api/schools/school-a/students"),
    env: ctx.env, auth: ctx.auth
  });
  assert.equal(response.status, 503);
  assert.equal((await response.text()).includes("private database failure"), false);
});

test("student search escapes LIKE wildcards and declares an escape character", async () => {
  const ctx = setup();
  const response = await handleStudentApiRequest({
    request: ctx.request("/api/schools/school-a/students?search=" + encodeURIComponent("50%_a\\b")),
    env: ctx.env, auth: ctx.auth
  });
  assert.equal(response.status, 200);
  const call = ctx.calls.find((entry) => entry.sql?.includes("FROM students st WHERE"));
  assert.match(call.sql, /LIKE \? ESCAPE '\\'/);
  assert.equal(call.args[1], "%50\\%\\_a\\\\b%");
});

test("student list rejects non-numeric pagination instead of passing NaN to D1", async () => {
  for (const query of ["limit=abc", "offset=-1", "limit=1.5", "offset=NaN"]) {
    const ctx = setup();
    const response = await handleStudentApiRequest({
      request: ctx.request("/api/schools/school-a/students?" + query),
      env: ctx.env, auth: ctx.auth
    });
    assert.equal(response.status, 400, query);
    assert.equal((await response.json()).error, "invalid_pagination");
  }
});
