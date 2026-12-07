import { getMigrations } from "better-auth/db/migration";
import { createClassBridgeAuth } from "./auth.mjs";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

function authorized(request, env) {
  return request.headers.get("x-classbridge-test-control") === env.TEST_CONTROL_TOKEN;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const auth = createClassBridgeAuth(env, { emailAndPasswordEnabled: true });

    // This Worker is used only by the local integration test. These control
    // endpoints are not present in worker.js or the production Wrangler config.
    if (url.pathname === "/__test/migrate") {
      if (request.method !== "POST" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      try {
        const { toBeCreated, toBeAdded, runMigrations } = await getMigrations(auth.options);
        await runMigrations();
        return json({
          status: "migrated",
          createdTables: toBeCreated.map((item) => item.table),
          alteredTables: toBeAdded.map((item) => item.table)
        });
      } catch (error) {
        return json({ error: "migration_failed", message: error instanceof Error ? error.message : "unknown" }, 500);
      }
    }

    if (url.pathname === "/__test/expire-session") {
      if (request.method !== "POST" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const body = await request.json().catch(() => ({}));
      if (typeof body.sessionId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(body.sessionId)) {
        return json({ error: "invalid_session_id" }, 400);
      }
      await env.DB.prepare("UPDATE session SET expiresAt = ? WHERE id = ?")
        .bind(new Date(0).toISOString(), body.sessionId)
        .run();
      return json({ status: "expired" });
    }

    if (url.pathname.startsWith("/api/auth/")) return auth.handler(request);
    if (url.pathname === "/__test/health") return json({ status: "ok" });
    return json({ error: "not_found" }, 404);
  }
};
