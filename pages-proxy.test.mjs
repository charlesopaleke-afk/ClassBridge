import test from "node:test";
import assert from "node:assert/strict";
import pagesWorker from "./_worker.js";

test("Pages proxy forwards API requests to the API Worker without changing cookies or Origin", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async request => {
    captured = request;
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "set-cookie": "classbridge.session=abc; HttpOnly; Secure; SameSite=Lax" }
    });
  };
  try {
    const request = new Request("https://classbridge-preview.pages.dev/api/auth/sign-in/email?next=%2F", {
      method: "POST",
      headers: {
        origin: "https://classbridge-preview.pages.dev",
        cookie: "existing=session",
        "content-type": "application/json"
      },
      body: JSON.stringify({ email: "school@example.com", password: "not-a-real-password" })
    });
    const response = await pagesWorker.fetch(request, {});
    assert.equal(captured.url, "https://classbridge-api.charlesopaleke.workers.dev/api/auth/sign-in/email?next=%2F");
    assert.equal(captured.method, "POST");
    assert.equal(captured.headers.get("origin"), "https://classbridge-preview.pages.dev");
    assert.equal(captured.headers.get("cookie"), "existing=session");
    assert.deepEqual(await captured.json(), { email: "school@example.com", password: "not-a-real-password" });
    assert.match(response.headers.get("set-cookie"), /HttpOnly/);
    assert.deepEqual(await response.json(), { ok: true });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Pages proxy sends non-API requests to the static asset binding", async () => {
  let requested;
  const response = await pagesWorker.fetch(
    new Request("https://classbridge-preview.pages.dev/"),
    { ASSETS: { async fetch(request) { requested = request; return new Response("static app"); } } }
  );
  assert.equal(requested.url, "https://classbridge-preview.pages.dev/");
  assert.equal(await response.text(), "static app");
});

test("Pages proxy returns a safe 503 when the API Worker cannot be reached", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("private upstream detail"); };
  try {
    const response = await pagesWorker.fetch(
      new Request("https://classbridge-preview.pages.dev/api/me/schools"),
      {}
    );
    assert.equal(response.status, 503);
    const responseText = await response.text();
    assert.deepEqual(JSON.parse(responseText), { error: "api_unavailable" });
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(responseText.includes("private"), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
