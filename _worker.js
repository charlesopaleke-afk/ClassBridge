const API_ORIGIN = "https://classbridge-api.charlesopaleke.workers.dev";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Keep API traffic on the Pages origin. The browser therefore uses a
    // same-origin, HttpOnly session cookie instead of a third-party cookie.
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      const target = new URL(url.pathname + url.search, API_ORIGIN);
      const upstreamRequest = new Request(target, request);
      return fetch(upstreamRequest);
    }

    return env.ASSETS.fetch(request);
  }
};
