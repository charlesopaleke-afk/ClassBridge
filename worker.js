import { createClassBridgeAuth, handleClassBridgeAuthRequest } from "./auth.mjs";
import { handleSchoolApiRequest } from "./school-api.mjs";
import { handleStudentApiRequest } from "./student-api.mjs";
import { handleAcademicsApiRequest } from "./academics-api.mjs";
import { handleResultsApiRequest } from "./results-api.mjs";
import { handleMySchoolsApiRequest } from "./my-schools-api.mjs";
import { createClassBridgeEmailProvider } from "./email-provider.mjs";

const securityHeaders = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'"
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...securityHeaders
    }
  });

function secureAuthResponse(response) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(securityHeaders)) {
    headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

function isAuthPath(pathname) {
  return pathname === "/api/auth" || pathname.startsWith("/api/auth/");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const respond = (body, status = 200) => {
      const response = json(body, status);
      return request.method === "HEAD"
        ? new Response(null, { status: response.status, headers: response.headers })
        : response;
    };

    // Authentication stays unreachable unless both independent release
    // switches are explicitly enabled in the Worker environment.
    if (isAuthPath(url.pathname)) {
      if (env?.CLASSBRIDGE_AUTH_ENABLED !== "true") {
        return respond({ error: "not_found" }, 404);
      }
      if (env?.CLASSBRIDGE_EMAIL_DELIVERY_ENABLED !== "true") {
        return respond({ error: "authentication_not_configured" }, 503);
      }
      if (
        typeof env?.RESEND_API_KEY !== "string" ||
        env.RESEND_API_KEY.trim() === "" ||
        typeof env?.RESEND_FROM_EMAIL !== "string" ||
        env.RESEND_FROM_EMAIL.trim() === ""
      ) {
        return respond({ error: "authentication_not_configured" }, 503);
      }

      try {
        const email = createClassBridgeEmailProvider(env);
        const response = await handleClassBridgeAuthRequest(env, request, {
          emailAndPasswordEnabled: true,
          requireEmailVerification: true,
          sendVerificationOnSignUp: true,
          sendVerificationEmail: email.sendVerificationEmail,
          sendResetPassword: email.sendResetPassword
        });
        return secureAuthResponse(response);
      } catch {
        // Do not expose configuration, D1, or provider details to callers.
        return respond({ error: "authentication_unavailable" }, 503);
      }
    }

    if (url.pathname === "/api/me/schools" || url.pathname === "/api/schools" || url.pathname.startsWith("/api/schools/")) {
      if (env?.CLASSBRIDGE_AUTH_ENABLED !== "true") {
        return respond({ error: "not_found" }, 404);
      }
      if (env?.CLASSBRIDGE_EMAIL_DELIVERY_ENABLED !== "true") {
        return respond({ error: "authentication_not_configured" }, 503);
      }
      if (
        typeof env?.RESEND_API_KEY !== "string" || env.RESEND_API_KEY.trim() === "" ||
        typeof env?.RESEND_FROM_EMAIL !== "string" || env.RESEND_FROM_EMAIL.trim() === ""
      ) {
        return respond({ error: "authentication_not_configured" }, 503);
      }
      try {
        const email = createClassBridgeEmailProvider(env);
        const auth = createClassBridgeAuth(env, {
          emailAndPasswordEnabled: true,
          requireEmailVerification: true,
          sendVerificationOnSignUp: true,
          sendVerificationEmail: email.sendVerificationEmail,
          sendResetPassword: email.sendResetPassword
        });
        const response = await handleSchoolApiRequest({ request, env, auth }) ??
          await handleStudentApiRequest({ request, env, auth }) ??
          await handleAcademicsApiRequest({ request, env, auth }) ??
          await handleResultsApiRequest({ request, env, auth }) ??
          await handleMySchoolsApiRequest({ request, env, auth });
        return response ? secureAuthResponse(response) : respond({ error: "not_found" }, 404);
      } catch {
        return respond({ error: "school_api_unavailable" }, 503);
      }
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return respond({ error: "method_not_allowed" }, 405);
    }

    if (url.pathname === "/health") {
      try {
        // Keep public health output deliberately minimal. Detailed dependency
        // diagnostics belong in authenticated operational monitoring.
        await env.DB.prepare("SELECT 1 AS ready").first();
        return respond({
          service: "ClassBridge API",
          status: "ok"
        });
      } catch {
        return respond({
          service: "ClassBridge API",
          status: "degraded"
        }, 503);
      }
    }

    if (url.pathname === "/") {
      return respond({
        name: "ClassBridge",
        description: "School management and academic reporting for Nigerian schools.",
        status: "database-foundation",
        endpoints: { health: "/health" }
      });
    }

    return respond({ error: "not_found" }, 404);
  }
};
