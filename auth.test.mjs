import test from "node:test";
import assert from "node:assert/strict";
import { createClassBridgeAuth } from "./auth.mjs";

function fakeD1() {
  const unsupported = async () => {
    throw new Error("D1 must not be queried during auth instance construction.");
  };
  return {
    prepare() {
      return {
        bind() { return this; },
        first: unsupported,
        all: unsupported,
        run: unsupported,
        raw: unsupported
      };
    },
    batch: unsupported,
    exec: unsupported
  };
}

function env(overrides = {}) {
  return {
    DB: fakeD1(),
    BETTER_AUTH_SECRET: "test-only-secret-with-at-least-32-bytes",
    BETTER_AUTH_URL: "https://classbridge-api.example.com",
    BETTER_AUTH_TRUSTED_ORIGINS: "https://classbridge-api.example.com, https://portal.example.com",
    ...overrides
  };
}

test("requires a Cloudflare D1 binding", () => {
  assert.throws(
    () => createClassBridgeAuth(env({ DB: undefined })),
    /valid Cloudflare D1 binding/
  );
});

test("requires a high-entropy secret of at least 32 bytes", () => {
  assert.throws(
    () => createClassBridgeAuth(env({ BETTER_AUTH_SECRET: "too-short" })),
    /at least 32 bytes/
  );
  assert.throws(
    () => createClassBridgeAuth(env({ BETTER_AUTH_SECRET: undefined })),
    /at least 32 bytes/
  );
});

test("rejects non-HTTPS or non-origin base URLs", () => {
  for (const value of [
    "http://classbridge.example.com",
    "https://classbridge.example.com/api/auth",
    "https://user:pass@classbridge.example.com",
    "not-a-url"
  ]) {
    assert.throws(
      () => createClassBridgeAuth(env({ BETTER_AUTH_URL: value })),
      /HTTPS origin/
    );
  }
});

test("requires an explicit trusted-origin allowlist containing the API origin", () => {
  assert.throws(
    () => createClassBridgeAuth(env({ BETTER_AUTH_TRUSTED_ORIGINS: "" })),
    /explicit origin allowlist/
  );
  assert.throws(
    () => createClassBridgeAuth(env({
      BETTER_AUTH_TRUSTED_ORIGINS: "https://portal.example.com"
    })),
    /must include BETTER_AUTH_URL/
  );
  assert.throws(
    () => createClassBridgeAuth(env({
      BETTER_AUTH_TRUSTED_ORIGINS: "https://portal.example.com, http://localhost:3000"
    })),
    /HTTPS origin/
  );
});

test("constructs a request-scoped Better Auth handler without querying D1 at initialization", () => {
  const auth = createClassBridgeAuth(env());
  assert.equal(typeof auth.handler, "function");
  assert.equal(typeof auth.api, "object");
});

test("creates independent auth instances for separate Worker environments", () => {
  const first = createClassBridgeAuth(env());
  const second = createClassBridgeAuth(env({
    BETTER_AUTH_URL: "https://other-classbridge.example.com",
    BETTER_AUTH_TRUSTED_ORIGINS: "https://other-classbridge.example.com"
  }));
  assert.notEqual(first, second);
});

test("keeps password authentication disabled unless explicitly enabled for isolated tests", () => {
  const disabled = createClassBridgeAuth(env());
  const enabled = createClassBridgeAuth(env(), { emailAndPasswordEnabled: true });
  assert.equal(disabled.options.emailAndPassword.enabled, false);
  assert.equal(enabled.options.emailAndPassword.enabled, true);
});

test("accepts only callable test email callbacks and positive token lifetimes", () => {
  assert.throws(
    () => createClassBridgeAuth(env(), { sendVerificationEmail: "not-a-function" }),
    /sendVerificationEmail must be a function/
  );
  assert.throws(
    () => createClassBridgeAuth(env(), { resetPasswordTokenExpiresIn: 0 }),
    /positive integer/
  );
  const auth = createClassBridgeAuth(env(), {
    emailAndPasswordEnabled: true,
    sendVerificationEmail: async () => {},
    sendResetPassword: async () => {},
    sendVerificationOnSignUp: true,
    emailVerificationExpiresIn: 2,
    resetPasswordTokenExpiresIn: 10
  });
  assert.equal(auth.options.emailVerification.sendOnSignUp, true);
  assert.equal(typeof auth.options.emailAndPassword.sendResetPassword, "function");
});
