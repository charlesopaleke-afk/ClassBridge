# ClassBridge transactional email provider

ClassBridge uses a small Cloudflare Worker-compatible adapter around the Resend
transactional email API. The adapter supports Better Auth verification and
password-reset callbacks plus school invitation messages.

## Runtime configuration (not yet enabled)

- `RESEND_API_KEY`: Resend API key, stored only as a Cloudflare Worker secret.
- `RESEND_FROM_EMAIL`: sender identity on a domain verified in Resend.

The adapter reads these values only when a message is sent. This allows local
unit tests and the existing captured-email D1 integration tests to run without
a Resend account, sender domain, API key, or outbound network call.

## Wiring when release gates are approved

Construct the provider from the request's Worker environment and pass its
callbacks to `createClassBridgeAuth`:

```js
const email = createClassBridgeEmailProvider(env);
const auth = createClassBridgeAuth(env, {
  emailAndPasswordEnabled: true,
  requireEmailVerification: true,
  sendVerificationEmail: email.sendVerificationEmail,
  sendResetPassword: email.sendResetPassword,
  sendVerificationOnSignUp: true
});
```

This is an integration example, not production activation. Do not add this to
the production Worker until the sender domain is verified, the Worker secrets
are configured through an approved secure process, and the remaining
authentication and backup release gates are signed off. The current production
Worker intentionally has no authentication routes.

## Testing

Run `node --test email-provider.test.mjs` or the repository's complete test
suite. Tests inject a fake Fetch implementation and never contact Resend.
