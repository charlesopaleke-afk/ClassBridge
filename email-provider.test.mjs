import test from "node:test";
import assert from "node:assert/strict";
import { createClassBridgeEmailProvider } from "./email-provider.mjs";

function setup({ status = 200, body = { id: "email_test_123" }, fetchImpl } = {}) {
  const calls = [];
  const provider = createClassBridgeEmailProvider({
    RESEND_API_KEY: "re_test_only_secret",
    RESEND_FROM_EMAIL: "ClassBridge <noreply@example.test>"
  }, {
    fetchImpl: fetchImpl || (async (url, options) => {
      calls.push({ url, options });
      return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => body
      };
    })
  });
  return { provider, calls };
}

test("does not require sender configuration until a message is sent", async () => {
  const provider = createClassBridgeEmailProvider({});
  await assert.rejects(
    provider.sendVerificationEmail({ user: { email: "person@example.test" }, url: "https://app.example.test/verify" }),
    /RESEND_API_KEY/
  );
});

test("sends a verification email through Resend with the expected authenticated payload", async () => {
  const { provider, calls } = setup();
  const result = await provider.sendVerificationEmail({
    user: { email: "teacher@example.test", name: "Teacher" },
    url: "https://app.example.test/verify?token=abc"
  });
  assert.deepEqual(result, { id: "email_test_123" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.resend.com/emails");
  assert.equal(calls[0].options.method, "POST");
  assert.equal(calls[0].options.headers.authorization, "Bearer re_test_only_secret");
  const payload = JSON.parse(calls[0].options.body);
  assert.equal(payload.from, "ClassBridge <noreply@example.test>");
  assert.deepEqual(payload.to, ["teacher@example.test"]);
  assert.match(payload.subject, /Verify/);
  assert.match(payload.html, /https:\/\/app\.example\.test\/verify/);
  assert.match(payload.text, /token=abc/);
});

test("escapes user-controlled names and invitation content in HTML", async () => {
  const { provider, calls } = setup();
  await provider.sendVerificationEmail({
    user: { email: "teacher@example.test", name: "<script>alert(1)</script>" },
    url: "https://app.example.test/verify"
  });
  const payload = JSON.parse(calls[0].options.body);
  assert.doesNotMatch(payload.html, /<script>/);
  assert.match(payload.html, /&lt;script&gt;/);

  await provider.sendSchoolInvitation({
    to: "staff@example.test",
    schoolName: "<img src=x>",
    role: "Head <Staff>",
    invitationUrl: "https://app.example.test/invite"
  });
  const invite = JSON.parse(calls[1].options.body);
  assert.doesNotMatch(invite.html, /<img/);
  assert.match(invite.html, /&lt;img/);
  assert.match(invite.html, /Head &lt;Staff&gt;/);
});

test("sends password reset email using the supplied secure action URL", async () => {
  const { provider, calls } = setup();
  await provider.sendResetPassword({
    user: { email: "parent@example.test", name: "Parent" },
    url: "https://app.example.test/reset?token=secret"
  });
  const payload = JSON.parse(calls[0].options.body);
  assert.match(payload.subject, /Reset/);
  assert.match(payload.text, /reset\?token=secret/);
});

test("rejects non-HTTPS action links before contacting Resend", async () => {
  const { provider, calls } = setup();
  await assert.rejects(
    provider.sendVerificationEmail({
      user: { email: "person@example.test" },
      url: "http://app.example.test/verify"
    }),
    /must be valid HTTPS/
  );
  assert.equal(calls.length, 0);
});

test("reports provider rejection without leaking provider response bodies", async () => {
  const { provider } = setup({
    status: 403,
    body: { message: "sensitive provider diagnostic" }
  });
  await assert.rejects(
    provider.sendResetPassword({
      user: { email: "person@example.test" },
      url: "https://app.example.test/reset"
    }),
    (error) => {
      assert.match(error.message, /HTTP 403/);
      assert.doesNotMatch(error.message, /sensitive provider diagnostic/);
      return true;
    }
  );
});

test("rejects malformed successful responses and network failures", async () => {
  const malformed = setup({ body: {} });
  await assert.rejects(
    malformed.provider.sendVerificationEmail({
      user: { email: "person@example.test" },
      url: "https://app.example.test/verify"
    }),
    /invalid success response/
  );

  const network = setup({
    fetchImpl: async () => { throw new Error("private transport detail"); }
  });
  await assert.rejects(
    network.provider.sendVerificationEmail({
      user: { email: "person@example.test" },
      url: "https://app.example.test/verify"
    }),
    (error) => {
      assert.match(error.message, /before a response/);
      assert.doesNotMatch(error.message, /private transport detail/);
      return true;
    }
  );
});
