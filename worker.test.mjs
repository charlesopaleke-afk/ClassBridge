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
        assert.match(sql, /schema_migrations/);
        return {
          async first() {
            if (fail) throw new Error("sensitive database error detail");
            return { table_count: 26, schema_version: "0003" };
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

test("health reports schema metadata without exposing credentials", async () => {
  const response = await worker.fetch(request("/health"), mockEnv());
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.database.status, "connected");
  assert.equal(body.database.schema_version, "0003");
  assert.equal(body.authentication, "not-configured");
  assert.equal(JSON.stringify(body).includes("sensitive"), false);
});

test("health fails closed and does not leak database exception details", async () => {
  const response = await worker.fetch(request("/health"), mockEnv({ fail: true }));
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.deepEqual(body.database, { status: "unavailable" });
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
