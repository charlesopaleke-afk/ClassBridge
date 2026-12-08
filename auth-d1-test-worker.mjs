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
    const captureEmail = (kind) => async ({ user, url, token }) => {
      await env.DB.prepare(
        "INSERT INTO __test_email_outbox (kind, email, url, token, createdAt) VALUES (?, ?, ?, ?, ?)"
      ).bind(kind, user.email, url, token, new Date().toISOString()).run();
    };
    const auth = createClassBridgeAuth(env, {
      emailAndPasswordEnabled: true,
      sendVerificationEmail: captureEmail("verification"),
      sendResetPassword: captureEmail("reset"),
      sendVerificationOnSignUp: true,
      emailVerificationExpiresIn: 2,
      resetPasswordTokenExpiresIn: 10
    });

    // This Worker is used only by the local integration test. These control
    // endpoints are not present in worker.js or the production Wrangler config.
    if (url.pathname === "/__test/migrate") {
      if (request.method !== "POST" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      try {
        const { toBeCreated, toBeAdded, runMigrations } = await getMigrations(auth.options);
        await runMigrations();
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS __test_email_outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, email TEXT NOT NULL, url TEXT NOT NULL, token TEXT NOT NULL, createdAt TEXT NOT NULL)").run();
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS __test_batch_probe (id INTEGER PRIMARY KEY AUTOINCREMENT, value TEXT NOT NULL)").run();
        return json({
          status: "migrated",
          createdTables: toBeCreated.map((item) => item.table),
          alteredTables: toBeAdded.map((item) => item.table)
        });
      } catch (error) {
        return json({ error: "migration_failed", message: error instanceof Error ? error.message : "unknown" }, 500);
      }
    }

    if (url.pathname === "/__test/schema") {
      if (request.method !== "GET" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      try {
        const tableNames = ["user", "session", "account", "verification"];
        const tables = {};
        for (const table of tableNames) {
          const columns = await env.DB.prepare('PRAGMA table_info("' + table + '")').all();
          const indexes = await env.DB.prepare('PRAGMA index_list("' + table + '")').all();
          const indexDetails = [];
          for (const index of indexes.results || []) {
            const details = await env.DB.prepare('PRAGMA index_info("' + index.name + '")').all();
            indexDetails.push({
              name: index.name,
              unique: Boolean(index.unique),
              columns: (details.results || []).map((column) => column.name)
            });
          }
          const definition = await env.DB.prepare(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?"
          ).bind(table).first();
          tables[table] = {
            columns: (columns.results || []).map((column) => ({
              name: column.name,
              type: column.type,
              notnull: Boolean(column.notnull),
              pk: Number(column.pk)
            })),
            indexes: indexDetails,
            sql: definition?.sql || null
          };
        }
        return json({ tables });
      } catch (error) {
        return json({ error: "schema_inspection_failed", message: error instanceof Error ? error.message : "unknown" }, 500);
      }
    }

    if (url.pathname === "/__test/batch-rollback") {
      if (request.method !== "POST" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      await env.DB.prepare("DELETE FROM __test_batch_probe").run();
      let failed = false;
      try {
        await env.DB.batch([
          env.DB.prepare("INSERT INTO __test_batch_probe (value) VALUES (?)").bind("must-roll-back"),
          env.DB.prepare("INSERT INTO __classbridge_forced_batch_failure__ (value) VALUES (?)").bind("force-error")
        ]);
      } catch {
        failed = true;
      }
      const result = await env.DB.prepare("SELECT COUNT(*) AS count FROM __test_batch_probe").first();
      return json({ failed, committedCount: Number(result?.count || 0) });
    }

    if (url.pathname === "/__test/fault-trigger") {
      if (request.method !== "POST" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const body = await request.json().catch(() => ({}));
      const table = body.table;
      const action = body.action;
      if (!["account", "session"].includes(table) || !["install", "remove"].includes(action)) {
        return json({ error: "invalid_fault_request" }, 400);
      }
      const trigger = "__test_fail_" + table + "_insert";
      if (action === "install") {
        await env.DB.prepare(
          "CREATE TRIGGER IF NOT EXISTS " + trigger + " BEFORE INSERT ON " + table +
          " BEGIN SELECT RAISE(ABORT, 'injected " + table + " insert failure'); END"
        ).run();
      } else {
        await env.DB.prepare("DROP TRIGGER IF EXISTS " + trigger).run();
      }
      return json({ status: action + "ed", table });
    }

    if (url.pathname === "/__test/auth-state") {
      if (request.method !== "GET" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const email = url.searchParams.get("email");
      if (!email || email.length > 254) return json({ error: "invalid_email" }, 400);
      const user = await env.DB.prepare("SELECT id FROM user WHERE email = ?").bind(email).first();
      const account = user ? await env.DB.prepare("SELECT COUNT(*) AS count FROM account WHERE userId = ?").bind(user.id).first() : { count: 0 };
      const session = user ? await env.DB.prepare("SELECT COUNT(*) AS count FROM session WHERE userId = ?").bind(user.id).first() : { count: 0 };
      return json({
        userCount: user ? 1 : 0,
        accountCount: Number(account?.count || 0),
        sessionCount: Number(session?.count || 0)
      });
    }

    if (url.pathname === "/__test/cleanup-incomplete-signup") {
      if (request.method !== "POST" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const body = await request.json().catch(() => ({}));
      const email = body.email;
      if (typeof email !== "string" || !email || email.length > 254) {
        return json({ error: "invalid_email" }, 400);
      }
      const user = await env.DB.prepare("SELECT id FROM user WHERE email = ?").bind(email).first();
      if (!user) return json({ status: "already_absent" });
      const sessions = await env.DB.prepare("SELECT COUNT(*) AS count FROM session WHERE userId = ?").bind(user.id).first();
      if (Number(sessions?.count || 0) > 0) {
        return json({ error: "user_has_sessions" }, 409);
      }
      // Test-only compensation in the isolated D1 harness. Never expose this
      // destructive helper in the production Worker or use it as a live cleanup policy.
      await env.DB.prepare("DELETE FROM user WHERE id = ?").bind(user.id).run();
      return json({ status: "incomplete_signup_removed" });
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

    if (url.pathname === "/__test/emails") {
      if (request.method !== "GET" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const kind = url.searchParams.get("kind");
      const email = url.searchParams.get("email");
      if (!["verification", "reset"].includes(kind) || !email || email.length > 254) {
        return json({ error: "invalid_query" }, 400);
      }
      const captured = await env.DB.prepare(
        "SELECT kind, email, url, token, createdAt FROM __test_email_outbox WHERE kind = ? AND email = ? ORDER BY id DESC LIMIT 1"
      ).bind(kind, email).first();
      return captured ? json(captured) : json({ error: "not_found" }, 404);
    }

    if (url.pathname.startsWith("/api/auth/")) return auth.handler(request);
    if (url.pathname === "/__test/health") return json({ status: "ok" });
    return json({ error: "not_found" }, 404);
  }
};
