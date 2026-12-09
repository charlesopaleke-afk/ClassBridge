const DEFAULT_API_ORIGIN = "https://classbridge-api.charlesopaleke.workers.dev";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Keep API traffic on the Pages origin. The browser therefore uses a
    // same-origin, HttpOnly session cookie instead of a third-party cookie.
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      const apiOrigin = typeof env?.API_ORIGIN === "string" && env.API_ORIGIN.trim() !== ""\n        ? env.API_ORIGIN.trim()\n        : DEFAULT_API_ORIGIN;\n      const target = new URL(url.pathname + url.search, apiOrigin);
      const upstreamRequest = new Request(target, request);
      try {
        return await fetch(upstreamRequest);
      } catch {
        return Response.json({ error: "api_unavailable" }, {
          status: 503,
          headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" }
        });
      }
    }

    return env.ASSETS.fetch(request);
  }
};
