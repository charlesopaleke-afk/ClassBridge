const DEFAULT_API_ORIGIN = "https://classbridge-api.charlesopaleke.workers.dev";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Preview deployments set API_ORIGIN to the isolated staging Worker.
    // Production keeps the production API origin unless separately configured.
    // Keep API traffic on the Pages origin so session cookies remain same-origin.
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      const apiOrigin = typeof env?.API_ORIGIN === "string" && env.API_ORIGIN.trim() !== ""
        ? env.API_ORIGIN.trim()
        : DEFAULT_API_ORIGIN;
      const target = new URL(url.pathname + url.search, apiOrigin);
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
