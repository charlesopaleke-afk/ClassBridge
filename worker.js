const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "permissions-policy": "camera=(), microphone=(), geolocation=()",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'"
    }
  });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const respond = (body, status = 200) => {
      const response = json(body, status);
      return request.method === "HEAD"
        ? new Response(null, { status: response.status, headers: response.headers })
        : response;
    };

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
