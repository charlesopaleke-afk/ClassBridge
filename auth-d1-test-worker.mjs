import { getMigrations } from "better-auth/db/migration";
import { createClassBridgeAuth } from "./auth.mjs";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const auth = createClassBridgeAuth(env, { emailAndPasswordEnabled: true });

    // This Worker is used only by the local integration test. The control
    // endpoint is not present in worker.js and is not part of production.
    if (url.pathname === "/__test/migrate") {
      if (request.method !== "POST" ||
          request.headers.get("x-classbridge-test-control") !== env.TEST_CONTROL_TOKEN) {
        return json({ error: "not_found" }, 404);
      }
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

    if (url.pathname.startsWith("/api/auth/")) {
      return auth.handler(request);
    }

    if (url.pathname === "/__test/health") return json({ status: "ok" });
    return json({ error: "not_found" }, 404);
  }
};
