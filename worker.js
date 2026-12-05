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
        const state = await env.DB.prepare(
          "SELECT (SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '_cf_KV') AS table_count, (SELECT version FROM schema_migrations ORDER BY applied_at DESC LIMIT 1) AS schema_version"
        ).first();

        return respond({
          service: "ClassBridge API",
          status: "ok",
          stage: "database-foundation",
          database: {
            status: "connected",
            schema_version: state?.schema_version ?? null,
            tables: state?.table_count ?? 0
          },
          authentication: "not-configured",
          backup_storage: "bound_not_implemented"
        });
      } catch {
        return respond({
          service: "ClassBridge API",
          status: "degraded",
          database: { status: "unavailable" }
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
