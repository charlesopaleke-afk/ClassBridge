# ClassBridge frontend authentication and preview routing

## Request path

The Pages preview uses the advanced-mode `_worker.js` entrypoint:

1. Browser requests to `/api/*` stay on the Pages origin.
2. The Pages Worker forwards them to `https://classbridge-api.charlesopaleke.workers.dev`.
3. The original browser `Origin` and request cookies are forwarded to the API Worker.
4. API responses, including session `Set-Cookie` headers, are returned through the Pages origin.
5. Non-API requests are served from the Pages `ASSETS` binding.

This keeps the browser session same-origin and avoids relying on third-party cookies between `pages.dev` and `workers.dev`. The service worker explicitly bypasses `/api/*`; authenticated responses and student records must not enter the app-shell cache.

## Required Worker configuration (not applied)

Before enabling authentication in any environment, configure the API Worker with:

- `BETTER_AUTH_URL`: the exact HTTPS origin of the Pages application, with no path.
- `BETTER_AUTH_TRUSTED_ORIGINS`: an explicit comma-separated allowlist containing that exact Pages origin.
- `BETTER_AUTH_SECRET`: a cryptographically random secret of at least 32 bytes.
- `RESEND_API_KEY`: the Resend API key stored as a Worker secret.
- `RESEND_FROM_EMAIL`: a verified sender identity on a domain authorized in Resend.
- `CLASSBRIDGE_EMAIL_DELIVERY_ENABLED=true` only after verification and reset emails have been tested.
- `CLASSBRIDGE_AUTH_ENABLED=true` only after all auth, email, session and abuse-control checks have passed.

The two release switches are intentionally independent. Do not turn either on until the configuration is complete and the preview has passed a controlled end-to-end test. Do not put secrets in Pages variables, source files, commits, or browser code.

## Connected preview behavior

- When the auth endpoint is deliberately disabled (404), the existing clearly labelled demo workspace remains available.
- When authentication is enabled, the portal provides sign-in, sign-up, email verification messaging, password-reset request and token-based password reset.
- A verified account with no school membership can create its first school workspace.
- Users can select an active school and view its first 50 student records, subject to backend role permissions.
- The connected student register is read-only in this milestone. No student write controls are exposed.
- The school discovery API in PR #33 is a dependency of this frontend integration.

## Release boundary

This implementation does not set Worker variables or secrets, enable release switches, alter D1, or deploy the Pages project or API Worker. The preview must be visually and functionally tested after the correct exact Pages origin and Worker configuration have been agreed.
