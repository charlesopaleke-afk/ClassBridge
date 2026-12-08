import test from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";

function request(path = "/", method = "GET") {
  return new Request(`https://classbridge-api.example.com${path}`, { method });
}

function mockEnv({ fail = false } = {}) {
  return {
    DB: {
      prepare(sql) {
        assert.equal(sql, "SELECT 1 AS ready");
        return {
          async first() {
            if (fail) throw new Error("sensitive database error detail");
            return { ready: 1 };
          }
        };
      }
    }
  };
}

test("root exposes only public service metadata", async () => {
  const response = await worker.fetch(request("/"), mockEnv());
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("content-security-policy"), "default-src 'none'; frame-ancestors 'none'");
  assert.equal(body.name, "ClassBridge");
  assert.equal(body.endpoints.health, "/health");
  assert.equal(JSON.stringify(body).includes("secret"), false);
});

test("health exposes only minimal service status after a successful D1 probe", async () => {
  const response = await worker.fetch(request("/health"), mockEnv());
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body, { service: "ClassBridge API", status: "ok" });
  assert.equal(JSON.stringify(body).includes("schema_version"), false);
  assert.equal(JSON.stringify(body).includes("authentication"), false);
});

test("health fails closed and does not leak database exception details", async () => {
  const response = await worker.fetch(request("/health"), mockEnv({ fail: true }));
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.deepEqual(body, { service: "ClassBridge API", status: "degraded" });
  assert.equal(JSON.stringify(body).includes("sensitive"), false);
});

test("unknown paths return a JSON 404", async () => {
  const response = await worker.fetch(request("/api/private"));
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "not_found" });
});

test("state-changing methods are not enabled before authentication exists", async () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const response = await worker.fetch(request("/api/students", method), mockEnv());
    assert.equal(response.status, 405);
    assert.deepEqual(await response.json(), { error: "method_not_allowed" });
  }
});

test("HEAD returns the matching status and headers without a response body", async () => {
  for (const path of ["/", "/health"]) {
    const get = await worker.fetch(request(path), mockEnv());
    const head = await worker.fetch(request(path, "HEAD"), mockEnv());
    assert.equal(head.status, get.status);
    assert.equal(head.headers.get("content-type"), get.headers.get("content-type"));
    assert.equal(head.headers.get("cache-control"), "no-store");
    assert.equal(head.headers.get("x-content-type-options"), "nosniff");
    assert.equal(await head.text(), "");
  }
});

test("HEAD on an unknown path is also bodyless", async () => {
  const response = await worker.fetch(request("/missing", "HEAD"));
  assert.equal(response.status, 404);
  assert.equal(await response.text(), "");
});


test("HEAD on degraded health preserves 503 and security headers without a body", async () => {
  const get = await worker.fetch(request("/health"), mockEnv({ fail: true }));
  const head = await worker.fetch(request("/health", "HEAD"), mockEnv({ fail: true }));
  assert.equal(head.status, 503);
  assert.equal(head.headers.get("cache-control"), get.headers.get("cache-control"));
  assert.equal(head.headers.get("content-security-policy"), get.headers.get("content-security-policy"));
  assert.equal(await head.text(), "");
});

test("unsupported methods and missing routes retain API security headers", async () => {
  for (const [path, method, expectedStatus] of [
    ["/api/students", "OPTIONS", 405],
    ["/not-a-route", "GET", 404]
  ]) {
    const response = await worker.fetch(request(path, method), mockEnv());
    assert.equal(response.status, expectedStatus);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("x-frame-options"), "DENY");
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    assert.equal(response.headers.get("permissions-policy"), "camera=(), microphone=(), geolocation=()");
    assert.equal(response.headers.get("content-security-policy"), "default-src 'none'; frame-ancestors 'none'");
  }
});


test("authentication routes remain disabled by default for reads and writes", async () => {
  for (const method of ["GET", "POST"]) {
    const response = await worker.fetch(request("/api/auth/sign-up/email", method));
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "not_found" });
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
});

test("authentication cannot start until the independent email-delivery switch is enabled", async () => {
  const env = {
    CLASSBRIDGE_AUTH_ENABLED: "true",
    CLASSBRIDGE_EMAIL_DELIVERY_ENABLED: "false"
  };
  const response = await worker.fetch(request("/api/auth/sign-up/email", "POST"), env);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "authentication_not_configured" });
});

test("authentication fails closed when Resend runtime configuration is absent", async () => {
  const env = {
    ...mockEnv(),
    CLASSBRIDGE_AUTH_ENABLED: "true",
    CLASSBRIDGE_EMAIL_DELIVERY_ENABLED: "true"
  };
  const response = await worker.fetch(request("/api/auth/sign-up/email", "POST"), env);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "authentication_not_configured" });
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
});

test("authentication rejects blank Resend credentials without exposing configuration", async () => {
  const env = {
    ...mockEnv(),
    CLASSBRIDGE_AUTH_ENABLED: "true",
    CLASSBRIDGE_EMAIL_DELIVERY_ENABLED: "true",
    RESEND_API_KEY: "   ",
    RESEND_FROM_EMAIL: " "
  };
  const response = await worker.fetch(request("/api/auth/sign-up/email", "POST"), env);
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.deepEqual(body, { error: "authentication_not_configured" });
  assert.equal(JSON.stringify(body).includes("RESEND"), false);
});

test("auth route prefix is matched exactly and does not capture adjacent paths", async () => {
  const response = await worker.fetch(request("/api/authentication"));
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "not_found" });
});

test("school APIs remain unreachable while authentication is disabled", async () => {
  for (const [path, method] of [
    ["/api/schools", "POST"],
    ["/api/schools/school-a/context", "GET"],
    ["/api/schools/school-a", "GET"],
    ["/api/schools/school-a", "PATCH"],
    ["/api/schools/school-a/memberships", "GET"],
    ["/api/schools/school-a/students", "GET"],
    ["/api/schools/school-a/students", "POST"]
  ]) {
    const response = await worker.fetch(request(path, method), mockEnv());
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "not_found" });
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("x-frame-options"), "DENY");
  }
});


test("authenticated school discovery remains disabled while the auth release switch is off", async () => {
  const response = await worker.fetch(request("/api/me/schools"), mockEnv());
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "not_found" });
});

test("authenticated school discovery remains unavailable until email delivery is configured", async () => {
  const env = {
    ...mockEnv(),
    CLASSBRIDGE_AUTH_ENABLED: "true",
    CLASSBRIDGE_EMAIL_DELIVERY_ENABLED: "false"
  };
  const response = await worker.fetch(request("/api/me/schools"), env);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "authentication_not_configured" });
});
